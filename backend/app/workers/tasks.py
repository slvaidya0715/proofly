from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.storage import get_storage
from app.models.pod import PodDocument
from app.models.shipment import Shipment
from app.services.ocr_matching import run_pod_ocr_and_match
from app.workers.celery_app import celery_app


@celery_app.task(name="app.workers.tasks.process_pod_ocr")
def process_pod_ocr(organization_id: str, pod_document_id: str) -> dict[str, object]:
    """Async OCR + deterministic candidate matching worker."""
    with SessionLocal() as db:
        doc = db.scalar(
            select(PodDocument).where(
                PodDocument.id == pod_document_id,
                PodDocument.organization_id == organization_id,
            )
        )
        if not doc:
            return {"status": "not_found", "pod_document_id": pod_document_id}
        shipment = (
            db.scalar(
                select(Shipment).where(
                    Shipment.id == doc.shipment_id,
                    Shipment.organization_id == organization_id,
                )
            )
            if doc.shipment_id
            else None
        )
        file_bytes = get_storage().get_bytes(doc.storage_key)
        extraction = run_pod_ocr_and_match(
            db,
            organization_id=organization_id,
            doc=doc,
            shipment=shipment,
            file_bytes=file_bytes,
        )
        db.commit()
        return {
            "status": "completed",
            "pod_document_id": pod_document_id,
            "model_version": extraction.model_version,
            "match_score": extraction.match_score,
        }


@celery_app.task(name="app.workers.tasks.send_pod_reminder")
def send_pod_reminder(organization_id: str, reminder_id: str) -> dict[str, str]:
    """Notification worker (Email/WhatsApp link dispatch)."""
    return {"status": "sent", "organization_id": organization_id, "reminder_id": reminder_id}
