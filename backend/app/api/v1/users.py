from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.organization import User
from app.services.audit_service import record_audit_log

router = APIRouter()


class TeamUserOut(BaseModel):
    id: str
    name: str
    email: str
    role: str
    status: str

    model_config = {"from_attributes": True}


class TeamUserCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    role: UserRole = UserRole.DOC_EXECUTIVE


class TeamUserStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(active|inactive)$")


@router.get("", response_model=list[TeamUserOut])
def list_team_users(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[User]:
    return list(
        db.scalars(
            select(User)
            .where(User.organization_id == user.organization_id)
            .order_by(User.created_at.asc())
        ).all()
    )


@router.post("", response_model=TeamUserOut, status_code=201)
def create_team_user(
    payload: TeamUserCreate,
    actor: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER)),
    db: Session = Depends(get_db),
) -> User:
    login_id = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == login_id))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this login ID or email already exists",
        )

    if payload.role == UserRole.OWNER and actor.role != UserRole.OWNER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an organization owner can create another owner account",
        )

    new_user = User(
        organization_id=actor.organization_id,
        name=payload.name.strip(),
        email=login_id,
        password_hash=hash_password(payload.password),
        role=payload.role,
        status="active",
    )
    db.add(new_user)
    db.flush()

    record_audit_log(
        db,
        organization_id=actor.organization_id,
        actor_id=f"user:{actor.id}",
        action="user.created",
        entity_type="user",
        entity_id=new_user.id,
        details={"email": new_user.email, "role": new_user.role.value},
    )
    db.commit()
    db.refresh(new_user)
    return new_user


@router.patch("/{user_id}/status", response_model=TeamUserOut)
def update_team_user_status(
    user_id: str,
    payload: TeamUserStatusUpdate,
    actor: User = Depends(require_roles(UserRole.OWNER, UserRole.MANAGER)),
    db: Session = Depends(get_db),
) -> User:
    target = db.scalar(
        select(User).where(User.id == user_id, User.organization_id == actor.organization_id)
    )
    if not target:
        raise HTTPException(status_code=404, detail="User not found in your organization")
    if target.id == actor.id and payload.status != "active":
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
    if target.role == UserRole.OWNER and actor.role != UserRole.OWNER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an organization owner can change an owner account's status",
        )

    target.status = payload.status
    record_audit_log(
        db,
        organization_id=actor.organization_id,
        actor_id=f"user:{actor.id}",
        action="user.status_updated",
        entity_type="user",
        entity_id=target.id,
        details={"status": target.status},
    )
    db.commit()
    db.refresh(target)
    return target
