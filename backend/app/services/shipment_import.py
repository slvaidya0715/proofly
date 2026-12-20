import csv
import io
import re
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.shipment import Shipment
from app.schemas.shipment import ImportRowError, ShipmentImportResult

# Canonical target fields and common Indian + global transport Excel header aliases
FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "shipment_code": (
        "shipment_code",
        "shipment id",
        "shipment_id",
        "shipment no",
        "trip id",
        "trip no",
        "trip_number",
        "order id",
        "order no",
        "consignment id",
    ),
    "lr_number": (
        "lr_number",
        "lr no",
        "lr no.",
        "lr #",
        "lr number",
        "lr",
        "bilty",
        "bilty no",
        "bilty number",
        "cn no",
        "c/n no",
        "docket",
        "docket no",
        "gr no",
        "gr number",
        "waybill",
    ),
    "invoice_number": (
        "invoice_number",
        "invoice no",
        "invoice no.",
        "invoice #",
        "invoice",
        "inv no",
        "inv #",
        "bill no",
        "challan no",
        "challan",
    ),
    "vehicle_number": (
        "vehicle_number",
        "vehicle no",
        "vehicle no.",
        "vehicle #",
        "vehicle",
        "truck no",
        "truck number",
        "lorry no",
        "lorry number",
        "reg no",
    ),
    "origin": (
        "origin",
        "from",
        "from city",
        "source",
        "pickup",
        "loading point",
        "dispatch from",
    ),
    "destination": (
        "destination",
        "to",
        "to city",
        "drop",
        "unloading point",
        "delivery location",
        "consignee city",
    ),
}


def _normalize_header(raw: str) -> str:
    return re.sub(r"\s+", " ", (raw or "").strip().lower())


def _resolve_column_mapping(
    headers: list[str], explicit_map: dict[str, str] | None = None
) -> dict[str, str]:
    """Maps canonical PODFlow fields -> actual normalized column names in the uploaded sheet."""
    normalized_headers = [_normalize_header(h) for h in headers]
    resolved: dict[str, str] = {}

    if explicit_map:
        for target_field, source_col in explicit_map.items():
            norm_src = _normalize_header(source_col)
            if norm_src in normalized_headers:
                resolved[target_field] = norm_src

    for target_field, aliases in FIELD_ALIASES.items():
        if target_field in resolved:
            continue
        for header in normalized_headers:
            if header in aliases:
                resolved[target_field] = header
                break

    return resolved


def _parse_rows(filename: str, content: bytes) -> tuple[list[str], list[dict[str, str]]]:
    lower = filename.lower()
    if lower.endswith(".csv"):
        decoded: str | None = None
        for encoding in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                decoded = content.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise ValueError("Unable to decode CSV file. Please save as UTF-8.")
        reader = csv.DictReader(io.StringIO(decoded))
        raw_headers = [h or "" for h in (reader.fieldnames or [])]
        rows = [
            {_normalize_header(k or ""): (v or "").strip() for k, v in row.items()}
            for row in reader
        ]
        return raw_headers, rows

    if lower.endswith(".xlsx"):
        try:
            wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception as exc:
            raise ValueError(f"Invalid or corrupted Excel (.xlsx) file: {exc}") from exc
        ws = wb.active
        if ws is None:
            return [], []
        raw_rows = list(ws.iter_rows(values_only=True))
        if not raw_rows:
            return [], []
        raw_headers = [str(h or "") for h in raw_rows[0]]
        norm_headers = [_normalize_header(h) for h in raw_headers]
        parsed: list[dict[str, str]] = []
        for raw in raw_rows[1:]:
            if all(cell is None or str(cell).strip() == "" for cell in raw):
                continue
            parsed.append(
                {
                    norm_headers[i]: str(raw[i] if raw[i] is not None else "").strip()
                    for i in range(min(len(norm_headers), len(raw)))
                }
            )
        return raw_headers, parsed

    raise ValueError("Unsupported file format. Upload .csv or .xlsx")


def import_shipments_file(
    db: Session,
    *,
    organization_id: str,
    filename: str,
    content: bytes,
    column_map: dict[str, str] | None = None,
) -> ShipmentImportResult:
    raw_headers, rows = _parse_rows(filename, content)
    col_map = _resolve_column_mapping(raw_headers, explicit_map=column_map)

    errors: list[ImportRowError] = []
    imported = 0
    skipped = 0

    existing_codes = set(
        db.scalars(
            select(Shipment.shipment_code).where(Shipment.organization_id == organization_id)
        ).all()
    )

    for idx, row in enumerate(rows, start=2):
        def _val(field: str) -> str:
            col = col_map.get(field)
            return row.get(col, "").strip() if col else ""

        lr_num = _val("lr_number")
        code = _val("shipment_code") or (f"SHP-{lr_num}" if lr_num else "")

        if not code:
            errors.append(
                ImportRowError(
                    row_number=idx,
                    field="shipment_code",
                    message="Row needs either a Shipment Code or LR / Bilty Number",
                )
            )
            continue
        if code in existing_codes:
            skipped += 1
            continue

        shipment = Shipment(
            organization_id=organization_id,
            shipment_code=code,
            lr_number=lr_num or None,
            invoice_number=_val("invoice_number") or None,
            vehicle_number=_val("vehicle_number") or None,
            origin=_val("origin") or None,
            destination=_val("destination") or None,
        )
        db.add(shipment)
        existing_codes.add(code)
        imported += 1

    db.commit()
    return ShipmentImportResult(
        total_rows=len(rows),
        imported_count=imported,
        skipped_duplicates=skipped,
        errors=errors,
    )
