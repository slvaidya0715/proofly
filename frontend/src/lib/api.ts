import {
  MOCK_CUSTOMER_PACKS,
  MOCK_CUSTOMER_RECONCILIATION,
  MOCK_RECONCILIATION_SUMMARY,
  MOCK_REVIEW_QUEUE,
  MOCK_SHIPMENTS,
} from "./mockData";
import type {
  CustomerExportPack,
  CustomerReconciliationRow,
  PodReviewItem,
  ReconciliationSummary,
  Shipment,
} from "@/types/podflow";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000/api/v1";

export function resolveApiAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("#")) {
    return url;
  }
  const backendOrigin = API_BASE.replace(/\/api\/v1\/?$/, "");
  return `${backendOrigin}${url.startsWith("/") ? "" : "/"}${url}`;
}

export interface DataResult<T> {
  data: T;
  source: "live" | "demo";
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(`API ${status}: ${detail}`);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function extractApiErrorMessage(raw: unknown, fallback = "Request failed."): string {
  if (!raw) return fallback;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && raw !== null && "detail" in raw) {
    const detail = (raw as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: string; loc?: unknown[] } | string;
      if (typeof first === "string") return first;
      if (first && typeof first === "object" && typeof first.msg === "string") {
        const field = Array.isArray(first.loc) ? String(first.loc[first.loc.length - 1] ?? "") : "";
        return field ? `${field}: ${first.msg}` : first.msg;
      }
    }
  }
  return fallback;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  const token =
    typeof window !== "undefined"
      ? (() => {
          try {
            const raw = window.localStorage.getItem("podflow_session_v1");
            return raw ? (JSON.parse(raw) as { access_token?: string }).access_token : null;
          } catch {
            return null;
          }
        })()
      : null;

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(token && !token.startsWith("demo_jwt_") ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const text = await res.text();
      let detail = text || `HTTP ${res.status}`;
      try {
        detail = extractApiErrorMessage(JSON.parse(text), detail);
      } catch {
        // Keep raw text
      }
      throw new ApiError(res.status, detail);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchReconciliationSummary(): Promise<DataResult<ReconciliationSummary>> {
  try {
    const data = await apiFetch<ReconciliationSummary>("/reconciliation");
    return { data, source: "live" };
  } catch {
    return { data: MOCK_RECONCILIATION_SUMMARY, source: "demo" };
  }
}

export async function fetchCustomerReconciliation(): Promise<
  DataResult<CustomerReconciliationRow[]>
> {
  try {
    const data = await apiFetch<CustomerReconciliationRow[]>("/reconciliation/customers");
    return { data, source: "live" };
  } catch {
    return { data: MOCK_CUSTOMER_RECONCILIATION, source: "demo" };
  }
}

export async function fetchShipments(): Promise<DataResult<Shipment[]>> {
  try {
    const data = await apiFetch<Shipment[]>("/shipments");
    return { data, source: "live" };
  } catch {
    return { data: MOCK_SHIPMENTS, source: "demo" };
  }
}

export async function fetchReviewQueue(): Promise<DataResult<PodReviewItem[]>> {
  try {
    const data = await apiFetch<PodReviewItem[]>("/pod-documents");
    const mapped = data.map((item) => ({
      ...item,
      signed_preview_url: resolveApiAssetUrl(item.signed_preview_url),
      uploaded_at: new Date(item.uploaded_at).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    }));
    return { data: mapped, source: "live" };
  } catch {
    return { data: MOCK_REVIEW_QUEUE, source: "demo" };
  }
}

export async function fetchExportPacks(): Promise<DataResult<CustomerExportPack[]>> {
  try {
    const data = await apiFetch<CustomerExportPack[]>("/exports");
    const mapped = data.map((pack) => ({
      ...pack,
      download_url: resolveApiAssetUrl(pack.download_url) ?? "#",
    }));
    return { data: mapped, source: "live" };
  } catch {
    return { data: MOCK_CUSTOMER_PACKS, source: "demo" };
  }
}

export async function createUploadLink(
  shipmentId: string,
  expiresInHours = 48
): Promise<{ upload_url: string; expires_at: string; source: "live" | "demo" }> {
  try {
    const res = await apiFetch<{ upload_url: string; expires_at: string }>("/upload-links", {
      method: "POST",
      body: JSON.stringify({ shipment_id: shipmentId, expires_in_hours: expiresInHours }),
    });
    return { ...res, source: "live" };
  } catch {
    const token = `pod_${shipmentId.slice(-6)}_${Math.random().toString(36).slice(2, 8)}`;
    const expires = new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString();
    return { upload_url: `/upload/${token}`, expires_at: expires, source: "demo" };
  }
}

export async function sendPodReminder(
  shipmentId: string,
  recipient: string,
  channel: "whatsapp" | "sms" | "email" = "whatsapp"
): Promise<{ status: string; source: "live" | "demo" }> {
  try {
    const res = await apiFetch<{ status: string }>(`/shipments/${shipmentId}/reminders`, {
      method: "POST",
      body: JSON.stringify({ recipient, channel }),
    });
    return { status: res.status, source: "live" };
  } catch {
    return { status: "queued", source: "demo" };
  }
}

export async function submitPodReview(
  docId: string,
  action: "approve" | "reject" | "reassign",
  options?: { rejection_reason?: string; shipment_id?: string }
): Promise<{ ok: boolean; error?: string; source: "live" | "demo" }> {
  try {
    await apiFetch(`/pod-documents/${docId}/review`, {
      method: "POST",
      body: JSON.stringify({ action, ...options }),
    });
    return { ok: true, source: "live" };
  } catch (err) {
    if (err instanceof ApiError) {
      return { ok: false, error: err.detail, source: "live" };
    }
    return { ok: true, source: "demo" };
  }
}

export async function reprocessPodOcr(docId: string): Promise<{
  ok: boolean;
  model_version?: string;
  match_score?: number;
  source: "live" | "demo";
}> {
  try {
    const res = await apiFetch<{ model_version: string; match_score: number }>(
      `/pod-documents/${docId}/reprocess-ocr`,
      { method: "POST" }
    );
    return { ok: true, model_version: res.model_version, match_score: res.match_score, source: "live" };
  } catch {
    return { ok: false, source: "demo" };
  }
}

export async function generateCustomerPack(payload: {
  customer_id: string;
  customer_name: string;
  period_start: string;
  period_end: string;
  recipient: string;
  create_share_link: boolean;
}): Promise<{ pack: CustomerExportPack; source: "live" | "demo" }> {
  try {
    const res = await apiFetch<{
      submission_id: string;
      status: "ready";
      pod_count?: number;
      download_url: string;
      share_url: string | null;
    }>("/exports/customer-pod-pack", {
      method: "POST",
      body: JSON.stringify({
        customer_id: payload.customer_id,
        period_start: `${payload.period_start}T00:00:00Z`,
        period_end: `${payload.period_end}T23:59:59Z`,
        recipient: payload.recipient,
        create_share_link: payload.create_share_link,
      }),
    });
    return {
      source: "live",
      pack: {
        submission_id: res.submission_id,
        customer_id: payload.customer_id,
        customer_name: payload.customer_name,
        period_label: `${payload.period_start} to ${payload.period_end}`,
        pod_count: res.pod_count ?? 0,
        status: res.status,
        created_at: new Date().toISOString(),
        recipient: payload.recipient,
        download_url: resolveApiAssetUrl(res.download_url) ?? "#",
        share_url: res.share_url,
        expires_at: payload.create_share_link
          ? new Date(Date.now() + 7 * 86400 * 1000).toISOString()
          : null,
      },
    };
  } catch {
    const id = `PACK-${Math.floor(1000 + Math.random() * 9000)}`;
    const customerRow = MOCK_CUSTOMER_RECONCILIATION.find(
      (c) => c.customer_id === payload.customer_id
    );
    return {
      source: "demo",
      pack: {
        submission_id: id,
        customer_id: payload.customer_id,
        customer_name: payload.customer_name,
        period_label: `${payload.period_start} to ${payload.period_end}`,
        pod_count: customerRow?.pod_verified ?? 12,
        status: "ready",
        created_at: new Date().toISOString(),
        recipient: payload.recipient,
        download_url: `#download-${id}`,
        share_url: payload.create_share_link ? `/share/${id.toLowerCase()}` : null,
        expires_at: payload.create_share_link
          ? new Date(Date.now() + 7 * 86400 * 1000).toISOString()
          : null,
      },
    };
  }
}

export interface AuditLogEntry {
  id: string;
  actor_id: string;
  actor_label?: string;
  action: string;
  entity_type: string;
  entity_id: string;
  timestamp: string;
  details: Record<string, unknown> | null;
}

const MOCK_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: "aud-1",
    actor_id: "ocr:rapidocr-onnx-v1",
    actor_label: "OCR Engine (rapidocr-onnx-v1)",
    action: "pod.ocr_completed",
    entity_type: "pod_document",
    entity_id: "doc-demo-1",
    timestamp: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
    details: { match_score: 0.96, extracted_lr: "LR-BLR-08418", stamp_detected: true },
  },
  {
    id: "aud-2",
    actor_id: "driver:ramesh",
    actor_label: "Driver (Upload Portal)",
    action: "pod.uploaded",
    entity_type: "pod_document",
    entity_id: "doc-demo-1",
    timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
    details: { duplicate_detected: false, version: 1 },
  },
  {
    id: "aud-3",
    actor_id: "user:arjun",
    actor_label: "Arjun Mehta",
    action: "export.customer_pod_pack",
    entity_type: "customer_submission",
    entity_id: "sub-demo-1",
    timestamp: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
    details: { pod_count: 2 },
  },
];

export async function fetchAuditLogs(limit = 100): Promise<DataResult<AuditLogEntry[]>> {
  try {
    const data = await apiFetch<AuditLogEntry[]>(`/audit-logs?limit=${limit}`);
    return { data, source: "live" };
  } catch {
    return { data: MOCK_AUDIT_LOGS, source: "demo" };
  }
}

export function getInitialReviewQueue(): PodReviewItem[] {
  return MOCK_REVIEW_QUEUE;
}

export function getInitialExportPacks(): CustomerExportPack[] {
  return MOCK_CUSTOMER_PACKS;
}
