import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db
from app.main import create_app, rate_limiter
from app.models.master_data import Customer, Driver
from app.models.organization import User
from app.models.pod import PodDocument
from app.seed_demo import seed_demo_data


def _build_sat_client(tmp_path: Path):
    rate_limiter._hits.clear()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=engine)

    settings.STORAGE_BACKEND = "local"
    settings.LOCAL_STORAGE_DIR = str(tmp_path / "sat_storage")
    settings.AUTO_SEED_DEMO = False

    app = create_app()

    def _override_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    return TestClient(app), TestingSession


def _make_challan_png(lr_number: str, invoice_number: str) -> bytes:
    img = Image.new("RGB", (760, 320), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((24, 24), "SIGNED DELIVERY CHALLAN", fill=(0, 0, 0))
    draw.text((24, 84), f"LR NO: {lr_number}", fill=(0, 0, 0))
    draw.text((24, 144), f"INVOICE NO: {invoice_number}", fill=(0, 0, 0))
    draw.text((24, 204), "RECEIVED BY: RAMESH KUMAR", fill=(0, 0, 0))
    draw.text((24, 254), "GOODS RECEIVED STAMP VERIFIED", fill=(0, 0, 180))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_sat_01_cors_proxy_ip_options_and_preview_headers(tmp_path: Path) -> None:
    client, SessionMaker = _build_sat_client(tmp_path)
    with SessionMaker() as db:
        seed_demo_data(db)

    # OPTIONS preflight should return CORS headers and not consume auth rate limit
    preflight = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://localhost:3000"

    # Standard API response sets X-Frame-Options: DENY
    health = client.get("/health", headers={"X-Forwarded-For": "203.0.113.10, 10.0.0.1"})
    assert health.status_code == 200
    assert health.headers.get("x-frame-options") == "DENY"

    # Signed local preview omits X-Frame-Options: DENY so PDF iframes render in Review Queue
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@apexfreight.in", "password": "password123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    docs = client.get("/api/v1/pod-documents", headers={"Authorization": f"Bearer {token}"}).json()
    assert len(docs) >= 1
    preview = client.get(docs[0]["signed_preview_url"])
    assert preview.status_code == 200
    assert "x-frame-options" not in {k.lower() for k in preview.headers.keys()}


def test_sat_02_ephemeral_disk_wipe_recovery_on_restart(tmp_path: Path) -> None:
    client, SessionMaker = _build_sat_client(tmp_path)
    with SessionMaker() as db:
        seed_demo_data(db)

    # Simulate Render free-tier ephemeral disk wipe
    storage_root = Path(settings.LOCAL_STORAGE_DIR)
    for file_path in storage_root.rglob("*"):
        if file_path.is_file():
            file_path.unlink()

    # Re-run startup seed_demo_data (DB already populated, disk wiped)
    with SessionMaker() as db:
        result = seed_demo_data(db)
        assert result["seeded"] == 0
        assert result["restored_files"] >= 4

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@apexfreight.in", "password": "password123"},
    )
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # All seeded POD previews and export ZIPs should work again (HTTP 200)
    docs = client.get("/api/v1/pod-documents", headers=headers).json()
    assert len(docs) >= 3
    for doc in docs:
        resp = client.get(doc["signed_preview_url"])
        assert resp.status_code == 200

    packs = client.get("/api/v1/exports", headers=headers).json()
    assert len(packs) >= 1
    zip_resp = client.get(packs[0]["download_url"])
    assert zip_resp.status_code == 200
    assert zip_resp.headers["content-type"] == "application/zip"


def test_sat_03_rbac_privilege_escalation_and_tenant_isolation(tmp_path: Path) -> None:
    client, SessionMaker = _build_sat_client(tmp_path)

    org_a = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "Alpha Logistics",
            "branch_name": "Bengaluru Hub",
            "name": "Alpha Owner",
            "email": "owner@alpha.test",
            "password": "password123",
        },
    ).json()
    org_b = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "Beta Carriers",
            "branch_name": "Pune Hub",
            "name": "Beta Owner",
            "email": "owner@beta.test",
            "password": "password123",
        },
    ).json()

    headers_a = {"Authorization": f"Bearer {org_a['access_token']}"}
    headers_b = {"Authorization": f"Bearer {org_b['access_token']}"}

    # Org A Owner creates Manager + Read-Only Reviewer
    mgr = client.post(
        "/api/v1/users",
        headers=headers_a,
        json={
            "name": "Alpha Manager",
            "email": "mgr@alpha.test",
            "password": "password123",
            "role": "manager",
        },
    )
    assert mgr.status_code == 201
    ro = client.post(
        "/api/v1/users",
        headers=headers_a,
        json={
            "name": "Alpha Auditor",
            "email": "audit@alpha.test",
            "password": "password123",
            "role": "readonly_reviewer",
        },
    )
    assert ro.status_code == 201

    mgr_token = client.post(
        "/api/v1/auth/login",
        json={"email": "mgr@alpha.test", "password": "password123"},
    ).json()["access_token"]
    ro_token = client.post(
        "/api/v1/auth/login",
        json={"email": "audit@alpha.test", "password": "password123"},
    ).json()["access_token"]

    # Manager CANNOT deactivate Owner (403)
    deact_owner = client.patch(
        f"/api/v1/users/{org_a['user_id']}/status",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"status": "inactive"},
    )
    assert deact_owner.status_code == 403

    # Read-only reviewer CANNOT import shipments (403)
    ro_import = client.post(
        "/api/v1/shipments/import",
        headers={"Authorization": f"Bearer {ro_token}"},
        files={"file": ("test.csv", b"LR No\nLR-1\n", "text/csv")},
    )
    assert ro_import.status_code == 403

    # Cross-tenant driver/customer isolation: Org B creates a Driver & Customer
    with SessionMaker() as db:
        drv_b = Driver(organization_id=org_b["organization_id"], name="Beta Driver", phone="+919999999999")
        cust_b = Customer(organization_id=org_b["organization_id"], name="Beta Customer")
        db.add_all([drv_b, cust_b])
        db.commit()
        drv_b_id, cust_b_id = drv_b.id, cust_b.id

    # Org A creates shipment; duplicate shipment_code returns 409
    shp1 = client.post(
        "/api/v1/shipments",
        headers=headers_a,
        json={"shipment_code": "SHP-ALPHA-1", "lr_number": "LR-A-001"},
    )
    assert shp1.status_code == 201
    shp_dup = client.post(
        "/api/v1/shipments",
        headers=headers_a,
        json={"shipment_code": "SHP-ALPHA-1", "lr_number": "LR-A-002"},
    )
    assert shp_dup.status_code == 409

    # Org A CANNOT assign Org B's driver (404) or export Org B's customer (404)
    bad_assign = client.post(
        f"/api/v1/shipments/{shp1.json()['id']}/assign-driver",
        headers=headers_a,
        json={"driver_id": drv_b_id},
    )
    assert bad_assign.status_code == 404

    bad_export = client.post(
        "/api/v1/exports/customer-pod-pack",
        headers=headers_a,
        json={
            "customer_id": cust_b_id,
            "period_start": "2026-12-01T00:00:00Z",
            "period_end": "2026-12-20T23:59:59Z",
            "recipient": "ap@beta.test",
            "create_share_link": True,
        },
    )
    assert bad_export.status_code == 404

    # Org B cannot see Org A's shipments
    assert client.get("/api/v1/shipments", headers=headers_b).json() == []


def test_sat_04_csv_latin1_and_corrupt_xlsx_handling(tmp_path: Path) -> None:
    client, _ = _build_sat_client(tmp_path)
    reg = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "Excel Fleet",
            "branch_name": "HQ",
            "name": "Fleet Owner",
            "email": "excel@fleet.test",
            "password": "password123",
        },
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    # Windows-1252 encoded CSV (en-dash U+2013 -> raw byte 0x96 in cp1252, invalid UTF-8)
    cp1252_csv = "Bilty No,Bill No,From,To\nLR-WIN-101,INV-WIN-101,Bengaluru \u2013 Peenya,Hosur\n".encode(
        "cp1252"
    )
    res_csv = client.post(
        "/api/v1/shipments/import",
        headers=headers,
        files={"file": ("legacy.csv", cp1252_csv, "text/csv")},
    )
    assert res_csv.status_code == 200
    assert res_csv.json()["imported_count"] == 1

    # Corrupt .xlsx returns 400 (not 500)
    res_bad_xlsx = client.post(
        "/api/v1/shipments/import",
        headers=headers,
        files={"file": ("corrupt.xlsx", b"not-a-real-zip-xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res_bad_xlsx.status_code == 400


def test_sat_05_full_e2e_driver_upload_ocr_review_export_and_audit(tmp_path: Path) -> None:
    client, SessionMaker = _build_sat_client(tmp_path)
    reg = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "SAT Transport Co",
            "branch_name": "Bengaluru Hub",
            "name": "SAT Owner",
            "email": "sat@transport.test",
            "password": "password123",
        },
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    with SessionMaker() as db:
        cust = Customer(organization_id=reg["organization_id"], name="SAT Auto Parts")
        db.add(cust)
        db.commit()
        cust_id = cust.id

    # 1. Create shipment
    shp = client.post(
        "/api/v1/shipments",
        headers=headers,
        json={
            "shipment_code": "SHP-SAT-900",
            "lr_number": "LR-SAT-900",
            "invoice_number": "INV-SAT-900",
            "customer_id": cust_id,
            "origin": "Bengaluru",
            "destination": "Chennai",
        },
    ).json()

    # 2. Generate driver upload link
    link_res = client.post(
        "/api/v1/upload-links",
        headers=headers,
        json={"shipment_id": shp["id"], "expires_in_hours": 48},
    )
    assert link_res.status_code == 201
    link_data = link_res.json()
    raw_token = link_data["upload_url"].split("/upload/")[1]

    # 3. Invalid file upload must return 400 and NOT mark shipment delivered
    bad_upload = client.post(
        f"/api/v1/public/pod-upload/{raw_token}",
        data={"receiver_name": "Bad Upload"},
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_upload.status_code == 400
    shp_after_bad = client.get(f"/api/v1/shipments/{shp['id']}", headers=headers).json()
    assert shp_after_bad["delivery_status"] == "created"

    # 4. Valid PNG challan upload
    png_bytes = _make_challan_png("LR-SAT-900", "INV-SAT-900")
    ok_upload = client.post(
        f"/api/v1/public/pod-upload/{raw_token}",
        data={"receiver_name": "Ramesh Kumar", "remarks": "Clean Delivery"},
        files={"file": ("LR-SAT-900_challan.png", png_bytes, "image/png")},
    )
    assert ok_upload.status_code == 201
    doc_id = ok_upload.json()["id"]

    # 5. Duplicate SHA-256 upload gets flagged
    dup_upload = client.post(
        f"/api/v1/public/pod-upload/{raw_token}",
        data={"receiver_name": "Ramesh Kumar"},
        files={"file": ("LR-SAT-900_dup.png", png_bytes, "image/png")},
    )
    assert dup_upload.status_code == 201
    assert dup_upload.json()["review_status"] == "duplicate"

    # 6. Revoke link -> subsequent GET returns 404
    rev = client.post(f"/api/v1/upload-links/{link_data['id']}/revoke", headers=headers)
    assert rev.status_code == 200
    assert client.get(f"/api/v1/public/pod-upload/{raw_token}").status_code == 404

    # 7. Approve POD -> returns signed_preview_url & updates shipment to VERIFIED
    approve = client.post(
        f"/api/v1/pod-documents/{doc_id}/review",
        headers=headers,
        json={"action": "approve", "shipment_id": shp["id"]},
    )
    assert approve.status_code == 200
    assert approve.json()["signed_preview_url"]
    shp_verified = client.get(f"/api/v1/shipments/{shp['id']}", headers=headers).json()
    assert shp_verified["pod_status"] == "verified"

    # 8. Generate Customer ZIP Pack + 7-day Share Link
    pack = client.post(
        "/api/v1/exports/customer-pod-pack",
        headers=headers,
        json={
            "customer_id": cust_id,
            "period_start": "2026-12-01T00:00:00Z",
            "period_end": "2026-12-31T23:59:59Z",
            "recipient": "ap@satauto.in",
            "create_share_link": True,
        },
    )
    assert pack.status_code == 201
    pack_data = pack.json()
    assert pack_data["pod_count"] == 1
    assert pack_data["share_url"].startswith("/share/")

    share_token = pack_data["share_url"].split("/share/")[1]
    share_res = client.get(f"/api/v1/public/share/{share_token}")
    assert share_res.status_code == 200
    zip_dl = client.get(share_res.json()["download_url"])
    assert zip_dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_dl.content)) as zf:
        names = zf.namelist()
        assert "manifest.csv" in names
        assert any(n.startswith("pods/LR-SAT-900_") for n in names)

    # 9. Missing file on reprocess-ocr returns clean 404 (not 500)
    with SessionMaker() as db:
        doc = db.scalar(select(PodDocument).where(PodDocument.id == doc_id))
        assert doc is not None
        (Path(settings.LOCAL_STORAGE_DIR) / doc.storage_key).unlink()
    missing_ocr = client.post(f"/api/v1/pod-documents/{doc_id}/reprocess-ocr", headers=headers)
    assert missing_ocr.status_code == 404

    # 10. Audit trail contains full end-to-end compliance events
    audit_res = client.get("/api/v1/audit-logs", headers=headers)
    assert audit_res.status_code == 200
    actions = {item["action"] for item in audit_res.json()}
    assert {
        "shipment.created",
        "pod.uploaded",
        "pod.ocr_completed",
        "pod.approve",
        "export.customer_pod_pack",
    }.issubset(actions)
