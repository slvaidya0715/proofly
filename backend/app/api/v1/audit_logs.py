from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.database import get_db
from app.models.enums import UserRole
from app.models.operations import AuditLog
from app.models.organization import User

router = APIRouter()


@router.get("")
def list_audit_logs(
    limit: int = Query(default=100, le=200),
    action: str | None = Query(default=None),
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(AuditLog).where(AuditLog.organization_id == user.organization_id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    logs = db.scalars(stmt.order_by(AuditLog.timestamp.desc()).limit(limit)).all()

    users_by_id = {
        u.id: u.name
        for u in db.scalars(select(User).where(User.organization_id == user.organization_id)).all()
    }

    result: list[dict] = []
    for l in logs:
        actor_label = l.actor_id
        if l.actor_id.startswith("user:"):
            uid = l.actor_id.split(":", 1)[1]
            actor_label = users_by_id.get(uid, l.actor_id)
        elif l.actor_id.startswith("driver:"):
            actor_label = "Driver (Upload Portal)"
        elif l.actor_id.startswith("ocr:"):
            actor_label = f"OCR Engine ({l.actor_id.split(':', 1)[1]})"

        result.append(
            {
                "id": l.id,
                "actor_id": l.actor_id,
                "actor_label": actor_label,
                "action": l.action,
                "entity_type": l.entity_type,
                "entity_id": l.entity_id,
                "timestamp": l.timestamp.isoformat(),
                "details": l.details,
            }
        )
    return result
