import hashlib
from pathlib import Path
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.storage import get_storage
from app.models.enums import PodStatus, ReviewStatus
from app.models.pod import PodDocument
from app.models.shipment import Shipment
from app.services.audit_service import record_audit_log

ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}


def save_pod_upload(
    db: Session,
    *,
    organization_id: str,
    shipment: Shipment,
    filename: str,
    mime_type: str,
    data: bytes,
    uploaded_by: str,
) -> PodDocument:
    if mime_type not in ALLOWED_MIME_TYPES:
        raise ValueError(f"Unsupported MIME type: {mime_type}")

    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(data) == 0 or len(data) > max_bytes:
        raise ValueError(f"File must be between 1 byte and {settings.MAX_UPLOAD_MB} MB")

    sha256_hash = hashlib.sha256(data).hexdigest()

    duplicate = db.scalar(
        select(PodDocument).where(
            PodDocument.organization_id == organization_id,
            PodDocument.sha256_hash == sha256_hash,
        )
    )

    next_version = (
        db.scalar(
            select(func.coalesce(func.max(PodDocument.version), 0)).where(
                PodDocument.organization_id == organization_id,
                PodDocument.shipment_id == shipment.id,
            )
        )
        or 0
    ) + 1

    ext = Path(filename).suffix.lower() or ".bin"
    storage_key = f"org/{organization_id}/shipments/{shipment.id}/v{next_version}_{sha256_hash[:12]}{ext}"

    storage = get_storage()
    storage.put_bytes(storage_key, data, mime_type)

    doc = PodDocument(
        organization_id=organization_id,
        shipment_id=shipment.id,
        storage_key=storage_key,
        original_filename=filename,
        mime_type=mime_type,
        size_bytes=len(data),
        sha256_hash=sha256_hash,
        uploaded_by=uploaded_by,
        review_status=ReviewStatus.DUPLICATE if duplicate else ReviewStatus.PENDING_REVIEW,
        version=next_version,
    )
    db.add(doc)
    db.flush()

    shipment.pod_status = PodStatus.UPLOADED_REVIEW_NEEDED
    record_audit_log(
        db,
        organization_id=organization_id,
        actor_id=uploaded_by,
        action="pod.uploaded",
        entity_type="pod_document",
        entity_id=doc.id,
        details={"shipment_id": shipment.id, "duplicate_detected": bool(duplicate), "version": next_version},
    )

    if settings.OCR_ENABLED:
        from app.services.ocr_matching import run_pod_ocr_and_match

        run_pod_ocr_and_match(
            db,
            organization_id=organization_id,
            doc=doc,
            shipment=shipment,
            file_bytes=data,
        )

    return doc
