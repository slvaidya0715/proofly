from __future__ import annotations

import base64
import io
import json
import logging
import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.master_data import Customer
from app.models.pod import PodDocument, PodExtraction
from app.models.shipment import Shipment
from app.services.audit_service import record_audit_log

logger = logging.getLogger("podflow.ocr")

OCR_EXTRACTION_PROMPT = """You are an expert Indian & global logistics Proof of Delivery (POD) document parser.
Analyze the attached signed delivery challan / lorry receipt (LR) / bill of lading image or PDF.
Return ONLY valid JSON with these exact keys:
{
  "lr_number": string or null (Lorry Receipt / Bilty / Docket / Consignment number),
  "invoice_number": string or null (Tax Invoice / Challan / Bill number),
  "delivery_date": string or null (ISO date YYYY-MM-DD if visible),
  "receiver_name": string or null (name of person or company receiving goods),
  "stamp_detected": boolean (true if a company seal/rubber stamp is visible),
  "signature_detected": boolean (true if a handwritten receiver signature is visible),
  "shortage_or_damage": string or null (any handwritten shortage, damage, or discrepancy note; null if clean),
  "raw_text": string (concise 1-2 line transcription of key printed/handwritten identifiers)
}
Never invent identifiers that are not visible in the document."""

_LR_RE = re.compile(r"\b(LR[-/\s]?(?=[A-Z0-9-]*\d)[A-Z0-9-]{3,20})\b", re.IGNORECASE)
_LR_LABELED_RE = re.compile(
    r"(?:LR|BILTY|DOCKET|CN)\s*(?:NO\.?|#|NUMBER)?\s*[:\-]\s*((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,20})",
    re.IGNORECASE,
)
_INV_RE = re.compile(r"\b(INV[-/\s]?(?=[A-Z0-9-]*\d)[A-Z0-9-]{3,20})\b", re.IGNORECASE)
_INV_LABELED_RE = re.compile(
    r"(?:INV(?:OICE)?|BILL)\s*(?:NO\.?|#|NUMBER)?\s*[:\-]\s*((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,20})",
    re.IGNORECASE,
)
_DATE_ISO_RE = re.compile(r"\b(20\d{2}[-/]\d{2}[-/]\d{2})\b")
_DATE_DMY_RE = re.compile(r"\b(\d{2}[-/]\d{2}[-/]20\d{2})\b")
_RECEIVER_RE = re.compile(
    r"(?:RECEIV(?:ED\s+BY|ER)|CONSIGNEE)\s*[:\-]\s*([A-Za-z][A-Za-z .]{2,40})",
    re.IGNORECASE,
)


def normalize_identifier(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"[^A-Z0-9]", "", value.upper())


def _parse_fields_from_text(text: str, *, model_version: str) -> ExtractedFields:
    lr_match = _LR_RE.search(text) or _LR_LABELED_RE.search(text)
    inv_match = _INV_RE.search(text) or _INV_LABELED_RE.search(text)
    iso_date = _DATE_ISO_RE.search(text)
    dmy_date = _DATE_DMY_RE.search(text)
    recv_match = _RECEIVER_RE.search(text)

    delivery_date = None
    if iso_date:
        delivery_date = iso_date.group(1).replace("/", "-")
    elif dmy_date:
        parts = re.split(r"[-/]", dmy_date.group(1))
        if len(parts) == 3:
            delivery_date = f"{parts[2]}-{parts[1]}-{parts[0]}"

    lower_text = text.lower()
    stamp_detected = any(
        k in lower_text for k in ("received", "receved", "recd", "stamp", "verified", "seal", "delivered")
    )
    signature_detected = any(k in lower_text for k in ("signature", "signed", "receiver", "sign"))
    shortage = None
    if any(k in lower_text for k in ("shortage", "damaged", "damage", "dent", "broken", "missing")):
        shortage = "Potential shortage or damage note detected in OCR text"

    return ExtractedFields(
        lr_number=lr_match.group(1).strip().upper() if lr_match else None,
        invoice_number=inv_match.group(1).strip().upper() if inv_match else None,
        delivery_date=delivery_date,
        receiver_name=recv_match.group(1).strip() if recv_match else None,
        stamp_detected=stamp_detected,
        signature_detected=signature_detected,
        shortage_or_damage=shortage,
        raw_text=text.strip()[:1000],
        model_version=model_version,
    )


@dataclass
class ExtractedFields:
    lr_number: str | None = None
    invoice_number: str | None = None
    delivery_date: str | None = None
    receiver_name: str | None = None
    stamp_detected: bool = False
    signature_detected: bool = False
    shortage_or_damage: str | None = None
    raw_text: str = ""
    model_version: str = "rules-v1"


@dataclass
class ShipmentCandidate:
    shipment_id: str
    lr_number: str | None
    invoice_number: str | None
    customer_name: str | None = None


@dataclass
class MatchResult:
    shipment_id: str | None
    score: float
    signals: dict[str, float]


class OCRProvider(Protocol):
    def extract(self, file_bytes: bytes, mime_type: str, filename: str = "") -> ExtractedFields: ...


class HeuristicFallbackOCRProvider:
    """Zero-dependency offline fallback that extracts LR/Invoice/date patterns from text/SVG/filenames."""

    def extract(self, file_bytes: bytes, mime_type: str, filename: str = "") -> ExtractedFields:
        text_chunks: list[str] = []
        if filename:
            text_chunks.append(filename.replace("_", " "))
        if mime_type in {"image/svg+xml", "text/plain", "application/pdf"}:
            decoded = file_bytes.decode("latin-1", errors="ignore")
            cleaned = re.sub(r"<[^>]+>", " ", decoded)
            text_chunks.append(cleaned[:8000])

        haystack = " ".join(text_chunks)
        return _parse_fields_from_text(haystack, model_version="heuristic-fallback-v1")


_RAPID_OCR_ENGINE: Any = None


def _get_rapid_ocr_engine() -> Any:
    global _RAPID_OCR_ENGINE
    if _RAPID_OCR_ENGINE is None:
        from rapidocr_onnxruntime import RapidOCR

        _RAPID_OCR_ENGINE = RapidOCR()
    return _RAPID_OCR_ENGINE


def _is_rapid_ocr_available() -> bool:
    try:
        import rapidocr_onnxruntime  # noqa: F401

        return True
    except ImportError:
        return False


class LocalRapidOCRProvider:
    """100% free local ONNX OCR provider (PaddleOCR via rapidocr-onnxruntime). Zero API keys or cost."""

    def __init__(self) -> None:
        self._fallback = HeuristicFallbackOCRProvider()

    def extract(self, file_bytes: bytes, mime_type: str, filename: str = "") -> ExtractedFields:
        if mime_type not in {"image/jpeg", "image/png", "image/webp"}:
            return self._fallback.extract(file_bytes, mime_type, filename)

        try:
            import numpy as np
            from PIL import Image, ImageOps

            img = Image.open(io.BytesIO(file_bytes)).convert("RGB")
            img = ImageOps.expand(img, border=24, fill=(255, 255, 255))
            img_arr = np.array(img)
            engine = _get_rapid_ocr_engine()
            result, _ = engine(img_arr)
            lines = [str(item[1]) for item in (result or []) if len(item) >= 2 and item[1]]
            ocr_text = " ".join(lines)
            if not ocr_text.strip():
                return self._fallback.extract(file_bytes, mime_type, filename)
            # Combine OCR text with filename tokens only as secondary context
            fields = _parse_fields_from_text(ocr_text, model_version="rapidocr-onnx-v1")
            if not fields.lr_number and filename:
                fb = self._fallback.extract(b"", "text/plain", filename)
                fields.lr_number = fields.lr_number or fb.lr_number
                fields.invoice_number = fields.invoice_number or fb.invoice_number
            return fields
        except Exception as exc:
            logger.warning("Local RapidOCR failed (%s); falling back to heuristic extractor", exc)
            return self._fallback.extract(file_bytes, mime_type, filename)


class GeminiVisionOCRProvider:
    """Optional multimodal Gemini Vision OCR adapter using structured JSON output with local fallback."""

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        self.api_key = api_key
        self.model = model
        self._fallback: OCRProvider = (
            LocalRapidOCRProvider() if _is_rapid_ocr_available() else HeuristicFallbackOCRProvider()
        )

    def extract(self, file_bytes: bytes, mime_type: str, filename: str = "") -> ExtractedFields:
        supported_inline = {"image/jpeg", "image/png", "image/webp", "application/pdf"}
        if mime_type not in supported_inline:
            return self._fallback.extract(file_bytes, mime_type, filename)

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent?key={self.api_key}"
        )
        b64_data = base64.b64encode(file_bytes).decode("ascii")
        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": OCR_EXTRACTION_PROMPT},
                        {"inline_data": {"mime_type": mime_type, "data": b64_data}},
                    ]
                }
            ],
            "generationConfig": {
                "temperature": 0.0,
                "responseMimeType": "application/json",
            },
        }

        try:
            resp = httpx.post(url, json=payload, timeout=18.0)
            resp.raise_for_status()
            body = resp.json()
            text = body["candidates"][0]["content"]["parts"][0]["text"]
            parsed: dict[str, Any] = json.loads(text)
            return ExtractedFields(
                lr_number=parsed.get("lr_number") or None,
                invoice_number=parsed.get("invoice_number") or None,
                delivery_date=parsed.get("delivery_date") or None,
                receiver_name=parsed.get("receiver_name") or None,
                stamp_detected=bool(parsed.get("stamp_detected", False)),
                signature_detected=bool(parsed.get("signature_detected", False)),
                shortage_or_damage=parsed.get("shortage_or_damage") or None,
                raw_text=str(parsed.get("raw_text") or "")[:1000],
                model_version=f"gemini:{self.model}",
            )
        except Exception as exc:
            logger.warning("Gemini Vision OCR failed (%s); falling back to local OCR", exc)
            return self._fallback.extract(file_bytes, mime_type, filename)


# Keep backwards-compatible alias for any external imports
StubOCRProvider = HeuristicFallbackOCRProvider


def get_ocr_provider() -> OCRProvider:
    if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip():
        return GeminiVisionOCRProvider(
            api_key=settings.GEMINI_API_KEY.strip(),
            model=settings.GEMINI_OCR_MODEL,
        )
    if _is_rapid_ocr_available():
        return LocalRapidOCRProvider()
    return HeuristicFallbackOCRProvider()


def score_candidate_match(extracted: ExtractedFields, candidate: ShipmentCandidate) -> MatchResult:
    """Deterministic weighted matching per Blueprint Section 6.2.
    Never silently attaches low-confidence matches; always surfaces signals for human review.
    """
    signals: dict[str, float] = {}
    score = 0.0

    ext_lr = normalize_identifier(extracted.lr_number)
    cand_lr = normalize_identifier(candidate.lr_number)
    if ext_lr and cand_lr and ext_lr == cand_lr:
        signals["exact_lr_match"] = 0.60
        score += 0.60

    ext_inv = normalize_identifier(extracted.invoice_number)
    cand_inv = normalize_identifier(candidate.invoice_number)
    if ext_inv and cand_inv and ext_inv == cand_inv:
        signals["exact_invoice_match"] = 0.30
        score += 0.30

    if extracted.receiver_name and candidate.customer_name:
        if extracted.receiver_name.strip().lower() in candidate.customer_name.strip().lower():
            signals["consignee_partial_match"] = 0.10
            score += 0.10

    return MatchResult(shipment_id=candidate.shipment_id, score=round(min(score, 1.0), 3), signals=signals)


def run_pod_ocr_and_match(
    db: Session,
    *,
    organization_id: str,
    doc: PodDocument,
    shipment: Shipment | None,
    file_bytes: bytes,
    provider: OCRProvider | None = None,
) -> PodExtraction:
    """Extracts POD fields via Vision/Local OCR, scores against tenant shipments, and stores PodExtraction."""
    ocr = provider or get_ocr_provider()
    extracted = ocr.extract(file_bytes, doc.mime_type, doc.original_filename)

    customers = {
        c.id: c.name
        for c in db.scalars(select(Customer).where(Customer.organization_id == organization_id)).all()
    }
    tenant_shipments = list(
        db.scalars(
            select(Shipment)
            .where(Shipment.organization_id == organization_id)
            .order_by(Shipment.created_at.desc())
            .limit(100)
        ).all()
    )

    best_match = MatchResult(shipment_id=shipment.id if shipment else None, score=0.0, signals={})
    for cand_ship in tenant_shipments:
        cand = ShipmentCandidate(
            shipment_id=cand_ship.id,
            lr_number=cand_ship.lr_number,
            invoice_number=cand_ship.invoice_number,
            customer_name=customers.get(cand_ship.customer_id) if cand_ship.customer_id else None,
        )
        res = score_candidate_match(extracted, cand)
        if res.score > best_match.score:
            best_match = res

    suggested_id = best_match.shipment_id or (shipment.id if shipment else None)
    signals_payload: dict[str, Any] = dict(best_match.signals)
    signals_payload["stamp_detected"] = extracted.stamp_detected
    signals_payload["signature_detected"] = extracted.signature_detected
    if extracted.shortage_or_damage:
        signals_payload["shortage_or_damage"] = extracted.shortage_or_damage

    final_score = best_match.score
    if final_score == 0.0 and shipment is not None:
        signals_payload["scoped_upload_link"] = 0.55
        final_score = 0.55

    existing = db.scalar(
        select(PodExtraction).where(
            PodExtraction.organization_id == organization_id,
            PodExtraction.pod_document_id == doc.id,
        )
    )
    if existing:
        existing.extracted_lr = extracted.lr_number
        existing.extracted_invoice = extracted.invoice_number
        existing.extracted_date = extracted.delivery_date
        existing.extracted_receiver = extracted.receiver_name or (shipment.receiver_name if shipment else None)
        existing.raw_text_reference = extracted.raw_text
        existing.suggested_shipment_id = suggested_id
        existing.match_score = final_score
        existing.matched_signals = signals_payload
        existing.model_version = extracted.model_version
        extraction = existing
    else:
        extraction = PodExtraction(
            organization_id=organization_id,
            pod_document_id=doc.id,
            extracted_lr=extracted.lr_number,
            extracted_invoice=extracted.invoice_number,
            extracted_date=extracted.delivery_date,
            extracted_receiver=extracted.receiver_name or (shipment.receiver_name if shipment else None),
            raw_text_reference=extracted.raw_text,
            suggested_shipment_id=suggested_id,
            match_score=final_score,
            matched_signals=signals_payload,
            model_version=extracted.model_version,
        )
        db.add(extraction)

    db.flush()
    record_audit_log(
        db,
        organization_id=organization_id,
        actor_id=f"ocr:{extracted.model_version}",
        action="pod.ocr_completed",
        entity_type="pod_document",
        entity_id=doc.id,
        details={
            "match_score": final_score,
            "extracted_lr": extracted.lr_number,
            "extracted_invoice": extracted.invoice_number,
            "stamp_detected": extracted.stamp_detected,
            "signature_detected": extracted.signature_detected,
            "model_version": extracted.model_version,
        },
    )
    return extraction
