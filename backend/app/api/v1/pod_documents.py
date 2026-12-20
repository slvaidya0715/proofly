import mimetypes
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.storage import LocalStorageProvider, get_storage, verify_local_storage_signature
from app.models.enums import PodStatus, ReviewStatus, UserRole
from app.models.master_data import Customer, Driver
from app.models.organization import User
from app.models.pod import PodDocument, PodExtraction
from app.models.shipment import Shipment
from app.schemas.pod import OcrExtractedFieldsOut, PodDocumentOut, PodReviewQueueItem, PodReviewRequest
from app.services.audit_service import record_audit_log

router = APIRouter()


@router.get("/local-preview/{storage_key:path}")
def serve_local_preview(
    storage_key: str,
    exp: int = Query(...),
    sig: str = Query(...),
) -> Response:
    """Serves HMAC-signed private files when STORAGE_BACKEND=local."""
    if not verify_local_storage_signature(storage_key, exp, sig):
        raise HTTPException(status_code=403, detail="Signed preview link is invalid or expired")

    storage = get_storage()
    if not isinstance(storage, LocalStorageProvider):
        raise HTTPException(status_code=404, detail="Local preview is only active for local storage backend")

    try:
        target = storage.resolve_safe_path(storage_key)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid storage key")

    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found in storage")

    suffix = target.suffix.lower()
    if suffix == ".zip":
        media_type = "application/zip"
    elif suffix == ".svg":
        media_type = "image/svg+xml"
    else:
        media_type, _ = mimetypes.guess_type(str(target))
        media_type = media_type or "application/octet-stream"
    headers = {"Cache-Control": "private, max-age=300"}
    if media_type == "application/zip":
        headers["Content-Disposition"] = f'attachment; filename="{target.name}"'

    return Response(content=target.read_bytes(), media_type=media_type, headers=headers)


@router.get("", response_model=list[PodReviewQueueItem])
def list_pod_documents(
    review_status: ReviewStatus | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PodReviewQueueItem]:
    stmt = select(PodDocument).where(PodDocument.organization_id == user.organization_id)
    if review_status:
        stmt = stmt.where(PodDocument.review_status == review_status)
    docs = list(db.scalars(stmt.order_by(PodDocument.uploaded_at.desc())).all())
    if not docs:
        return []

    shipments = {
        s.id: s
        for s in db.scalars(select(Shipment).where(Shipment.organization_id == user.organization_id)).all()
    }
    customers = {
        c.id: c.name
        for c in db.scalars(select(Customer).where(Customer.organization_id == user.organization_id)).all()
    }
    drivers = {
        d.id: d.name
        for d in db.scalars(select(Driver).where(Driver.organization_id == user.organization_id)).all()
    }
    extractions = {
        e.pod_document_id: e
        for e in db.scalars(select(PodExtraction).where(PodExtraction.organization_id == user.organization_id)).all()
    }

    storage = get_storage()
    items: list[PodReviewQueueItem] = []
    for doc in docs:
        shipment = shipments.get(doc.shipment_id) if doc.shipment_id else None
        extraction = extractions.get(doc.id)
        is_duplicate = doc.review_status == ReviewStatus.DUPLICATE
        norm_status = "pending_review" if is_duplicate else doc.review_status.value
        source_channel = "driver_link" if doc.uploaded_by.startswith("driver:") else "office_upload"

        lr_number = (shipment.lr_number if shipment and shipment.lr_number else None) or (
            extraction.extracted_lr if extraction and extraction.extracted_lr else "UNMATCHED"
        )
        invoice_number = (shipment.invoice_number if shipment and shipment.invoice_number else None) or (
            extraction.extracted_invoice if extraction and extraction.extracted_invoice else "N/A"
        )
        receiver_name = (
            (extraction.extracted_receiver if extraction and extraction.extracted_receiver else None)
            or (shipment.receiver_name if shipment and shipment.receiver_name else None)
            or "Warehouse Gate Receiver"
        )
        delivery_date = (
            (extraction.extracted_date if extraction and extraction.extracted_date else None)
            or (shipment.delivered_at.strftime("%Y-%m-%d") if shipment and shipment.delivered_at else doc.uploaded_at.strftime("%Y-%m-%d"))
        )

        signals = (extraction.matched_signals or {}) if extraction else {}
        score_pct = int(round((extraction.match_score or 0.0) * 100)) if extraction else 55
        match_status = "exact" if score_pct >= 85 else ("fuzzy" if score_pct >= 55 else "mismatch")
        stamp_detected = bool(
            signals.get(
                "stamp_detected",
                True if extraction and extraction.model_version == "deterministic-v1" else False,
            )
        )
        signature_detected = bool(
            signals.get(
                "signature_detected",
                True if extraction and extraction.model_version == "deterministic-v1" else False,
            )
        )
        shortage_note = signals.get("shortage_or_damage") or (
            shipment.delivery_remarks
            if shipment and shipment.delivery_remarks and "shortage" in shipment.delivery_remarks.lower()
            else None
        )

        items.append(
            PodReviewQueueItem(
                id=doc.id,
                shipment_id=doc.shipment_id or "",
                shipment_code=shipment.shipment_code if shipment else "UNASSIGNED",
                lr_number=lr_number,
                invoice_number=invoice_number,
                customer_name=(
                    customers.get(shipment.customer_id, "Direct Customer")
                    if shipment and shipment.customer_id
                    else "Direct Customer"
                ),
                origin=(shipment.origin if shipment and shipment.origin else "Origin Hub"),
                destination=(shipment.destination if shipment and shipment.destination else "Destination"),
                driver_name=(
                    drivers.get(shipment.driver_id, "Assigned Driver")
                    if shipment and shipment.driver_id
                    else "Assigned Driver"
                ),
                vehicle_number=(shipment.vehicle_number if shipment and shipment.vehicle_number else "N/A"),
                uploaded_at=doc.uploaded_at,
                source_channel=source_channel,
                file_name=doc.original_filename,
                mime_type=doc.mime_type,
                file_size_kb=max(1, round(doc.size_bytes / 1024)),
                signed_preview_url=storage.generate_signed_url(
                    doc.storage_key, ttl_seconds=settings.PRESIGNED_URL_TTL_SECONDS
                ),
                sha256_duplicate=is_duplicate,
                ocr_confidence=score_pct,
                match_status=match_status,
                review_status=norm_status,
                rejection_reason=doc.rejection_reason,
                remarks=shipment.delivery_remarks if shipment else None,
                extracted=OcrExtractedFieldsOut(
                    lr_number=(extraction.extracted_lr if extraction and extraction.extracted_lr else "Not detected"),
                    invoice_number=(
                        extraction.extracted_invoice if extraction and extraction.extracted_invoice else "Not detected"
                    ),
                    receiver_name=receiver_name,
                    delivery_date=delivery_date,
                    stamp_detected=stamp_detected,
                    signature_detected=signature_detected,
                    shortage_or_damage=shortage_note,
                ),
            )
        )
    return items


@router.get("/{doc_id}", response_model=PodDocumentOut)
def get_pod_document(
    doc_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PodDocumentOut:
    doc = db.scalar(
        select(PodDocument).where(
            PodDocument.id == doc_id, PodDocument.organization_id == user.organization_id
        )
    )
    if not doc:
        raise HTTPException(status_code=404, detail="POD document not found")

    out = PodDocumentOut.model_validate(doc)
    out.signed_preview_url = get_storage().generate_signed_url(
        doc.storage_key, ttl_seconds=settings.PRESIGNED_URL_TTL_SECONDS
    )
    return out


@router.post("/{doc_id}/review", response_model=PodDocumentOut)
def review_pod_document(
    doc_id: str,
    payload: PodReviewRequest,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> PodDocumentOut:
    doc = db.scalar(
        select(PodDocument).where(
            PodDocument.id == doc_id, PodDocument.organization_id == user.organization_id
        )
    )
    if not doc:
        raise HTTPException(status_code=404, detail="POD document not found")

    target_shipment_id = payload.shipment_id or doc.shipment_id
    if not target_shipment_id:
        raise HTTPException(status_code=400, detail="Target shipment_id is required")
    shipment = db.scalar(
        select(Shipment).where(
            Shipment.id == target_shipment_id, Shipment.organization_id == user.organization_id
        )
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Target shipment not found")

    if payload.action == "approve":
        doc.shipment_id = shipment.id
        doc.review_status = ReviewStatus.APPROVED
        doc.rejection_reason = None
        shipment.pod_status = PodStatus.VERIFIED
    elif payload.action == "reject":
        doc.review_status = ReviewStatus.REJECTED
        doc.rejection_reason = payload.rejection_reason or "Rejected by reviewer"
        shipment.pod_status = PodStatus.REJECTED
    elif payload.action == "reassign":
        doc.shipment_id = shipment.id
        doc.review_status = ReviewStatus.PENDING_REVIEW
        shipment.pod_status = PodStatus.UPLOADED_REVIEW_NEEDED
    else:
        raise HTTPException(status_code=400, detail="Invalid review action")

    doc.reviewed_by = user.id
    doc.reviewed_at = datetime.now(timezone.utc)

    record_audit_log(
        db,
        organization_id=user.organization_id,
        actor_id=f"user:{user.id}",
        action=f"pod.{payload.action}",
        entity_type="pod_document",
        entity_id=doc.id,
        details={"shipment_id": shipment.id, "rejection_reason": doc.rejection_reason},
    )
    db.commit()
    db.refresh(doc)
    out = PodDocumentOut.model_validate(doc)
    out.signed_preview_url = get_storage().generate_signed_url(
        doc.storage_key, ttl_seconds=settings.PRESIGNED_URL_TTL_SECONDS
    )
    return out


@router.post("/{doc_id}/reprocess-ocr")
def reprocess_pod_ocr(
    doc_id: str,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    from app.services.ocr_matching import run_pod_ocr_and_match

    doc = db.scalar(
        select(PodDocument).where(
            PodDocument.id == doc_id, PodDocument.organization_id == user.organization_id
        )
    )
    if not doc:
        raise HTTPException(status_code=404, detail="POD document not found")

    shipment = (
        db.scalar(
            select(Shipment).where(
                Shipment.id == doc.shipment_id, Shipment.organization_id == user.organization_id
            )
        )
        if doc.shipment_id
        else None
    )
    try:
        file_bytes = get_storage().get_bytes(doc.storage_key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="POD file is unavailable in storage")

    extraction = run_pod_ocr_and_match(
        db,
        organization_id=user.organization_id,
        doc=doc,
        shipment=shipment,
        file_bytes=file_bytes,
    )
    db.commit()
    return {
        "pod_document_id": doc.id,
        "model_version": extraction.model_version,
        "match_score": extraction.match_score,
        "extracted_lr": extraction.extracted_lr,
        "extracted_invoice": extraction.extracted_invoice,
        "matched_signals": extraction.matched_signals,
    }
