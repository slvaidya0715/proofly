from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.security import create_access_token, hash_password, verify_password
from app.models.enums import UserRole
from app.models.organization import Branch, Organization, User
from app.schemas.auth import (
    CurrentUserResponse,
    LoginRequest,
    RegisterOrganizationRequest,
    TokenResponse,
)

router = APIRouter()


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    login_id = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == login_id))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID or password",
        )
    if user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )

    org = db.get(Organization, user.organization_id)
    org_name = org.name if org else "PODFlow Workspace"
    token = create_access_token(
        subject=user.id,
        organization_id=user.organization_id,
        role=user.role.value,
    )
    return TokenResponse(
        access_token=token,
        organization_id=user.organization_id,
        organization_name=org_name,
        user_id=user.id,
        user_name=user.name,
        email=user.email,
        role=user.role.value,
    )


@router.post("/register-organization", response_model=TokenResponse, status_code=201)
def register_organization(
    payload: RegisterOrganizationRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    login_id = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == login_id))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this user ID or email already exists",
        )

    org = Organization(name=payload.organization_name.strip())
    db.add(org)
    db.flush()

    branch = Branch(
        organization_id=org.id,
        name=payload.branch_name.strip() or "Head Office",
    )
    db.add(branch)

    user = User(
        organization_id=org.id,
        name=payload.name.strip(),
        email=login_id,
        password_hash=hash_password(payload.password),
        role=UserRole.OWNER,
        status="active",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(
        subject=user.id,
        organization_id=org.id,
        role=user.role.value,
    )
    return TokenResponse(
        access_token=token,
        organization_id=org.id,
        organization_name=org.name,
        user_id=user.id,
        user_name=user.name,
        email=user.email,
        role=user.role.value,
    )


@router.get("/me", response_model=CurrentUserResponse)
def get_me(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CurrentUserResponse:
    org = db.get(Organization, user.organization_id)
    return CurrentUserResponse(
        user_id=user.id,
        user_name=user.name,
        email=user.email,
        role=user.role.value,
        organization_id=user.organization_id,
        organization_name=org.name if org else "PODFlow Workspace",
    )
