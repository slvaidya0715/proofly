from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.organization import User
from app.schemas.reconciliation import CustomerReconciliationRow, ReconciliationSummary
from app.services.reconciliation import compute_customer_reconciliation, compute_reconciliation_summary

router = APIRouter()


@router.get("", response_model=ReconciliationSummary)
def get_reconciliation(
    customer_id: str | None = Query(default=None),
    driver_id: str | None = Query(default=None),
    branch_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReconciliationSummary:
    return compute_reconciliation_summary(
        db,
        organization_id=user.organization_id,
        customer_id=customer_id,
        driver_id=driver_id,
        branch_id=branch_id,
    )


@router.get("/customers", response_model=list[CustomerReconciliationRow])
def get_customer_reconciliation(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerReconciliationRow]:
    return compute_customer_reconciliation(db, organization_id=user.organization_id)
