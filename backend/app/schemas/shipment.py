from datetime import datetime
from pydantic import BaseModel

from app.models.enums import DeliveryStatus, PodStatus


class ShipmentCreate(BaseModel):
    shipment_code: str
    lr_number: str | None = None
    invoice_number: str | None = None
    customer_id: str | None = None
    branch_id: str | None = None
    vehicle_number: str | None = None
    origin: str | None = None
    destination: str | None = None
    planned_delivery_at: datetime | None = None


class ShipmentOut(BaseModel):
    id: str
    organization_id: str
    shipment_code: str
    lr_number: str | None
    invoice_number: str | None
    customer_id: str | None
    customer_name: str | None = None
    branch_name: str | None = None
    driver_id: str | None
    driver_name: str | None = None
    driver_phone: str | None = None
    vehicle_number: str | None
    origin: str | None
    destination: str | None
    delivery_status: DeliveryStatus
    pod_status: PodStatus
    delivered_at: datetime | None
    overdue_hours: int | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class AssignDriverRequest(BaseModel):
    driver_id: str
    vehicle_number: str | None = None


class ImportRowError(BaseModel):
    row_number: int
    field: str
    message: str


class ShipmentImportResult(BaseModel):
    total_rows: int
    imported_count: int
    skipped_duplicates: int
    errors: list[ImportRowError]
