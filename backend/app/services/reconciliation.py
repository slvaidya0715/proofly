from collections import defaultdict
from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.enums import DeliveryStatus, PodStatus
from app.models.master_data import Customer
from app.models.operations import CustomerSubmission
from app.models.organization import Branch
from app.models.shipment import Shipment
from app.schemas.reconciliation import CustomerReconciliationRow, ReconciliationSummary


def compute_reconciliation_summary(
    db: Session,
    *,
    organization_id: str,
    customer_id: str | None = None,
    driver_id: str | None = None,
    branch_id: str | None = None,
) -> ReconciliationSummary:
    stmt = select(Shipment).where(Shipment.organization_id == organization_id)
    if customer_id:
        stmt = stmt.where(Shipment.customer_id == customer_id)
    if driver_id:
        stmt = stmt.where(Shipment.driver_id == driver_id)
    if branch_id:
        stmt = stmt.where(Shipment.branch_id == branch_id)

    shipments = list(db.scalars(stmt).all())
    now = datetime.now(timezone.utc)
    grace = timedelta(hours=settings.POD_OVERDUE_GRACE_HOURS)

    total = len(shipments)
    delivered = sum(1 for s in shipments if s.delivery_status == DeliveryStatus.DELIVERED)
    pod_verified = sum(1 for s in shipments if s.pod_status in (PodStatus.VERIFIED, PodStatus.SUBMITTED))
    needs_review = sum(1 for s in shipments if s.pod_status == PodStatus.UPLOADED_REVIEW_NEEDED)
    rejected = sum(1 for s in shipments if s.pod_status == PodStatus.REJECTED)
    pod_received = pod_verified + needs_review + rejected

    pod_pending = 0
    pod_missing_overdue = 0
    for s in shipments:
        if s.delivery_status == DeliveryStatus.DELIVERED and s.pod_status in (PodStatus.PENDING, PodStatus.REJECTED):
            delivered_at = s.delivered_at
            if delivered_at and delivered_at.tzinfo is None:
                delivered_at = delivered_at.replace(tzinfo=timezone.utc)
            if delivered_at and (now - delivered_at) > grace:
                pod_missing_overdue += 1
            else:
                pod_pending += 1

    requiring_pod = sum(1 for s in shipments if s.pod_status != PodStatus.NOT_REQUIRED)
    completeness = round((pod_verified / requiring_pod) * 100.0, 2) if requiring_pod else 0.0

    return ReconciliationSummary(
        total_shipments=total,
        delivered=delivered,
        pod_received=pod_received,
        pod_verified=pod_verified,
        pod_pending=pod_pending,
        pod_missing_overdue=pod_missing_overdue,
        needs_review=needs_review,
        rejected=rejected,
        submission_completeness_pct=completeness,
    )


def compute_customer_reconciliation(
    db: Session,
    *,
    organization_id: str,
) -> list[CustomerReconciliationRow]:
    customers = list(
        db.scalars(select(Customer).where(Customer.organization_id == organization_id)).all()
    )
    branches = {
        b.id: b.name
        for b in db.scalars(select(Branch).where(Branch.organization_id == organization_id)).all()
    }
    shipments = list(
        db.scalars(select(Shipment).where(Shipment.organization_id == organization_id)).all()
    )
    submissions = list(
        db.scalars(
            select(CustomerSubmission)
            .where(CustomerSubmission.organization_id == organization_id)
            .order_by(CustomerSubmission.submitted_at.desc())
        ).all()
    )

    last_pack_by_customer: dict[str, datetime] = {}
    for sub in submissions:
        if sub.customer_id not in last_pack_by_customer:
            last_pack_by_customer[sub.customer_id] = sub.submitted_at

    by_customer: dict[str, list[Shipment]] = defaultdict(list)
    for s in shipments:
        if s.customer_id:
            by_customer[s.customer_id].append(s)

    now = datetime.now(timezone.utc)
    grace = timedelta(hours=settings.POD_OVERDUE_GRACE_HOURS)
    rows: list[CustomerReconciliationRow] = []

    for cust in customers:
        cust_shipments = by_customer.get(cust.id, [])
        delivered_list = [s for s in cust_shipments if s.delivery_status == DeliveryStatus.DELIVERED]
        total_delivered = len(delivered_list)
        pod_verified = sum(
            1 for s in cust_shipments if s.pod_status in (PodStatus.VERIFIED, PodStatus.SUBMITTED)
        )
        pod_overdue = 0
        pod_pending = 0
        for s in delivered_list:
            if s.pod_status in (PodStatus.PENDING, PodStatus.REJECTED, PodStatus.UPLOADED_REVIEW_NEEDED):
                delivered_at = s.delivered_at
                if delivered_at and delivered_at.tzinfo is None:
                    delivered_at = delivered_at.replace(tzinfo=timezone.utc)
                if delivered_at and (now - delivered_at) > grace and s.pod_status in (
                    PodStatus.PENDING,
                    PodStatus.REJECTED,
                ):
                    pod_overdue += 1
                else:
                    pod_pending += 1

        denom = max(total_delivered, pod_verified)
        completeness = round((pod_verified / denom) * 100.0, 1) if denom else 0.0
        # Estimate billing hold at INR 24,500 average freight per unverified delivered shipment
        unverified_delivered = max(0, total_delivered - pod_verified)
        billing_hold_inr = unverified_delivered * 24500

        branch_name = "Head Office"
        for s in cust_shipments:
            if s.branch_id and s.branch_id in branches:
                branch_name = branches[s.branch_id]
                break

        rows.append(
            CustomerReconciliationRow(
                customer_id=cust.id,
                customer_name=cust.name,
                branch=branch_name,
                total_delivered=total_delivered,
                pod_verified=pod_verified,
                pod_pending=pod_pending,
                pod_overdue=pod_overdue,
                completeness_pct=completeness,
                billing_hold_inr=billing_hold_inr,
                last_pack_sent=last_pack_by_customer.get(cust.id),
            )
        )

    rows.sort(key=lambda r: (r.pod_overdue, r.billing_hold_inr), reverse=True)
    return rows
