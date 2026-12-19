from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=4, max_length=128)


class RegisterOrganizationRequest(BaseModel):
    organization_name: str = Field(..., min_length=2, max_length=200)
    branch_name: str = Field(default="Head Office", max_length=160)
    name: str = Field(..., min_length=2, max_length=160)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    organization_id: str
    organization_name: str
    user_id: str
    user_name: str
    email: str
    role: str


class CurrentUserResponse(BaseModel):
    user_id: str
    user_name: str
    email: str
    role: str
    organization_id: str
    organization_name: str
