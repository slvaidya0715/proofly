"""Idempotent demo data seeder for PODFlow.

Populates the 3 demo organizations shown on /login so live backend authentication,
shipments, driver upload links, office review queue with visual challan previews,
customer reconciliation, and ZIP export packs work immediately out of the box.

Run manually:
    python -m app.seed_demo
"""

from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal, init_db
from app.core.security import hash_password, hash_token
from app.core.storage import get_storage
from app.models.enums import DeliveryStatus, PodStatus, ReviewStatus, UserRole
from app.models.master_data import Customer, Driver
from app.models.operations import CustomerSubmission
from app.models.organization import Branch, Organization, User
from app.models.pod import PodDocument, PodExtraction
from app.models.shipment import Shipment, UploadLink
from app.services.export_service import build_customer_zip_pack

logger = logging.getLogger("podflow.seed")


def _render_challan_svg(
    *,
    org_name: str,
    lr_number: str,
    invoice_number: str,
    customer_name: str,
    origin: str,
    destination: str,
    vehicle_number: str,
    receiver_name: str,
    delivery_date: str,
    remarks: str,
) -> bytes:
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1060" viewBox="0 0 840 1060">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fffdf8"/>
      <stop offset="100%" stop-color="#f7f4ec"/>
    </linearGradient>
  </defs>
  <rect width="840" height="1060" fill="url(#paper)"/>
  <rect x="34" y="34" width="772" height="992" rx="8" fill="none" stroke="#1e293b" stroke-width="2.5"/>
  <rect x="34" y="34" width="772" height="118" fill="#0f172a"/>
  <text x="64" y="84" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="700" fill="#ffffff">{org_name.upper()}</text>
  <text x="64" y="114" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#94a3b8">CONSIGNEE COPY • LORRY RECEIPT / PROOF OF DELIVERY CHALLAN</text>
  <rect x="590" y="58" width="186" height="58" rx="6" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
  <text x="683" y="81" text-anchor="middle" font-family="monospace" font-size="12" fill="#94a3b8">LR / BILTY NO.</text>
  <text x="683" y="105" text-anchor="middle" font-family="monospace" font-size="18" font-weight="700" fill="#38bdf8">{lr_number}</text>

  <g font-family="Arial, Helvetica, sans-serif" fill="#0f172a">
    <text x="64" y="196" font-size="12" font-weight="700" fill="#64748b">CONSIGNEE / CUSTOMER</text>
    <text x="64" y="222" font-size="22" font-weight="700">{customer_name}</text>

    <text x="520" y="196" font-size="12" font-weight="700" fill="#64748b">INVOICE NUMBER</text>
    <text x="520" y="222" font-family="monospace" font-size="19" font-weight="700">{invoice_number}</text>

    <line x1="64" y1="248" x2="776" y2="248" stroke="#cbd5e1" stroke-width="1.5"/>

    <text x="64" y="286" font-size="12" font-weight="700" fill="#64748b">ORIGIN</text>
    <text x="64" y="312" font-size="18" font-weight="600">{origin}</text>

    <text x="340" y="286" font-size="12" font-weight="700" fill="#64748b">DESTINATION</text>
    <text x="340" y="312" font-size="18" font-weight="600">{destination}</text>

    <text x="600" y="286" font-size="12" font-weight="700" fill="#64748b">VEHICLE NO.</text>
    <text x="600" y="312" font-family="monospace" font-size="18" font-weight="700">{vehicle_number}</text>

    <rect x="64" y="350" width="712" height="42" fill="#e2e8f0"/>
    <text x="82" y="376" font-size="13" font-weight="700" fill="#334155">DESCRIPTION OF GOODS</text>
    <text x="450" y="376" font-size="13" font-weight="700" fill="#334155">PKGS</text>
    <text x="550" y="376" font-size="13" font-weight="700" fill="#334155">WEIGHT (KG)</text>
    <text x="678" y="376" font-size="13" font-weight="700" fill="#334155">STATUS</text>

    <rect x="64" y="392" width="712" height="110" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>
    <text x="82" y="428" font-size="16" font-weight="600">Industrial Assemblies &amp; Palletized Cargo</text>
    <text x="82" y="454" font-size="13" fill="#475569">Sealed in transit • E-Way Bill verified at dispatch gate</text>
    <text x="450" y="428" font-family="monospace" font-size="16" font-weight="700">24</text>
    <text x="550" y="428" font-family="monospace" font-size="16" font-weight="700">4,850</text>
    <text x="678" y="428" font-size="14" font-weight="700" fill="#059669">DELIVERED</text>

    <text x="64" y="556" font-size="12" font-weight="700" fill="#64748b">DELIVERY REMARKS / GATE ENDORSEMENT</text>
    <rect x="64" y="570" width="712" height="72" rx="6" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
    <text x="84" y="612" font-size="16" fill="#1e293b">{remarks}</text>
  </g>

  <!-- Stamp -->
  <g transform="translate(520, 690) rotate(-11)">
    <rect x="0" y="0" width="230" height="114" rx="10" fill="none" stroke="#1d4ed8" stroke-width="4" opacity="0.82"/>
    <rect x="6" y="6" width="218" height="102" rx="6" fill="none" stroke="#1d4ed8" stroke-width="1.5" opacity="0.82"/>
    <text x="115" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="15" font-weight="800" fill="#1d4ed8">GOODS RECEIVED</text>
    <text x="115" y="62" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#1d4ed8">{customer_name[:22].upper()}</text>
    <text x="115" y="88" text-anchor="middle" font-family="monospace" font-size="14" font-weight="700" fill="#1d4ed8">{delivery_date}</text>
  </g>

  <!-- Signature Block -->
  <g font-family="Arial, Helvetica, sans-serif">
    <text x="64" y="720" font-size="12" font-weight="700" fill="#64748b">RECEIVER ACKNOWLEDGEMENT</text>
    <text x="64" y="748" font-size="18" font-weight="700" fill="#0f172a">{receiver_name}</text>
    <text x="64" y="772" font-size="13" fill="#475569">Delivered on {delivery_date} • Gate Pass Verified</text>
    <path d="M 74 845 C 110 795, 145 865, 185 815 C 215 785, 240 855, 295 820" fill="none" stroke="#1e3a8a" stroke-width="3.2" stroke-linecap="round"/>
    <line x1="64" y1="868" x2="340" y2="868" stroke="#64748b" stroke-width="1.5"/>
    <text x="64" y="892" font-size="12" fill="#64748b">Authorized Receiver Signature</text>
  </g>

  <text x="64" y="986" font-family="monospace" font-size="11" fill="#94a3b8">PODFlow Verified Digital Archive • SHA-256 Integrity Checked</text>
</svg>"""
    return svg.encode("utf-8")


def _restore_missing_demo_storage_files(db: Session) -> int:
    """Re-hydrates demo SVG challans and ZIP packs when Render's ephemeral local disk restarts."""
    from app.core.storage import LocalStorageProvider

    storage = get_storage()
    if not isinstance(storage, LocalStorageProvider):
        return 0

    restored = 0
    orgs = {o.id: o.name for o in db.scalars(select(Organization)).all()}
    customers = {c.id: c.name for c in db.scalars(select(Customer)).all()}
    shipments = {s.id: s for s in db.scalars(select(Shipment)).all()}

    for doc in db.scalars(select(PodDocument)).all():
        if not doc.storage_key.lower().endswith(".svg"):
            continue
        try:
            target = storage.resolve_safe_path(doc.storage_key)
        except ValueError:
            continue
        if target.is_file():
            continue
        ship = shipments.get(doc.shipment_id) if doc.shipment_id else None
        svg_bytes = _render_challan_svg(
            org_name=orgs.get(doc.organization_id, "PODFlow Logistics"),
            lr_number=(ship.lr_number if ship and ship.lr_number else "LR-DEMO"),
            invoice_number=(ship.invoice_number if ship and ship.invoice_number else "INV-DEMO"),
            customer_name=(
                customers.get(ship.customer_id, "Customer") if ship and ship.customer_id else "Customer"
            ),
            origin=(ship.origin if ship and ship.origin else "Origin Hub"),
            destination=(ship.destination if ship and ship.destination else "Destination"),
            vehicle_number=(ship.vehicle_number if ship and ship.vehicle_number else "KA-01-AG-4412"),
            receiver_name=(ship.receiver_name if ship and ship.receiver_name else "Authorized Receiver"),
            delivery_date=(
                ship.delivered_at.strftime("%Y-%m-%d")
                if ship and ship.delivered_at
                else doc.uploaded_at.strftime("%Y-%m-%d")
            ),
            remarks=(ship.delivery_remarks if ship and ship.delivery_remarks else "Received in good condition"),
        )
        storage.put_bytes(doc.storage_key, svg_bytes, "image/svg+xml")
        restored += 1

    for sub in db.scalars(select(CustomerSubmission)).all():
        if not sub.zip_storage_key:
            continue
        try:
            target = storage.resolve_safe_path(sub.zip_storage_key)
        except ValueError:
            continue
        if target.is_file():
            continue
        build_customer_zip_pack(
            db,
            organization_id=sub.organization_id,
            customer_id=sub.customer_id,
            submission_id=sub.id,
        )
        restored += 1

    if restored:
        logger.info("Restored %d missing local demo storage file(s) after restart", restored)
    return restored


def seed_demo_data(db: Session) -> dict[str, int]:
    """Seeds demo organizations, users, shipments, POD docs, upload links, and an export pack if missing."""
    existing_owner = db.scalar(select(User).where(User.email == "owner@apexfreight.in"))
    if existing_owner:
        demo_drivers = db.scalars(
            select(Driver).where(Driver.organization_id == existing_owner.organization_id)
        ).all()
        updated_phones = 0
        for drv in demo_drivers:
            if drv.phone != "+91 93700 57831":
                drv.phone = "+91 93700 57831"
                updated_phones += 1
        if updated_phones:
            db.commit()
        restored = _restore_missing_demo_storage_files(db)
        return {"seeded": 0, "restored_files": restored, "updated_phones": updated_phones}

    now = datetime.now(timezone.utc)
    storage = get_storage()

    # 1. Create the 3 organizations matching frontend DEMO_ACCOUNTS
    org_apex = Organization(name="Apex Freight Logistics")
    org_vanguard = Organization(name="Vanguard Cargo Lines")
    org_deccan = Organization(name="Deccan Express Transport")
    db.add_all([org_apex, org_vanguard, org_deccan])
    db.flush()

    br_blr = Branch(organization_id=org_apex.id, name="Bengaluru Hub")
    br_bom = Branch(organization_id=org_apex.id, name="Mumbai Hub")
    br_maa = Branch(organization_id=org_apex.id, name="Chennai Hub")
    br_pnq = Branch(organization_id=org_vanguard.id, name="Pune Hub")
    br_chn = Branch(organization_id=org_deccan.id, name="Chennai Hub")
    db.add_all([br_blr, br_bom, br_maa, br_pnq, br_chn])
    db.flush()

    pwd_hash = hash_password("password123")
    u_apex_owner = User(
        organization_id=org_apex.id,
        name="Arjun Mehta",
        email="owner@apexfreight.in",
        password_hash=pwd_hash,
        role=UserRole.OWNER,
        status="active",
    )
    u_apex_doc = User(
        organization_id=org_apex.id,
        name="Priya Nair",
        email="docs@apexfreight.in",
        password_hash=pwd_hash,
        role=UserRole.DOC_EXECUTIVE,
        status="active",
    )
    u_vanguard = User(
        organization_id=org_vanguard.id,
        name="Sneha Deshmukh",
        email="ops@vanguardcargo.in",
        password_hash=pwd_hash,
        role=UserRole.MANAGER,
        status="active",
    )
    u_deccan = User(
        organization_id=org_deccan.id,
        name="Karthik Sundaram",
        email="docs@deccanexpress.in",
        password_hash=pwd_hash,
        role=UserRole.DOC_EXECUTIVE,
        status="active",
    )
    db.add_all([u_apex_owner, u_apex_doc, u_vanguard, u_deccan])
    db.flush()

    # 2. Customers & Drivers for Apex Freight Logistics
    c_bharat = Customer(
        organization_id=org_apex.id,
        name="Bharat Auto Components",
        customer_code="CUST-BAC",
        contact_details={"email": "freight.audit@bharatauto.co.in"},
        requires_physical_pod=True,
    )
    c_kirloskar = Customer(
        organization_id=org_apex.id,
        name="Kirloskar Industrial Systems",
        customer_code="CUST-KIS",
        contact_details={"email": "ap.logistics@kirloskar.in"},
        requires_physical_pod=True,
    )
    c_reliance = Customer(
        organization_id=org_apex.id,
        name="Reliance Retail Distribution",
        customer_code="CUST-RRD",
        contact_details={"email": "pod.desk@relianceretail.in"},
        requires_physical_pod=False,
    )
    c_tata = Customer(
        organization_id=org_apex.id,
        name="Tata Steel Downstream",
        customer_code="CUST-TSD",
        contact_details={"email": "billing.pod@tatasteel.in"},
        requires_physical_pod=True,
    )
    db.add_all([c_bharat, c_kirloskar, c_reliance, c_tata])
    db.flush()

    d_ramesh = Driver(organization_id=org_apex.id, name="Ramesh Gowda", phone="+91 93700 57831")
    d_suresh = Driver(organization_id=org_apex.id, name="Suresh Patil", phone="+91 93700 57831")
    d_imran = Driver(organization_id=org_apex.id, name="Imran Khan", phone="+91 93700 57831")
    d_velu = Driver(organization_id=org_apex.id, name="Velu Murugan", phone="+91 93700 57831")
    d_manoj = Driver(organization_id=org_apex.id, name="Manoj Yadav", phone="+91 93700 57831")
    db.add_all([d_ramesh, d_suresh, d_imran, d_velu, d_manoj])
    db.flush()

    # 3. Realistic Shipments across all lifecycle states
    shipment_specs = [
        # Pending driver upload (overdue > 24h)
        ("SHP-26-08412", "LR-BLR-08412", "INV-2026-9910", c_bharat, br_blr, d_ramesh, "KA-01-AG-4412", "Bengaluru, KA", "Hosur, TN", DeliveryStatus.DELIVERED, PodStatus.PENDING, now - timedelta(hours=38), None, None),
        ("SHP-26-08415", "LR-BOM-08415", "INV-2026-9918", c_kirloskar, br_bom, d_suresh, "MH-12-PQ-7731", "Pune, MH", "Bhiwandi, MH", DeliveryStatus.DELIVERED, PodStatus.PENDING, now - timedelta(hours=52), None, None),
        # Uploaded & waiting in Office Review Queue
        ("SHP-26-08418", "LR-BLR-08418", "INV-2026-9924", c_bharat, br_blr, d_imran, "KA-51-TR-2091", "Peenya, Bengaluru", "Sriperumbudur, TN", DeliveryStatus.DELIVERED, PodStatus.UPLOADED_REVIEW_NEEDED, now - timedelta(hours=6), "S. Raghavan (Stores)", "Clean Delivery — Gate pass #4421"),
        ("SHP-26-08420", "LR-MAA-08420", "INV-2026-9931", c_reliance, br_maa, d_velu, "TN-09-CZ-8120", "Chennai, TN", "Coimbatore, TN", DeliveryStatus.DELIVERED, PodStatus.UPLOADED_REVIEW_NEEDED, now - timedelta(hours=4), "Meena Krishnan", "Clean Delivery — Unloaded at Bay 4"),
        ("SHP-26-08422", "LR-BOM-08422", "INV-2026-9938", c_tata, br_bom, d_manoj, "MH-04-DK-5519", "Taloja, MH", "Chakan, Pune", DeliveryStatus.DELIVERED, PodStatus.UPLOADED_REVIEW_NEEDED, now - timedelta(hours=2), "Prakash Joshi", "Minor Carton Dent — 1 outer box creased, contents OK"),
        # Rejected (awaiting re-upload)
        ("SHP-26-08419", "LR-BLR-08419", "INV-2026-9927", c_kirloskar, br_blr, d_ramesh, "KA-01-AG-4412", "Bengaluru, KA", "Hyderabad, TS", DeliveryStatus.DELIVERED, PodStatus.REJECTED, now - timedelta(hours=30), "Gate Security", "Blurry photo"),
        # Verified & ready for customer billing packs
        ("SHP-26-08401", "LR-BLR-08401", "INV-2026-9881", c_bharat, br_blr, d_ramesh, "KA-01-AG-4412", "Bengaluru, KA", "Pune, MH", DeliveryStatus.DELIVERED, PodStatus.VERIFIED, now - timedelta(days=3), "Anil Kulkarni", "Clean Delivery"),
        ("SHP-26-08402", "LR-BLR-08402", "INV-2026-9884", c_bharat, br_blr, d_imran, "KA-51-TR-2091", "Bengaluru, KA", "Chennai, TN", DeliveryStatus.DELIVERED, PodStatus.VERIFIED, now - timedelta(days=2), "R. Subramanian", "Clean Delivery"),
        ("SHP-26-08405", "LR-BOM-08405", "INV-2026-9890", c_kirloskar, br_bom, d_suresh, "MH-12-PQ-7731", "Mumbai, MH", "Ahmedabad, GJ", DeliveryStatus.DELIVERED, PodStatus.VERIFIED, now - timedelta(days=2), "Ketan Patel", "Clean Delivery"),
        ("SHP-26-08408", "LR-MAA-08408", "INV-2026-9897", c_reliance, br_maa, d_velu, "TN-09-CZ-8120", "Chennai, TN", "Bengaluru, KA", DeliveryStatus.DELIVERED, PodStatus.SUBMITTED, now - timedelta(days=4), "Deepak Rao", "Clean Delivery"),
        ("SHP-26-08410", "LR-BOM-08410", "INV-2026-9903", c_tata, br_bom, d_manoj, "MH-04-DK-5519", "Navi Mumbai, MH", "Nashik, MH", DeliveryStatus.DELIVERED, PodStatus.VERIFIED, now - timedelta(days=1), "Vikas Shinde", "Clean Delivery"),
        # Active in-transit / assigned
        ("SHP-26-08425", "LR-BLR-08425", "INV-2026-9945", c_reliance, br_blr, d_imran, "KA-51-TR-2091", "Bengaluru, KA", "Kochi, KL", DeliveryStatus.ASSIGNED, PodStatus.PENDING, None, None, None),
        ("SHP-26-08426", "LR-BOM-08426", "INV-2026-9949", c_tata, br_bom, d_manoj, "MH-04-DK-5519", "Pune, MH", "Nagpur, MH", DeliveryStatus.ASSIGNED, PodStatus.PENDING, None, None, None),
    ]

    shipments_by_lr: dict[str, Shipment] = {}
    for (
        code, lr, inv, cust, br, drv, veh, orig, dest, d_stat, p_stat, deliv_at, recv, rem
    ) in shipment_specs:
        s = Shipment(
            organization_id=org_apex.id,
            branch_id=br.id,
            shipment_code=code,
            lr_number=lr,
            invoice_number=inv,
            customer_id=cust.id,
            driver_id=drv.id,
            vehicle_number=veh,
            origin=orig,
            destination=dest,
            delivery_status=d_stat,
            pod_status=p_stat,
            delivered_at=deliv_at,
            receiver_name=recv,
            delivery_remarks=rem,
        )
        db.add(s)
        shipments_by_lr[lr] = s
    db.flush()

    # 4. Seed realistic visual POD challan files in storage for review queue + verified shipments
    doc_specs = [
        ("LR-BLR-08418", ReviewStatus.PENDING_REVIEW, 0.96, None),
        ("LR-MAA-08420", ReviewStatus.PENDING_REVIEW, 0.91, None),
        ("LR-BOM-08422", ReviewStatus.PENDING_REVIEW, 0.79, None),
        ("LR-BLR-08419", ReviewStatus.REJECTED, 0.54, "Blurry or unreadable challan photo"),
        ("LR-BLR-08401", ReviewStatus.APPROVED, 0.98, None),
        ("LR-BLR-08402", ReviewStatus.APPROVED, 0.97, None),
        ("LR-BOM-08405", ReviewStatus.APPROVED, 0.95, None),
        ("LR-MAA-08408", ReviewStatus.APPROVED, 0.99, None),
        ("LR-BOM-08410", ReviewStatus.APPROVED, 0.94, None),
    ]

    customers_by_id = {c.id: c.name for c in [c_bharat, c_kirloskar, c_reliance, c_tata]}
    for lr, r_status, score, rej_reason in doc_specs:
        s = shipments_by_lr[lr]
        deliv_str = (s.delivered_at or now).strftime("%Y-%m-%d")
        svg_bytes = _render_challan_svg(
            org_name=org_apex.name,
            lr_number=s.lr_number or s.shipment_code,
            invoice_number=s.invoice_number or "INV-NA",
            customer_name=customers_by_id.get(s.customer_id or "", "Customer"),
            origin=s.origin or "Origin",
            destination=s.destination or "Destination",
            vehicle_number=s.vehicle_number or "KA-01",
            receiver_name=s.receiver_name or "Warehouse Receiver",
            delivery_date=deliv_str,
            remarks=s.delivery_remarks or "Clean Delivery — Received in good condition",
        )
        sha = hashlib.sha256(svg_bytes).hexdigest()
        filename = f"{lr.lower().replace('-', '_')}_challan.svg"
        storage_key = f"org/{org_apex.id}/shipments/{s.id}/v1_{sha[:12]}.svg"
        storage.put_bytes(storage_key, svg_bytes, "image/svg+xml")

        doc = PodDocument(
            organization_id=org_apex.id,
            shipment_id=s.id,
            storage_key=storage_key,
            original_filename=filename,
            mime_type="image/svg+xml",
            size_bytes=len(svg_bytes),
            sha256_hash=sha,
            uploaded_by=f"driver:{s.driver_id}",
            review_status=r_status,
            rejection_reason=rej_reason,
            reviewed_by=u_apex_owner.id if r_status in (ReviewStatus.APPROVED, ReviewStatus.REJECTED) else None,
            reviewed_at=(now - timedelta(hours=3)) if r_status in (ReviewStatus.APPROVED, ReviewStatus.REJECTED) else None,
            version=1,
        )
        db.add(doc)
        db.flush()

        ext = PodExtraction(
            organization_id=org_apex.id,
            pod_document_id=doc.id,
            extracted_lr=s.lr_number,
            extracted_invoice=s.invoice_number,
            extracted_date=deliv_str,
            extracted_receiver=s.receiver_name or "Warehouse Receiver",
            suggested_shipment_id=s.id,
            match_score=score,
            matched_signals={"exact_lr_match": 0.60, "exact_invoice_match": 0.30},
            model_version="deterministic-v1",
        )
        db.add(ext)

    # 5. Seed a live driver upload link for LR-BLR-08412 (deterministic token for instant demo!)
    demo_link = UploadLink(
        organization_id=org_apex.id,
        shipment_id=shipments_by_lr["LR-BLR-08412"].id,
        token_hash=hash_token("pod_demo_lr08412"),
        expires_at=now + timedelta(days=7),
        created_by=u_apex_owner.id,
    )
    db.add(demo_link)

    # 6. Seed a real Customer ZIP Export Pack for Bharat Auto Components
    sub = CustomerSubmission(
        organization_id=org_apex.id,
        customer_id=c_bharat.id,
        period_start=now - timedelta(days=15),
        period_end=now,
        recipient="freight.audit@bharatauto.co.in",
        share_token_hash=hash_token("share_demo_bharat_dec"),
        share_expires_at=now + timedelta(days=7),
        created_by=u_apex_owner.id,
    )
    db.add(sub)
    db.flush()

    manifest_key, zip_key, _ = build_customer_zip_pack(
        db,
        organization_id=org_apex.id,
        customer_id=c_bharat.id,
        submission_id=sub.id,
    )
    sub.manifest_key = manifest_key
    sub.zip_storage_key = zip_key

    db.commit()
    logger.info("Seeded PODFlow demo data (3 organizations, 13 shipments, 9 POD docs, 1 export pack).")
    return {"seeded": 1, "shipments": len(shipment_specs), "pod_documents": len(doc_specs)}


def main() -> None:
    init_db()
    with SessionLocal() as db:
        result = seed_demo_data(db)
        print(f"PODFlow demo seed complete: {result}")


if __name__ == "__main__":
    main()
