from datetime import datetime
from pydantic import BaseModel

from app.models.enums import ReviewStatus


class UploadLinkCreate(BaseModel):
    shipment_id: str
    expires_in_hours: int = 72


class UploadLinkOut(BaseModel):
    id: str
    shipment_id: str
    upload_url: str
    expires_at: datetime


class PublicShipmentContext(BaseModel):
    shipment_code: str
    lr_number: str | None
    destination: str | None
    origin: str | None = None
    customer_name: str | None = None
    vehicle_number: str | None = None
    organization_name: str | None = None
    expires_at: datetime


class PodDocumentOut(BaseModel):
    id: str
    shipment_id: str | None
    original_filename: str
    mime_type: str
    size_bytes: int
    review_status: ReviewStatus
    rejection_reason: str | None
    version: int
    uploaded_at: datetime
    signed_preview_url: str | None = None

    model_config = {"from_attributes": True}


class OcrExtractedFieldsOut(BaseModel):
    lr_number: str
    invoice_number: str
    receiver_name: str
    delivery_date: str
    stamp_detected: bool = True
    signature_detected: bool = True
    shortage_or_damage: str | None = None


class PodReviewQueueItem(BaseModel):
    id: str
    shipment_id: str
    shipment_code: str
    lr_number: str
    invoice_number: str
    customer_name: str
    origin: str
    destination: str
    driver_name: str
    vehicle_number: str
    uploaded_at: datetime
    source_channel: str
    file_name: str
    mime_type: str
    file_size_kb: int
    signed_preview_url: str | None = None
    sha256_duplicate: bool = False
    ocr_confidence: int = 92
    match_status: str = "exact"
    review_status: str
    rejection_reason: str | None = None
    remarks: str | None = None
    extracted: OcrExtractedFieldsOut


class PodReviewRequest(BaseModel):
    action: str  # "approve" | "reject" | "reassign"
    shipment_id: str | None = None
    rejection_reason: str | None = None
