import csv
import io
import zipfile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import get_storage
from app.models.enums import PodStatus, ReviewStatus
from app.models.pod import PodDocument
from app.models.shipment import Shipment


def build_customer_zip_pack(
    db: Session,
    *,
    organization_id: str,
    customer_id: str,
    submission_id: str,
) -> tuple[str, str, int]:
    """Packages verified POD files + CSV manifest into a private ZIP archive.
    Returns (manifest_key, zip_key, pod_count).
    """
    shipments = list(
        db.scalars(
            select(Shipment).where(
                Shipment.organization_id == organization_id,
                Shipment.customer_id == customer_id,
                Shipment.pod_status.in_([PodStatus.VERIFIED, PodStatus.SUBMITTED]),
            )
        ).all()
    )

    storage = get_storage()
    manifest_buf = io.StringIO()
    writer = csv.writer(manifest_buf)
    writer.writerow(["shipment_code", "lr_number", "invoice_number", "delivered_at", "pod_filename"])

    pod_count = 0
    seen_names: set[str] = set()
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for shipment in shipments:
            doc = db.scalar(
                select(PodDocument)
                .where(
                    PodDocument.organization_id == organization_id,
                    PodDocument.shipment_id == shipment.id,
                    PodDocument.review_status == ReviewStatus.APPROVED,
                )
                .order_by(PodDocument.version.desc())
            )
            if not doc:
                continue
            try:
                file_bytes = storage.get_bytes(doc.storage_key)
            except FileNotFoundError:
                continue
            safe_name = f"{shipment.lr_number or shipment.shipment_code}_{doc.original_filename}"
            if safe_name in seen_names:
                safe_name = f"{shipment.id[:8]}_{safe_name}"
            seen_names.add(safe_name)
            zf.writestr(f"pods/{safe_name}", file_bytes)
            writer.writerow(
                [shipment.shipment_code, shipment.lr_number, shipment.invoice_number, shipment.delivered_at, safe_name]
            )
            pod_count += 1
        zf.writestr("manifest.csv", manifest_buf.getvalue().encode("utf-8"))

    manifest_key = f"org/{organization_id}/exports/{submission_id}/manifest.csv"
    zip_key = f"org/{organization_id}/exports/{submission_id}/pod_pack.zip"
    storage.put_bytes(manifest_key, manifest_buf.getvalue().encode("utf-8"), "text/csv")
    storage.put_bytes(zip_key, zip_buf.getvalue(), "application/zip")
    return manifest_key, zip_key, pod_count
