from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.models.enums import DeliveryStatus, PodStatus, UserRole
from app.models.master_data import Customer, Driver
from app.models.operations import Reminder
from app.models.organization import Branch, User
from app.models.shipment import Shipment
from app.schemas.export import ReminderCreateRequest
from app.schemas.shipment import AssignDriverRequest, ShipmentCreate, ShipmentImportResult, ShipmentOut
from app.services.audit_service import record_audit_log
from app.services.shipment_import import import_shipments_file

router = APIRouter()


def _serialize_shipments(db: Session, organization_id: str, shipments: list[Shipment]) -> list[ShipmentOut]:
    if not shipments:
        return []
    customers = {
        c.id: c.name
        for c in db.scalars(select(Customer).where(Customer.organization_id == organization_id)).all()
    }
    branches = {
        b.id: b.name
        for b in db.scalars(select(Branch).where(Branch.organization_id == organization_id)).all()
    }
    drivers = {
        d.id: (d.name, d.phone)
        for d in db.scalars(select(Driver).where(Driver.organization_id == organization_id)).all()
    }
    now = datetime.now(timezone.utc)
    result: list[ShipmentOut] = []
    for s in shipments:
        out = ShipmentOut.model_validate(s)
        out.customer_name = customers.get(s.customer_id) if s.customer_id else None
        out.branch_name = branches.get(s.branch_id) if s.branch_id else None
        if s.driver_id and s.driver_id in drivers:
            out.driver_name, out.driver_phone = drivers[s.driver_id]
        if (
            s.delivery_status == DeliveryStatus.DELIVERED
            and s.pod_status in (PodStatus.PENDING, PodStatus.REJECTED)
            and s.delivered_at
        ):
            delivered_at = s.delivered_at if s.delivered_at.tzinfo else s.delivered_at.replace(tzinfo=timezone.utc)
            hours = int((now - delivered_at).total_seconds() // 3600)
            if hours > 0:
                out.overdue_hours = hours
        result.append(out)
    return result


@router.get("", response_model=list[ShipmentOut])
def list_shipments(
    lr_number: str | None = Query(default=None),
    customer_id: str | None = Query(default=None),
    pod_status: PodStatus | None = Query(default=None),
    delivery_status: DeliveryStatus | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ShipmentOut]:
    stmt = select(Shipment).where(Shipment.organization_id == user.organization_id)
    if lr_number:
        stmt = stmt.where(Shipment.lr_number.ilike(f"%{lr_number}%"))
    if customer_id:
        stmt = stmt.where(Shipment.customer_id == customer_id)
    if pod_status:
        stmt = stmt.where(Shipment.pod_status == pod_status)
    if delivery_status:
        stmt = stmt.where(Shipment.delivery_status == delivery_status)
    rows = list(db.scalars(stmt.order_by(Shipment.created_at.desc())).all())
    return _serialize_shipments(db, user.organization_id, rows)


@router.post("", response_model=ShipmentOut, status_code=201)
def create_shipment(
    payload: ShipmentCreate,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> ShipmentOut:
    existing = db.scalar(
        select(Shipment).where(
            Shipment.organization_id == user.organization_id,
            Shipment.shipment_code == payload.shipment_code.strip(),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="A shipment with this shipment_code already exists")

    if payload.customer_id:
        customer = db.scalar(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.organization_id == user.organization_id
            )
        )
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found in your organization")
    if payload.branch_id:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == payload.branch_id, Branch.organization_id == user.organization_id
            )
        )
        if not branch:
            raise HTTPException(status_code=404, detail="Branch not found in your organization")

    shipment = Shipment(organization_id=user.organization_id, **payload.model_dump())
    db.add(shipment)
    db.flush()
    record_audit_log(
        db,
        organization_id=user.organization_id,
        actor_id=f"user:{user.id}",
        action="shipment.created",
        entity_type="shipment",
        entity_id=shipment.id,
    )
    db.commit()
    db.refresh(shipment)
    return _serialize_shipments(db, user.organization_id, [shipment])[0]


@router.post("/import", response_model=ShipmentImportResult)
async def import_shipments(
    file: UploadFile = File(...),
    column_map: str | None = Form(default=None),
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER)),
    db: Session = Depends(get_db),
) -> ShipmentImportResult:
    import json

    content = await file.read()
    parsed_map: dict[str, str] | None = None
    if column_map:
        try:
            loaded = json.loads(column_map)
            if isinstance(loaded, dict):
                parsed_map = {str(k): str(v) for k, v in loaded.items() if v}
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Invalid column_map JSON")

    try:
        return import_shipments_file(
            db,
            organization_id=user.organization_id,
            filename=file.filename or "upload.csv",
            content=content,
            column_map=parsed_map,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{shipment_id}", response_model=ShipmentOut)
def get_shipment(
    shipment_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShipmentOut:
    shipment = db.scalar(
        select(Shipment).where(Shipment.id == shipment_id, Shipment.organization_id == user.organization_id)
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")
    return _serialize_shipments(db, user.organization_id, [shipment])[0]


@router.post("/{shipment_id}/assign-driver", response_model=ShipmentOut)
def assign_driver(
    shipment_id: str,
    payload: AssignDriverRequest,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER)),
    db: Session = Depends(get_db),
) -> ShipmentOut:
    shipment = db.scalar(
        select(Shipment).where(Shipment.id == shipment_id, Shipment.organization_id == user.organization_id)
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")

    driver = db.scalar(
        select(Driver).where(
            Driver.id == payload.driver_id, Driver.organization_id == user.organization_id
        )
    )
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found in your organization")

    shipment.driver_id = driver.id
    if payload.vehicle_number:
        shipment.vehicle_number = payload.vehicle_number
    shipment.delivery_status = DeliveryStatus.ASSIGNED
    record_audit_log(
        db,
        organization_id=user.organization_id,
        actor_id=f"user:{user.id}",
        action="shipment.driver_assigned",
        entity_type="shipment",
        entity_id=shipment.id,
        details={"driver_id": driver.id},
    )
    db.commit()
    db.refresh(shipment)
    return _serialize_shipments(db, user.organization_id, [shipment])[0]


@router.post("/{shipment_id}/reminders", status_code=202)
def trigger_reminder(
    shipment_id: str,
    payload: ReminderCreateRequest,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    shipment = db.scalar(
        select(Shipment).where(Shipment.id == shipment_id, Shipment.organization_id == user.organization_id)
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")

    reminder = Reminder(
        organization_id=user.organization_id,
        shipment_id=shipment.id,
        recipient=payload.recipient,
        channel=payload.channel,
    )
    db.add(reminder)
    db.commit()
    return {"reminder_id": reminder.id, "status": reminder.status.value}
