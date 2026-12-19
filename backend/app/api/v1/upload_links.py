from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.database import get_db
from app.core.security import generate_secure_token
from app.models.enums import UserRole
from app.models.organization import User
from app.models.shipment import Shipment, UploadLink
from app.schemas.pod import UploadLinkCreate, UploadLinkOut

router = APIRouter()


@router.post("", response_model=UploadLinkOut, status_code=201)
def create_upload_link(
    payload: UploadLinkCreate,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER, UserRole.DOC_EXECUTIVE)),
    db: Session = Depends(get_db),
) -> UploadLinkOut:
    shipment = db.scalar(
        select(Shipment).where(
            Shipment.id == payload.shipment_id, Shipment.organization_id == user.organization_id
        )
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")

    raw_token, token_hash = generate_secure_token("pod")
    expires_at = datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours)

    link = UploadLink(
        organization_id=user.organization_id,
        shipment_id=shipment.id,
        token_hash=token_hash,
        expires_at=expires_at,
        created_by=user.id,
    )
    db.add(link)
    db.commit()
    return UploadLinkOut(
        id=link.id,
        shipment_id=shipment.id,
        upload_url=f"/upload/{raw_token}",
        expires_at=expires_at,
    )


@router.post("/{link_id}/revoke")
def revoke_upload_link(
    link_id: str,
    user: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    link = db.scalar(
        select(UploadLink).where(UploadLink.id == link_id, UploadLink.organization_id == user.organization_id)
    )
    if not link:
        raise HTTPException(status_code=404, detail="Upload link not found")
    link.is_revoked = True
    db.commit()
    return {"status": "revoked"}
