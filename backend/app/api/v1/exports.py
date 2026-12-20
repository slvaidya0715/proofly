from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.security import generate_secure_token
from app.core.storage import get_storage
from app.models.enums import PodStatus, UserRole
from app.models.master_data import Customer
from app.models.operations import CustomerSubmission
from app.models.organization import User
from app.models.shipment import Shipment
from app.schemas.export import CustomerExportPackSummary, CustomerPodPackOut, CustomerPodPackRequest
from app.services.audit_service import record_audit_log
from app.services.export_service import build_customer_zip_pack

router = APIRouter()


@router.get("", response_model=list[CustomerExportPackSummary])
def list_customer_export_packs(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerExportPackSummary]:
    submissions = list(
        db.scalars(
            select(CustomerSubmission)
            .where(CustomerSubmission.organization_id == user.organization_id)
            .order_by(CustomerSubmission.submitted_at.desc())
        ).all()
    )
    customers = {
        c.id: c.name
        for c in db.scalars(select(Customer).where(Customer.organization_id == user.organization_id)).all()
    }
    storage = get_storage()
    items: list[CustomerExportPackSummary] = []
    for sub in submissions:
        verified_count = (
            db.scalar(
                select(func.count(Shipment.id)).where(
                    Shipment.organization_id == user.organization_id,
                    Shipment.customer_id == sub.customer_id,
                    Shipment.pod_status.in_([PodStatus.VERIFIED, PodStatus.SUBMITTED]),
                )
            )
            or 0
        )
        download_url = (
            storage.generate_signed_url(sub.zip_storage_key) if sub.zip_storage_key else None
        )
        items.append(
            CustomerExportPackSummary(
                submission_id=sub.id,
                customer_id=sub.customer_id,
                customer_name=customers.get(sub.customer_id, "Customer"),
                period_label=f"{sub.period_start.strftime('%Y-%m-%d')} to {sub.period_end.strftime('%Y-%m-%d')}",
                pod_count=verified_count,
                status="ready" if sub.zip_storage_key else "processing",
                created_at=sub.submitted_at,
                recipient=sub.recipient or "billing@customer.com",
                download_url=download_url,
                share_url=None,
                expires_at=sub.share_expires_at,
            )
        )
    return items


@router.post("/customer-pod-pack", response_model=CustomerPodPackOut, status_code=201)
def create_customer_pod_pack(
    payload: CustomerPodPackRequest,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> CustomerPodPackOut:
    customer = db.scalar(
        select(Customer).where(
            Customer.id == payload.customer_id, Customer.organization_id == user.organization_id
        )
    )
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found in your organization")

    raw_share_token = None
    share_token_hash = None
    share_expires_at = None
    if payload.create_share_link:
        raw_share_token, share_token_hash = generate_secure_token("share")
        share_expires_at = datetime.now(timezone.utc) + timedelta(days=7)

    submission = CustomerSubmission(
        organization_id=user.organization_id,
        customer_id=payload.customer_id,
        period_start=payload.period_start,
        period_end=payload.period_end,
        recipient=payload.recipient,
        share_token_hash=share_token_hash,
        share_expires_at=share_expires_at,
        created_by=user.id,
    )
    db.add(submission)
    db.flush()

    manifest_key, zip_key, pod_count = build_customer_zip_pack(
        db,
        organization_id=user.organization_id,
        customer_id=payload.customer_id,
        submission_id=submission.id,
    )
    submission.manifest_key = manifest_key
    submission.zip_storage_key = zip_key

    record_audit_log(
        db,
        organization_id=user.organization_id,
        actor_id=f"user:{user.id}",
        action="export.customer_pod_pack",
        entity_type="customer_submission",
        entity_id=submission.id,
        details={"customer_id": payload.customer_id, "zip_key": zip_key, "pod_count": pod_count},
    )
    db.commit()

    download_url = get_storage().generate_signed_url(zip_key)
    return CustomerPodPackOut(
        submission_id=submission.id,
        status="ready",
        pod_count=pod_count,
        download_url=download_url,
        share_url=f"/share/{raw_share_token}" if raw_share_token else None,
    )
