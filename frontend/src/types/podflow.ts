export type DeliveryStatus = "created" | "assigned" | "delivered" | "exception";

export type PodStatus =
  | "not_required"
  | "pending"
  | "uploaded_review_needed"
  | "verified"
  | "rejected"
  | "submitted";

export type PhysicalPodStatus = "not_required" | "pending_courier" | "in_transit" | "received_at_ho";

export interface Shipment {
  id: string;
  shipment_code: string;
  lr_number: string | null;
  invoice_number: string | null;
  customer_id: string | null;
  customer_name?: string;
  branch_name?: string;
  driver_id: string | null;
  driver_name?: string;
  driver_phone?: string;
  vehicle_number: string | null;
  origin: string | null;
  destination: string | null;
  delivery_status: DeliveryStatus;
  pod_status: PodStatus;
  physical_pod_status?: PhysicalPodStatus;
  delivered_at: string | null;
  overdue_hours?: number;
  freight_value_inr?: number;
  last_reminder_at?: string | null;
}

export interface ReconciliationSummary {
  total_shipments: number;
  delivered: number;
  pod_received: number;
  pod_verified: number;
  pod_pending: number;
  pod_missing_overdue: number;
  needs_review: number;
  rejected: number;
  submission_completeness_pct: number;
}

export interface OcrExtractedFields {
  lr_number: string;
  invoice_number: string;
  receiver_name: string;
  delivery_date: string;
  stamp_detected: boolean;
  signature_detected: boolean;
  shortage_or_damage: string | null;
}

export interface PodReviewItem {
  id: string;
  shipment_id: string;
  shipment_code: string;
  lr_number: string;
  invoice_number: string;
  customer_name: string;
  origin: string;
  destination: string;
  driver_name: string;
  vehicle_number: string;
  uploaded_at: string;
  source_channel: "driver_link" | "whatsapp_ingest" | "office_upload";
  file_name: string;
  file_size_kb: number;
  signed_preview_url?: string | null;
  sha256_duplicate: boolean;
  ocr_confidence: number; // 0 to 100
  match_status: "exact" | "fuzzy" | "mismatch";
  review_status: "pending_review" | "approved" | "rejected";
  rejection_reason?: string | null;
  remarks?: string | null;
  extracted: OcrExtractedFields;
}

export interface CustomerReconciliationRow {
  customer_id: string;
  customer_name: string;
  branch: string;
  total_delivered: number;
  pod_verified: number;
  pod_pending: number;
  pod_overdue: number;
  completeness_pct: number;
  billing_hold_inr: number;
  last_pack_sent: string | null;
}

export interface CustomerExportPack {
  submission_id: string;
  customer_id: string;
  customer_name: string;
  period_label: string;
  pod_count: number;
  status: "ready" | "processing";
  created_at: string;
  recipient: string;
  download_url: string;
  share_url: string | null;
  expires_at: string | null;
}

export interface DailyCollectionPoint {
  day: string;
  delivered: number;
  verified: number;
  overdue: number;
}
