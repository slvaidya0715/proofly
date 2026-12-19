from enum import Enum


class UserRole(str, Enum):
    OWNER = "owner"
    MANAGER = "manager"
    DOC_EXECUTIVE = "documentation_executive"
    READONLY_REVIEWER = "readonly_reviewer"


class DeliveryStatus(str, Enum):
    CREATED = "created"
    ASSIGNED = "assigned"
    DELIVERED = "delivered"
    EXCEPTION = "exception"


class PodStatus(str, Enum):
    NOT_REQUIRED = "not_required"
    PENDING = "pending"
    UPLOADED_REVIEW_NEEDED = "uploaded_review_needed"
    VERIFIED = "verified"
    REJECTED = "rejected"
    SUBMITTED = "submitted"


class ReviewStatus(str, Enum):
    PENDING_REVIEW = "pending_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    DUPLICATE = "duplicate"


class ReminderChannel(str, Enum):
    EMAIL = "email"
    WHATSAPP = "whatsapp"
    SMS = "sms"


class ReminderStatus(str, Enum):
    SCHEDULED = "scheduled"
    SENT = "sent"
    FAILED = "failed"
