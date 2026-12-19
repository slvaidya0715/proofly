from datetime import datetime
from pydantic import BaseModel


class ReconciliationSummary(BaseModel):
    total_shipments: int
    delivered: int
    pod_received: int
    pod_verified: int
    pod_pending: int
    pod_missing_overdue: int
    needs_review: int
    rejected: int
    submission_completeness_pct: float


class CustomerReconciliationRow(BaseModel):
    customer_id: str
    customer_name: str
    branch: str
    total_delivered: int
    pod_verified: int
    pod_pending: int
    pod_overdue: int
    completeness_pct: float
    billing_hold_inr: int
    last_pack_sent: datetime | None = None
