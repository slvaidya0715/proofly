"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconRotate,
  IconShieldCheck,
  IconSparkles,
  IconXCircle,
  IconZoomIn,
  IconZoomOut,
} from "@/components/Icons";
import { StatusBadge } from "@/components/StatusBadge";
import { ToastStack, type ToastMessage } from "@/components/Toast";
import { fetchReviewQueue, getInitialReviewQueue, reprocessPodOcr, submitPodReview } from "@/lib/api";
import type { PodReviewItem } from "@/types/podflow";

const REJECTION_REASONS = [
  "Blurry or unreadable challan photo",
  "Missing receiver stamp / company seal",
  "Wrong LR or Invoice document uploaded",
  "Page cropped or receiver signature missing",
  "Duplicate file already linked to another LR",
];

export default function ReviewQueuePage() {
  const [queue, setQueue] = useState<PodReviewItem[]>(() => getInitialReviewQueue());
  const [selectedId, setSelectedId] = useState<string>(() => getInitialReviewQueue()[0]?.id ?? "");
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [highContrast, setHighContrast] = useState(false);
  const [showOcrOverlay, setShowOcrOverlay] = useState(true);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState(REJECTION_REASONS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [reprocessingOcr, setReprocessingOcr] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    fetchReviewQueue().then((res) => {
      if (!active) return;
      setDataSource(res.source);
      if (res.source === "live") {
        setQueue(res.data);
        const firstPending = res.data.find((i) => i.review_status === "pending_review") ?? res.data[0];
        if (firstPending) setSelectedId(firstPending.id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const pendingItems = queue.filter((item) => item.review_status === "pending_review");
  const current =
    queue.find((item) => item.id === selectedId) ?? pendingItems[0] ?? queue[0] ?? null;

  function pushToast(title: string, description?: string, tone: ToastMessage["tone"] = "success") {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }

  async function handleReview(action: "approve" | "reject") {
    if (!current || submitting) return;
    setSubmitting(true);
    try {
      const result = await submitPodReview(current.id, action, {
        shipment_id: current.shipment_id,
        rejection_reason: action === "reject" ? rejectionReason : undefined,
      });
      if (!result.ok) {
        pushToast("Review action failed", result.error ?? "You may not have permission for this action.", "warning");
        return;
      }

      const updated = queue.map((item) =>
        item.id === current.id
          ? {
              ...item,
              review_status: action === "approve" ? ("approved" as const) : ("rejected" as const),
              rejection_reason: action === "reject" ? rejectionReason : null,
            }
          : item
      );
      setQueue(updated);
      setRejectMode(false);
      setZoom(100);
      setRotation(0);

      pushToast(
        action === "approve"
          ? `POD Approved for ${current.lr_number}`
          : `POD Rejected for ${current.lr_number}`,
        action === "approve"
          ? "Shipment marked Verified and ready for customer billing pack."
          : `Reason logged: ${rejectionReason}`,
        action === "approve" ? "success" : "warning"
      );

      const nextPending = updated.find(
        (i) => i.review_status === "pending_review" && i.id !== current.id
      );
      if (nextPending) {
        setSelectedId(nextPending.id);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReprocessOcr() {
    if (!current || reprocessingOcr) return;
    setReprocessingOcr(true);
    try {
      const res = await reprocessPodOcr(current.id);
      if (res.ok) {
        const refreshed = await fetchReviewQueue();
        if (refreshed.source === "live") {
          setQueue(refreshed.data);
        }
        pushToast(
          "AI OCR Re-Run Complete",
          `Model: ${res.model_version ?? "ocr"} • Match Score: ${Math.round((res.match_score ?? 0) * 100)}%`,
          "info"
        );
      } else {
        pushToast("Live backend required", "Start the backend to re-run live Vision OCR.", "warning");
      }
    } finally {
      setReprocessingOcr(false);
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key.toLowerCase() === "a" && current?.review_status === "pending_review" && !rejectMode) {
        handleReview("approve");
      } else if (e.key.toLowerCase() === "r" && current?.review_status === "pending_review") {
        setRejectMode((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, rejectMode, submitting]);

  const lrMatches =
    current &&
    current.lr_number.trim().toUpperCase() === current.extracted.lr_number.trim().toUpperCase();
  const invMatches =
    current &&
    current.invoice_number.trim().toUpperCase() ===
      current.extracted.invoice_number.trim().toUpperCase();

  return (
    <AppShell
      title="Office Review Queue"
      subtitle="Verify OCR-matched POD uploads side-by-side with deterministic duplicate checks and audit logging."
      dataSource={dataSource}
      headerActions={
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700">
            <strong className="text-slate-900 tabular-nums">{pendingItems.length}</strong> awaiting review
          </span>
          <span className="hidden rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 sm:inline-block">
            Shortcuts: <kbd className="rounded bg-slate-100 px-1 font-mono font-semibold">A</kbd> Approve{" "}
            <kbd className="ml-1 rounded bg-slate-100 px-1 font-mono font-semibold">R</kbd> Reject
          </span>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Pane 1: Pending Queue Rail */}
        <aside className="flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-3">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Incoming Queue ({queue.length})
            </h2>
            <span className="text-[11px] font-medium text-indigo-600">Auto-sorted</span>
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto xl:max-h-[680px]">
            {queue.map((item) => {
              const isSelected = current?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setRejectMode(false);
                    setZoom(100);
                    setRotation(0);
                  }}
                  className={`w-full px-4 py-3.5 text-left transition ${
                    isSelected
                      ? "bg-indigo-50/70 ring-1 ring-inset ring-indigo-500/30"
                      : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {item.lr_number}
                    </span>
                    {item.review_status === "pending_review" ? (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                          item.ocr_confidence >= 90
                            ? "bg-emerald-50 text-emerald-700"
                            : item.ocr_confidence >= 75
                              ? "bg-amber-50 text-amber-700"
                              : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {item.ocr_confidence}% OCR
                      </span>
                    ) : (
                      <StatusBadge
                        value={item.review_status === "approved" ? "verified" : "rejected"}
                        size="xs"
                      />
                    )}
                  </div>

                  <p className="mt-1 truncate text-xs font-medium text-slate-700">
                    {item.customer_name}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                      {item.source_channel === "whatsapp_ingest" ? "WhatsApp" : "Driver Link"}
                    </span>
                    <span>• {item.uploaded_at}</span>
                    {item.sha256_duplicate && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700">
                        SHA-256 Dup
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Pane 2: Interactive Document Preview Canvas */}
        <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-900 shadow-card xl:col-span-5">
          {/* Viewer Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-4 py-2.5 text-xs text-slate-300">
            <div className="min-w-0 truncate font-mono text-[11px] text-slate-400">
              {current?.file_name ?? "No document selected"}{" "}
              {current && <span className="text-slate-500">({current.file_size_kb} KB)</span>}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(70, z - 15))}
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                title="Zoom Out"
              >
                <IconZoomOut className="h-4 w-4" />
              </button>
              <span className="w-10 text-center font-mono text-[11px] tabular-nums">{zoom}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(160, z + 15))}
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                title="Zoom In"
              >
                <IconZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                title="Rotate 90°"
              >
                <IconRotate className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setHighContrast((c) => !c)}
                className={`ml-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  highContrast
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                Enhance
              </button>
              <button
                type="button"
                onClick={() => setShowOcrOverlay((o) => !o)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  showOcrOverlay
                    ? "bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                OCR Boxes
              </button>
              <button
                type="button"
                disabled={!current || reprocessingOcr}
                onClick={handleReprocessOcr}
                className="ml-1 inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                title="Run Gemini Vision OCR & deterministic matching"
              >
                <IconSparkles className="h-3 w-3" />
                {reprocessingOcr ? "Running..." : "Re-run OCR"}
              </button>
            </div>
          </div>

          {/* Document Surface */}
          <div className="relative flex min-h-[520px] flex-1 items-center justify-center overflow-auto bg-[radial-gradient(#1e293b_1px,transparent_1px)] p-6 [background-size:16px_16px]">
            {current ? current.signed_preview_url ? (
              <div
                style={{
                  transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                  filter: highContrast ? "contrast(1.25) brightness(1.05)" : undefined,
                }}
                className="relative w-full max-w-md overflow-hidden rounded-lg border border-slate-700 bg-white shadow-2xl transition-transform duration-200"
              >
                {current.file_name.toLowerCase().endsWith(".pdf") ? (
                  <div className="relative">
                    <iframe
                      src={current.signed_preview_url}
                      title={current.file_name}
                      className="h-[540px] w-full bg-white"
                    />
                    <a
                      href={current.signed_preview_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute right-3 top-3 rounded-md bg-slate-900/85 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      Open PDF ↗
                    </a>
                  </div>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={current.signed_preview_url}
                    alt={`POD for ${current.lr_number}`}
                    className="max-h-[560px] w-full object-contain"
                  />
                )}
                {showOcrOverlay && (
                  <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between rounded-lg bg-slate-950/80 px-3 py-1.5 text-[11px] font-medium text-emerald-300 backdrop-blur-sm">
                    <span>OCR Match: {current.extracted.lr_number}</span>
                    <span>{dataSource === "live" ? "Live Signed Preview" : "Preview"}</span>
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                  filter: highContrast ? "contrast(1.25) brightness(1.05)" : undefined,
                }}
                className="w-full max-w-md rounded-lg border border-slate-300 bg-[#FFFDF8] p-6 text-slate-900 shadow-2xl transition-transform duration-200"
              >
                {/* Simulated Scanned Lorry Receipt / Delivery Challan */}
                <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      CONSIGNEE COPY • PROOF OF DELIVERY
                    </p>
                    <h3 className="mt-0.5 text-base font-extrabold tracking-tight text-slate-900">
                      APEX FREIGHT LOGISTICS PVT LTD
                    </h3>
                    <p className="text-[10px] text-slate-500">
                      Peenya Industrial Area, Bengaluru • GSTIN: 29AABCA8412K1Z5
                    </p>
                  </div>
                  <div
                    className={`rounded border px-2 py-1 text-right font-mono text-xs font-bold ${
                      showOcrOverlay
                        ? lrMatches
                          ? "border-emerald-500 bg-emerald-50/80 text-emerald-900 ring-2 ring-emerald-400/40"
                          : "border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-400/40"
                        : "border-slate-300"
                    }`}
                  >
                    <div className="font-sans text-[9px] uppercase text-slate-500">LR Number</div>
                    {current.extracted.lr_number}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded border border-slate-200 bg-white/70 p-2">
                    <span className="text-[10px] uppercase text-slate-400">Consignee</span>
                    <p className="font-semibold text-slate-900">{current.customer_name}</p>
                    <p className="text-[11px] text-slate-600">{current.destination}</p>
                  </div>
                  <div
                    className={`rounded border p-2 ${
                      showOcrOverlay
                        ? invMatches
                          ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-400/50"
                          : "border-amber-500 bg-amber-50/80 ring-1 ring-amber-400/50"
                        : "border-slate-200 bg-white/70"
                    }`}
                  >
                    <span className="text-[10px] uppercase text-slate-400">Invoice Ref</span>
                    <p className="font-mono font-bold text-slate-900">
                      {current.extracted.invoice_number}
                    </p>
                    <p className="text-[11px] text-slate-600">Date: {current.extracted.delivery_date}</p>
                  </div>
                </div>

                <div className="mt-3 rounded border border-slate-200 bg-white/70 p-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Vehicle No:</span>
                    <span className="font-mono font-semibold">{current.vehicle_number}</span>
                  </div>
                  <div className="mt-1 flex justify-between">
                    <span className="text-slate-500">Route:</span>
                    <span className="font-medium">
                      {current.origin} → {current.destination}
                    </span>
                  </div>
                  {current.extracted.shortage_or_damage && (
                    <div className="mt-2 rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                      Handwritten Note: &ldquo;{current.extracted.shortage_or_damage}&rdquo;
                    </div>
                  )}
                </div>

                {/* Receiver Stamp & Signature Area */}
                <div className="mt-5 flex items-end justify-between border-t border-dashed border-slate-300 pt-4">
                  <div>
                    <p className="text-[10px] uppercase text-slate-400">Received By</p>
                    <p className="mt-0.5 font-serif text-sm italic text-slate-800">
                      {current.extracted.receiver_name}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Signed on {current.extracted.delivery_date}
                    </p>
                  </div>

                  {current.extracted.stamp_detected ? (
                    <div
                      className={`flex h-16 w-28 -rotate-6 flex-col items-center justify-center rounded-md border-2 border-indigo-700/70 px-2 text-center text-indigo-800/80 ${
                        showOcrOverlay ? "ring-2 ring-emerald-400/60" : ""
                      }`}
                    >
                      <span className="text-[9px] font-extrabold uppercase tracking-wider">
                        RECEIVED OK
                      </span>
                      <span className="mt-0.5 truncate text-[8px] font-semibold">
                        {current.customer_name.slice(0, 16)}
                      </span>
                      <span className="font-mono text-[8px]">{current.extracted.delivery_date}</span>
                    </div>
                  ) : (
                    <div className="flex h-14 w-28 items-center justify-center rounded-md border border-dashed border-rose-400 bg-rose-50/70 text-[10px] font-semibold text-rose-600">
                      No Stamp Found
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-400">Select a POD from the queue to inspect.</p>
            )}
          </div>
        </section>

        {/* Pane 3: OCR Extraction & Review Controls */}
        <section className="flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-4">
          {current ? (
            <>
              <div className="border-b border-slate-100 px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconSparkles className="h-4 w-4 text-indigo-600" />
                    <h2 className="text-sm font-bold text-slate-900">OCR Verification</h2>
                  </div>
                  <StatusBadge value={current.match_status} size="xs" />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Deterministic field match against shipment{" "}
                  <span className="font-mono font-semibold text-slate-700">
                    {current.shipment_code}
                  </span>
                </p>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {/* Duplicate SHA-256 Warning */}
                {current.sha256_duplicate && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <p className="font-semibold">Potential Duplicate File Detected</p>
                      <p className="mt-0.5 text-rose-700">
                        SHA-256 hash matches an earlier upload. Verify LR number before approving.
                      </p>
                    </div>
                  </div>
                )}

                {/* Confidence Bar */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-600">OCR Match Confidence</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {current.ocr_confidence}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${
                        current.ocr_confidence >= 90
                          ? "bg-emerald-500"
                          : current.ocr_confidence >= 75
                            ? "bg-amber-500"
                            : "bg-rose-500"
                      }`}
                      style={{ width: `${current.ocr_confidence}%` }}
                    />
                  </div>
                </div>

                {/* Field Comparison Table */}
                <div className="space-y-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-500">LR Number</span>
                      {lrMatches ? (
                        <span className="font-semibold text-emerald-600">Exact Match</span>
                      ) : (
                        <span className="font-semibold text-rose-600">Mismatch</span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono">
                      <span className="text-slate-500">Expected: {current.lr_number}</span>
                      <span className="font-bold text-slate-900">{current.extracted.lr_number}</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-500">Invoice Number</span>
                      {invMatches ? (
                        <span className="font-semibold text-emerald-600">Exact Match</span>
                      ) : (
                        <span className="font-semibold text-amber-600">Check Digit</span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono">
                      <span className="text-slate-500">Expected: {current.invoice_number}</span>
                      <span className="font-bold text-slate-900">
                        {current.extracted.invoice_number}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-slate-200 p-3">
                      <span className="text-slate-500">Receiver Stamp</span>
                      <p
                        className={`mt-1 font-semibold ${
                          current.extracted.stamp_detected ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {current.extracted.stamp_detected ? "Detected" : "Not Found"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <span className="text-slate-500">Signature</span>
                      <p
                        className={`mt-1 font-semibold ${
                          current.extracted.signature_detected
                            ? "text-emerald-700"
                            : "text-rose-600"
                        }`}
                      >
                        {current.extracted.signature_detected ? "Detected" : "Missing"}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3">
                    <span className="text-slate-500">Receiver & Remarks</span>
                    <p className="mt-1 font-semibold text-slate-900">
                      {current.extracted.receiver_name}
                    </p>
                    {current.remarks && <p className="mt-1 text-slate-600">{current.remarks}</p>}
                  </div>
                </div>

                {/* Rejection Form */}
                {rejectMode && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <label className="block text-xs font-semibold text-rose-900">
                      Select Rejection Reason
                    </label>
                    <select
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      className="mt-2 w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-rose-500 focus:outline-none"
                    >
                      {REJECTION_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <div className="mt-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRejectMode(false)}
                        className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleReview("reject")}
                        className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirm Reject & Notify Driver
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="border-t border-slate-100 bg-slate-50/60 p-4">
                {current.review_status === "pending_review" ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setRejectMode((prev) => !prev)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                    >
                      <IconXCircle className="h-4 w-4" />
                      Reject (R)
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleReview("approve")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <IconCheckCircle className="h-4 w-4" />
                      Approve POD (A)
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 text-xs ring-1 ring-slate-200">
                    <span className="flex items-center gap-2 font-medium text-slate-700">
                      <IconShieldCheck className="h-4 w-4 text-emerald-600" />
                      Review logged in audit trail
                    </span>
                    <StatusBadge
                      value={current.review_status === "approved" ? "verified" : "rejected"}
                      size="xs"
                    />
                  </div>
                )}
              </div>
            </>
          ) : null}
        </section>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </AppShell>
  );
}
