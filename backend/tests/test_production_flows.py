import io
from fastapi.testclient import TestClient

from app.core.database import init_db
from app.main import app

init_db()
client = TestClient(app)


def test_health_and_readiness_with_security_headers() -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.headers.get("X-Content-Type-Options") == "nosniff"
    assert health.headers.get("X-Frame-Options") == "DENY"
    assert health.headers.get("X-Request-ID")

    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json()["database"] == "ok"


def test_multi_tenant_registration_isolation_and_smart_csv_import() -> None:
    # Register Org A
    reg_a = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "Org Alpha Logistics",
            "branch_name": "Bengaluru Hub",
            "name": "Alpha Owner",
            "email": "alpha_owner_prod_test@example.com",
            "password": "StrongPassword123",
        },
    )
    assert reg_a.status_code in (201, 409)
    login_a = client.post(
        "/api/v1/auth/login",
        json={"email": "alpha_owner_prod_test@example.com", "password": "StrongPassword123"},
    )
    assert login_a.status_code == 200
    token_a = login_a.json()["access_token"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # Register Org B
    reg_b = client.post(
        "/api/v1/auth/register-organization",
        json={
            "organization_name": "Org Beta Carriers",
            "branch_name": "Pune Hub",
            "name": "Beta Owner",
            "email": "beta_owner_prod_test@example.com",
            "password": "StrongPassword123",
        },
    )
    assert reg_b.status_code in (201, 409)
    login_b = client.post(
        "/api/v1/auth/login",
        json={"email": "beta_owner_prod_test@example.com", "password": "StrongPassword123"},
    )
    assert login_b.status_code == 200
    token_b = login_b.json()["access_token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # Upload customer's own Excel/CSV format using custom Indian logistics headers
    custom_csv = (
        "Bilty No,Inv No,Truck No,From,To\n"
        "LR-CUSTOM-9001,INV-9001,KA-01-AA-1111,Bengaluru,Pune\n"
        "LR-CUSTOM-9002,INV-9002,MH-12-BB-2222,Mumbai,Ahmedabad\n"
    ).encode("utf-8")

    imp = client.post(
        "/api/v1/shipments/import",
        headers=headers_a,
        files={"file": ("daily_dispatch.csv", io.BytesIO(custom_csv), "text/csv")},
    )
    assert imp.status_code == 200
    body = imp.json()
    assert body["total_rows"] == 2
    assert body["imported_count"] + body["skipped_duplicates"] == 2

    # Verify Org A sees its shipments, while Org B sees zero of Org A's shipments
    list_a = client.get("/api/v1/shipments", headers=headers_a)
    list_b = client.get("/api/v1/shipments", headers=headers_b)
    assert list_a.status_code == 200
    assert list_b.status_code == 200
    assert any(s["lr_number"] == "LR-CUSTOM-9001" for s in list_a.json())
    assert not any(s["lr_number"] == "LR-CUSTOM-9001" for s in list_b.json())


def test_seeded_demo_end_to_end_review_preview_and_exports() -> None:
    from app.core.database import SessionLocal
    from app.seed_demo import seed_demo_data

    with SessionLocal() as db:
        seed_demo_data(db)

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@apexfreight.in", "password": "password123"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # 1. Enriched shipments list
    shipments_res = client.get("/api/v1/shipments", headers=headers)
    assert shipments_res.status_code == 200
    shipments = shipments_res.json()
    assert len(shipments) >= 13
    assert any(s.get("customer_name") == "Bharat Auto Components" for s in shipments)

    # 2. Live review queue + HMAC-signed local preview serving
    docs_res = client.get("/api/v1/pod-documents", headers=headers)
    assert docs_res.status_code == 200
    docs = docs_res.json()
    assert len(docs) >= 9
    svg_doc = next(d for d in docs if d["file_name"].endswith(".svg"))
    preview_url = svg_doc["signed_preview_url"]
    assert preview_url and "sig=" in preview_url
    preview_res = client.get(preview_url)
    assert preview_res.status_code == 200
    assert b"<svg" in preview_res.content

    # 3. Tampered signature must be rejected (403)
    bad_preview = client.get(preview_url + "tampered")
    assert bad_preview.status_code == 403

    # 4. Live per-customer reconciliation + exports list + public 7-day share link
    cust_recon = client.get("/api/v1/reconciliation/customers", headers=headers)
    assert cust_recon.status_code == 200
    assert len(cust_recon.json()) >= 4

    exports_res = client.get("/api/v1/exports", headers=headers)
    assert exports_res.status_code == 200
    packs = exports_res.json()
    assert len(packs) >= 1
    zip_res = client.get(packs[0]["download_url"])
    assert zip_res.status_code == 200
    assert zip_res.headers.get("content-type") == "application/zip"

    share_res = client.get("/api/v1/public/share/share_demo_bharat_dec")
    assert share_res.status_code == 200
    assert share_res.json()["customer_name"] == "Bharat Auto Components"

    # 5. Live driver upload link context + automatic OCR extraction on upload
    driver_ctx = client.get("/api/v1/public/pod-upload/pod_demo_lr08412")
    assert driver_ctx.status_code == 200
    assert driver_ctx.json()["lr_number"] == "LR-BLR-08412"

    fake_pdf = b"%PDF-1.4\nLR-BLR-08412\nINV-2026-9910\nGOODS RECEIVED 2026-12-19 Signed\n"
    upload_res = client.post(
        "/api/v1/public/pod-upload/pod_demo_lr08412",
        data={"receiver_name": "Kiran Gate Supervisor", "remarks": "Clean Delivery"},
        files={"file": ("LR-BLR-08412_challan.pdf", io.BytesIO(fake_pdf), "application/pdf")},
    )
    assert upload_res.status_code == 201
    uploaded_doc_id = upload_res.json()["id"]

    # Confirm the uploaded POD automatically ran OCR + deterministic matching and appears in queue
    reprocess_res = client.post(f"/api/v1/pod-documents/{uploaded_doc_id}/reprocess-ocr", headers=headers)
    assert reprocess_res.status_code == 200
    reproc = reprocess_res.json()
    assert reproc["extracted_lr"] == "LR-BLR-08412"
    assert reproc["extracted_invoice"] == "INV-2026-9910"
    assert reproc["match_score"] >= 0.9
