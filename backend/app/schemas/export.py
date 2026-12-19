from datetime import datetime
from pydantic import BaseModel

from app.models.enums import ReminderChannel


class CustomerPodPackRequest(BaseModel):
    customer_id: str
    period_start: datetime
    period_end: datetime
    recipient: str | None = None
    create_share_link: bool = False


class CustomerPodPackOut(BaseModel):
    submission_id: str
    status: str
    pod_count: int = 0
    download_url: str | None = None
    share_url: str | None = None


class CustomerExportPackSummary(BaseModel):
    submission_id: str
    customer_id: str
    customer_name: str
    period_label: str
    pod_count: int
    status: str
    created_at: datetime
    recipient: str
    download_url: str | None = None
    share_url: str | None = None
    expires_at: datetime | None = None


class PublicSharePackOut(BaseModel):
    submission_id: str
    organization_name: str
    customer_name: str
    period_label: str
    recipient: str | None = None
    expires_at: datetime | None = None
    download_url: str


class ReminderCreateRequest(BaseModel):
    recipient: str
    channel: ReminderChannel = ReminderChannel.EMAIL
