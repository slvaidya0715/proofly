from fastapi import APIRouter

from app.api.v1 import (
    audit_logs,
    auth,
    exports,
    pod_documents,
    public_upload,
    reconciliation,
    shipments,
    upload_links,
    users,
)

api_router = APIRouter()
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(shipments.router, prefix="/shipments", tags=["shipments"])
api_router.include_router(upload_links.router, prefix="/upload-links", tags=["upload-links"])
api_router.include_router(public_upload.router, prefix="/public", tags=["driver-upload"])
api_router.include_router(pod_documents.router, prefix="/pod-documents", tags=["pod-documents"])
api_router.include_router(reconciliation.router, prefix="/reconciliation", tags=["reconciliation"])
api_router.include_router(exports.router, prefix="/exports", tags=["exports"])
api_router.include_router(audit_logs.router, prefix="/audit-logs", tags=["audit-logs"])
