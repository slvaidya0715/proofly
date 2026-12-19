import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Enum as SAEnum, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.enums import ReviewStatus


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class PodDocument(Base):
    __tablename__ = "pod_documents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    shipment_id: Mapped[str | None] = mapped_column(ForeignKey("shipments.id"), index=True)

    storage_key: Mapped[str] = mapped_column(String(500), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)

    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)  # "driver:<id>" or "user:<id>"
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    review_status: Mapped[ReviewStatus] = mapped_column(
        SAEnum(ReviewStatus), default=ReviewStatus.PENDING_REVIEW, index=True
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)


class PodExtraction(Base):
    __tablename__ = "pod_extractions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    pod_document_id: Mapped[str] = mapped_column(ForeignKey("pod_documents.id"), index=True)

    extracted_lr: Mapped[str | None] = mapped_column(String(64))
    extracted_invoice: Mapped[str | None] = mapped_column(String(64))
    extracted_date: Mapped[str | None] = mapped_column(String(32))
    extracted_receiver: Mapped[str | None] = mapped_column(String(160))
    raw_text_reference: Mapped[str | None] = mapped_column(Text)

    suggested_shipment_id: Mapped[str | None] = mapped_column(ForeignKey("shipments.id"))
    match_score: Mapped[float | None] = mapped_column(Float)
    matched_signals: Mapped[dict | None] = mapped_column(JSON)
    model_version: Mapped[str] = mapped_column(String(64), default="rules-v1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
