"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import {
  IconCamera,
  IconCheckCircle,
  IconClock,
  IconShieldCheck,
  IconTruck,
  IconX,
} from "@/components/Icons";
import { API_BASE, extractApiErrorMessage } from "@/lib/api";

const CONDITION_CHIPS = [
  "Clean Delivery",
  "Minor Carton Dent",
  "Shortage Noted",
  "Gate Delay",
] as const;

interface PublicTripContext {
  shipment_code: string;
  lr_number: string | null;
  destination: string | null;
  origin: string | null;
  customer_name: string | null;
  vehicle_number: string | null;
  organization_name: string | null;
  expires_at: string;
}

export default function DriverUploadPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "demo-token";

  const [tripCtx, setTripCtx] = useState<PublicTripContext | null>(null);
  const [linkInvalidMsg, setLinkInvalidMsg] = useState<string | null>(null);
  const [receiverName, setReceiverName] = useState("");
  const [condition, setCondition] = useState<(typeof CONDITION_CHIPS)[number]>("Clean Delivery");
  const [remarks, setRemarks] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    fetch(`${API_BASE}/public/pod-upload/${token}`, { signal: controller.signal })
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as PublicTripContext;
          setTripCtx(data);
          setLinkInvalidMsg(null);
        } else if (res.status === 404 || res.status === 410 || res.status === 429) {
          const body = await res.json().catch(() => null);
          setLinkInvalidMsg(
            extractApiErrorMessage(body, "This upload link is invalid or has expired.")
          );
        }
      })
      .catch(() => {
        // Offline demo fallback
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token]);

  const displayLr = useMemo(() => {
    if (tripCtx?.lr_number) return tripCtx.lr_number;
    if (tripCtx?.shipment_code) return tripCtx.shipment_code;
    const match = token.match(/lr\d+/i);
    return match ? `LR-BLR-${match[0].slice(2).padStart(5, "0")}` : "LR-BLR-08412";
  }, [token, tripCtx]);

  function handleFileSelect(selected: File | null) {
    setFile(selected);
    setErrorMsg(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (selected && selected.type.startsWith("image/")) {
      setPreviewUrl(URL.createObjectURL(selected));
    } else {
      setPreviewUrl(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (linkInvalidMsg) {
      setErrorMsg(linkInvalidMsg);
      return;
    }
    if (!file) {
      setErrorMsg("Please capture or attach a photo/PDF of the signed challan.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("receiver_name", receiverName);
    const fullRemarks = [condition, remarks.trim()].filter(Boolean).join(" — ");
    if (fullRemarks) formData.append("remarks", fullRemarks);

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      const res = await fetch(`${API_BASE}/public/pod-upload/${token}`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const created = (await res.json().catch(() => null)) as { id?: string } | null;
        setSubmittedRef(created?.id ? `POD-${created.id.slice(0, 8).toUpperCase()}` : `POD-${Date.now().toString().slice(-6)}`);
      } else {
        const errBody = await res.json().catch(() => null);
        setErrorMsg(
          extractApiErrorMessage(
            errBody,
            "Upload failed. Please check the file format (JPG, PNG, WEBP, or PDF) and try again."
          )
        );
      }
    } catch {
      // Demo-mode graceful confirmation only when backend is unreachable and using demo token
      if (!tripCtx && token.startsWith("pod_demo_")) {
        setSubmittedRef(`POD-${Date.now().toString().slice(-6)}`);
      } else {
        setErrorMsg("Network error while uploading POD. Please retry.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md">
        {/* Top Brand Bar */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
              <IconTruck className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">PODFlow Driver Upload</div>
              <div className="text-[11px] text-slate-500">
                {linkInvalidMsg ? "Invalid Upload Link" : tripCtx?.organization_name ?? "Apex Freight Logistics"}
              </div>
            </div>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Ops Console
          </Link>
        </div>

        {/* Main Card */}
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-elevated">
          {/* Verified Trip Banner */}
          <div className="bg-slate-900 px-5 py-4 text-white">
            <div className="flex items-center justify-between">
              {linkInvalidMsg ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300 ring-1 ring-inset ring-rose-400/30">
                  Link Unavailable
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                  <IconShieldCheck className="h-3.5 w-3.5" />
                  Verified Trip Link
                </span>
              )}
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <IconClock className="h-3.5 w-3.5" />
                No login needed
              </span>
            </div>
            {!linkInvalidMsg && (
              <>
                <div className="mt-3 flex items-baseline justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">LR Number</p>
                    <p className="font-mono text-lg font-bold tracking-tight">{displayLr}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Vehicle</p>
                    <p className="font-mono text-sm font-semibold text-slate-200">{tripCtx?.vehicle_number ?? "KA-01-AG-4412"}</p>
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-300">
                  {tripCtx?.origin ?? "Bengaluru, KA"} → {tripCtx?.destination ?? "Hosur, TN"} • {tripCtx?.customer_name ?? "Bharat Auto Components"}
                </p>
              </>
            )}
          </div>
          {linkInvalidMsg && (
            <div className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-semibold text-rose-700">
              {linkInvalidMsg}
            </div>
          )}

          {submittedRef ? (
            <div className="p-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <IconCheckCircle className="h-8 w-8" />
              </div>
              <h1 className="mt-4 text-xl font-bold text-slate-900">POD Uploaded Successfully</h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Your signed challan for <strong className="font-mono">{displayLr}</strong> has been
                sent to the dispatch office for verification.
              </p>

              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Receipt Reference</span>
                  <span className="font-mono font-bold text-slate-900">{submittedRef}</span>
                </div>
                <div className="mt-2 flex justify-between">
                  <span className="text-slate-500">Receiver</span>
                  <span className="font-semibold text-slate-900">{receiverName}</span>
                </div>
                <div className="mt-2 flex justify-between">
                  <span className="text-slate-500">Condition</span>
                  <span className="font-semibold text-emerald-700">{condition}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSubmittedRef(null);
                  handleFileSelect(null);
                  setReceiverName("");
                  setRemarks("");
                }}
                className="mt-6 w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Upload Another Page
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5 p-5 sm:p-6">
              {/* Camera / File Capture Zone */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  1. Signed Challan Photo or PDF
                </label>

                {file ? (
                  <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
                    {previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewUrl}
                        alt="POD preview"
                        className="max-h-56 w-full object-contain bg-slate-900"
                      />
                    ) : (
                      <div className="p-5 text-center text-xs font-medium text-slate-700">
                        PDF attached: {file.name}
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3.5 py-2.5 text-xs">
                      <span className="truncate font-medium text-slate-700">
                        {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleFileSelect(null)}
                        className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:text-rose-700"
                      >
                        <IconX className="h-3.5 w-3.5" />
                        Retake
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="mt-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 px-4 py-8 text-center transition active:scale-[0.99] hover:border-indigo-400 hover:bg-indigo-50/70">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-md">
                      <IconCamera className="h-6 w-6" />
                    </div>
                    <span className="mt-3 text-sm font-bold text-slate-900">
                      Tap to Take Photo or Upload PDF
                    </span>
                    <span className="mt-1 text-xs text-slate-500">
                      Make sure LR number, stamp, and signature are clearly visible
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      capture="environment"
                      onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* Receiver Name */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  2. Receiver Name
                </label>
                <input
                  required
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                  placeholder="Full name of person who signed"
                />
              </div>

              {/* Delivery Condition Chips */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  3. Delivery Condition
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CONDITION_CHIPS.map((chip) => {
                    const active = condition === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setCondition(chip)}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-slate-900 text-white shadow-sm"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Remarks */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  4. Remarks (Optional)
                </label>
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                  placeholder="Gate number, detention time, or shortage details..."
                />
              </div>

              {errorMsg && (
                <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || Boolean(linkInvalidMsg)}
                className="w-full rounded-xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-50"
              >
                {linkInvalidMsg
                  ? "Upload Link Unavailable"
                  : submitting
                    ? "Uploading POD..."
                    : "Submit Signed POD"}
              </button>
            </form>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          Encrypted upload • Automatically checked for duplicates and matched to {displayLr}
        </p>
      </div>
    </div>
  );
}
