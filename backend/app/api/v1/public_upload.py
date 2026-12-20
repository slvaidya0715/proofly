from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import hash_token
from app.core.storage import get_storage
from app.models.enums import DeliveryStatus
from app.models.master_data import Customer
from app.models.operations import CustomerSubmission
from app.models.organization import Organization
from app.models.shipment import Shipment, UploadLink
from app.schemas.export import PublicSharePackOut
from app.schemas.pod import PodDocumentOut, PublicShipmentContext
from app.services.upload_service import save_pod_upload

router = APIRouter()


def _resolve_valid_link(db: Session, raw_token: str) -> tuple[UploadLink, Shipment]:
    token_hash = hash_token(raw_token)
    link = db.scalar(select(UploadLink).where(UploadLink.token_hash == token_hash))
    now = datetime.now(timezone.utc)
    if not link or link.is_revoked:
        raise HTTPException(status_code=404, detail="Upload link is invalid or revoked")

    expires_at = link.expires_at if link.expires_at.tzinfo else link.expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        raise HTTPException(status_code=410, detail="Upload link has expired")

    shipment = db.scalar(
        select(Shipment).where(
            Shipment.id == link.shipment_id, Shipment.organization_id == link.organization_id
        )
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Assigned shipment not found")
    return link, shipment


@router.get("/pod-upload/{token}", response_model=PublicShipmentContext)
def get_driver_upload_context(token: str, db: Session = Depends(get_db)) -> PublicShipmentContext:
    link, shipment = _resolve_valid_link(db, token)
    org = db.get(Organization, link.organization_id)
    customer = db.get(Customer, shipment.customer_id) if shipment.customer_id else None
    return PublicShipmentContext(
        shipment_code=shipment.shipment_code,
        lr_number=shipment.lr_number,
        destination=shipment.destination,
        origin=shipment.origin,
        customer_name=customer.name if customer else None,
        vehicle_number=shipment.vehicle_number,
        organization_name=org.name if org else "PODFlow Logistics",
        expires_at=link.expires_at,
    )


@router.post("/pod-upload/{token}", response_model=PodDocumentOut, status_code=201)
async def submit_driver_pod(
    token: str,
    file: UploadFile = File(...),
    receiver_name: str = Form(...),
    remarks: str | None = Form(default=None),
    db: Session = Depends(get_db),
) -> PodDocumentOut:
    link, shipment = _resolve_valid_link(db, token)
    data = await file.read()

    try:
        doc = save_pod_upload(
            db,
            organization_id=link.organization_id,
            shipment=shipment,
            filename=file.filename or "pod.jpg",
            mime_type=file.content_type or "application/octet-stream",
            data=data,
            uploaded_by=f"driver:{shipment.driver_id or 'link'}",
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))

    shipment.receiver_name = receiver_name.strip()
    shipment.delivery_remarks = remarks.strip() if remarks else None
    shipment.delivery_status = DeliveryStatus.DELIVERED
    shipment.delivered_at = datetime.now(timezone.utc)
    link.used_count += 1

    db.commit()
    db.refresh(doc)
    return PodDocumentOut.model_validate(doc)


@router.get("/share/{token}", response_model=PublicSharePackOut)
def get_public_share_pack(token: str, db: Session = Depends(get_db)) -> PublicSharePackOut:
    token_hash = hash_token(token)
    sub = db.scalar(select(CustomerSubmission).where(CustomerSubmission.share_token_hash == token_hash))
    if not sub or not sub.zip_storage_key:
        raise HTTPException(status_code=404, detail="Share link is invalid or unavailable")

    now = datetime.now(timezone.utc)
    if sub.share_expires_at:
        exp = sub.share_expires_at if sub.share_expires_at.tzinfo else sub.share_expires_at.replace(tzinfo=timezone.utc)
        if exp < now:
            raise HTTPException(status_code=410, detail="This customer POD share link has expired")

    org = db.get(Organization, sub.organization_id)
    customer = db.get(Customer, sub.customer_id)
    download_url = get_storage().generate_signed_url(sub.zip_storage_key)

    return PublicSharePackOut(
        submission_id=sub.id,
        organization_name=org.name if org else "PODFlow Logistics",
        customer_name=customer.name if customer else "Customer",
        period_label=f"{sub.period_start.strftime('%Y-%m-%d')} to {sub.period_end.strftime('%Y-%m-%d')}",
        recipient=sub.recipient,
        expires_at=sub.share_expires_at,
        download_url=download_url,
    )
