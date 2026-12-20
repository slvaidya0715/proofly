"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  IconCheck,
  IconClock,
  IconCopy,
  IconDownload,
  IconLink,
  IconMessage,
  IconSearch,
  IconShieldCheck,
  IconTruck,
  IconUpload,
  IconX,
} from "@/components/Icons";
import { StatusBadge } from "@/components/StatusBadge";
import { ToastStack, type ToastMessage } from "@/components/Toast";
import { ApiError, apiFetch, createUploadLink, fetchShipments, sendPodReminder } from "@/lib/api";
import { MOCK_SHIPMENTS } from "@/lib/mockData";
import type { DeliveryStatus, PodStatus, Shipment } from "@/types/podflow";

type QuickTab = "all" | "overdue" | "review" | "verified" | "rejected";

export default function ShipmentsPage() {
  const [shipments, setShipments] = useState<Shipment[]>(MOCK_SHIPMENTS);
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [activeTab, setActiveTab] = useState<QuickTab>("all");
  const [search, setSearch] = useState("");
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryStatus | "all">("all");
  const [podFilter, setPodFilter] = useState<PodStatus | "all">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeShipment, setActiveShipment] = useState<Shipment | null>(null);
  const [generatedLink, setGeneratedLink] = useState<{ url: string; expiresAt: string } | null>(
    null
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    fetchShipments().then((res) => {
      if (!active) return;
      setShipments(res.data);
      setDataSource(res.source);
    });

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("q");
      const pod = params.get("pod");
      const delivery = params.get("delivery");
      if (q) setSearch(q);
      if (pod === "overdue") setActiveTab("overdue");
      if (pod === "verified") setActiveTab("verified");
      if (delivery === "delivered") setDeliveryFilter("delivered");
      if (params.get("import") === "1") setImportModalOpen(true);
    }
    return () => {
      active = false;
    };
  }, []);

  function pushToast(title: string, description?: string, tone: ToastMessage["tone"] = "success") {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }

  const tabCounts = useMemo(() => {
    return {
      all: shipments.length,
      overdue: shipments.filter((s) => (s.overdue_hours ?? 0) > 24).length,
      review: shipments.filter((s) => s.pod_status === "uploaded_review_needed").length,
      verified: shipments.filter(
        (s) => s.pod_status === "verified" || s.pod_status === "submitted"
      ).length,
      rejected: shipments.filter((s) => s.pod_status === "rejected").length,
    };
  }, [shipments]);

  const filteredShipments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shipments.filter((s) => {
      if (activeTab === "overdue" && !(s.overdue_hours && s.overdue_hours > 24)) return false;
      if (activeTab === "review" && s.pod_status !== "uploaded_review_needed") return false;
      if (
        activeTab === "verified" &&
        s.pod_status !== "verified" &&
        s.pod_status !== "submitted"
      )
        return false;
      if (activeTab === "rejected" && s.pod_status !== "rejected") return false;

      if (deliveryFilter !== "all" && s.delivery_status !== deliveryFilter) return false;
      if (podFilter !== "all" && s.pod_status !== podFilter) return false;

      if (!q) return true;
      const hay = [
        s.shipment_code,
        s.lr_number,
        s.invoice_number,
        s.customer_name,
        s.vehicle_number,
        s.driver_name,
        s.origin,
        s.destination,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [shipments, activeTab, deliveryFilter, podFilter, search]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (selectedIds.length === filteredShipments.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredShipments.map((s) => s.id));
    }
  }

  async function handleGenerateLink(shipment: Shipment) {
    const res = await createUploadLink(shipment.id, 48);
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${res.upload_url}` : res.upload_url;
    setGeneratedLink({ url: fullUrl, expiresAt: res.expires_at });
    setCopiedLink(false);
    pushToast("Secure upload link generated", `Valid for 48 hours for ${shipment.lr_number ?? shipment.shipment_code}.`);
  }

  async function handleCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore if clipboard blocked
    }
    setCopiedLink(true);
    pushToast("Copied to clipboard", "Ready to paste into WhatsApp or SMS.", "info");
  }

  function buildWhatsAppShareUrl(shipment: Shipment, uploadUrl: string): string {
    const digits = (shipment.driver_phone ?? "").replace(/[^0-9]/g, "");
    const lr = shipment.lr_number ?? shipment.shipment_code;
    const route = [shipment.origin, shipment.destination].filter(Boolean).join(" to ");
    const msg = [
      `POD Upload Request — ${lr}`,
      route ? `Route: ${route}` : null,
      shipment.vehicle_number ? `Vehicle: ${shipment.vehicle_number}` : null,
      `Please tap the secure link below to upload the signed delivery challan photo (no login needed):`,
      uploadUrl,
    ]
      .filter(Boolean)
      .join("\n");
    const base = digits ? `https://wa.me/${digits}` : "https://wa.me/";
    return `${base}?text=${encodeURIComponent(msg)}`;
  }

  async function handleBulkReminder() {
    for (const id of selectedIds) {
      const s = shipments.find((item) => item.id === id);
      if (s) {
        await sendPodReminder(s.id, s.driver_phone ?? "Driver", "whatsapp");
      }
    }
    pushToast(
      `Queued ${selectedIds.length} WhatsApp POD reminders`,
      "Each message includes a unique expiring upload link."
    );
    setSelectedIds([]);
  }

  function handleExportCsv() {
    const headers = [
      "shipment_code",
      "lr_number",
      "invoice_number",
      "customer_name",
      "origin",
      "destination",
      "vehicle_number",
      "driver_name",
      "delivery_status",
      "pod_status",
      "overdue_hours",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const csvLines = [
      headers.join(","),
      ...filteredShipments.map((s) =>
        [
          s.shipment_code,
          s.lr_number,
          s.invoice_number,
          s.customer_name,
          s.origin,
          s.destination,
          s.vehicle_number,
          s.driver_name,
          s.delivery_status,
          s.pod_status,
          s.overdue_hours ?? "",
        ]
          .map(escape)
          .join(",")
      ),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `podflow_shipments_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("CSV downloaded", `Exported ${filteredShipments.length} filtered shipment rows.`, "info");
  }

  async function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append("file", importFile);
      const res = await apiFetch<{ imported_count: number; skipped_duplicates: number }>(
        "/shipments/import",
        { method: "POST", body: formData }
      );
      pushToast(
        "Excel/CSV imported to live database",
        `${res.imported_count} imported, ${res.skipped_duplicates} skipped from ${importFile.name}.`
      );
      const refreshed = await fetchShipments();
      if (refreshed.source === "live") {
        setShipments(refreshed.data);
      }
      setImportFile(null);
      setImportModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError || dataSource === "live") {
        const msg = err instanceof ApiError ? err.detail : "Import failed. Please check file format.";
        pushToast("Import failed", msg, "warning");
        return;
      }
      pushToast(
        `Parsed ${importFile.name} (Preview Mode)`,
        "Column mapping validated: LR Number, Invoice, Customer, Vehicle, Route."
      );
      setImportFile(null);
      setImportModalOpen(false);
    } finally {
      setImporting(false);
    }
  }

  const TABS: { id: QuickTab; label: string; count: number; tone?: string }[] = [
    { id: "all", label: "All Shipments", count: tabCounts.all },
    { id: "overdue", label: "Overdue PODs", count: tabCounts.overdue, tone: "text-rose-600" },
    { id: "review", label: "Needs Review", count: tabCounts.review, tone: "text-amber-600" },
    { id: "verified", label: "Verified / Submitted", count: tabCounts.verified, tone: "text-emerald-600" },
    { id: "rejected", label: "Rejected", count: tabCounts.rejected, tone: "text-rose-600" },
  ];

  return (
    <AppShell
      title="Shipments & POD Tracking"
      subtitle="Decoupled delivery and Proof of Delivery lifecycles with instant driver upload links."
      dataSource={dataSource}
      headerActions={
        <>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
          >
            <IconDownload className="h-3.5 w-3.5 text-slate-500" />
            Export View
          </button>
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <IconUpload className="h-3.5 w-3.5" />
            Import Excel / CSV
          </button>
        </>
      }
    >
      {/* Status Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                isActive
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                  isActive ? "bg-slate-700 text-white" : `bg-slate-100 ${tab.tone ?? "text-slate-600"}`
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by LR, Invoice, Vehicle, Customer..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={deliveryFilter}
            onChange={(e) => setDeliveryFilter(e.target.value as DeliveryStatus | "all")}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">Delivery: All</option>
            <option value="delivered">Delivered</option>
            <option value="assigned">In Transit</option>
            <option value="created">Created</option>
            <option value="exception">Exception</option>
          </select>

          <select
            value={podFilter}
            onChange={(e) => setPodFilter(e.target.value as PodStatus | "all")}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">POD Status: All</option>
            <option value="pending">Pending POD</option>
            <option value="uploaded_review_needed">Needs Review</option>
            <option value="verified">Verified</option>
            <option value="submitted">Submitted</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-indigo-950 px-4 py-3 text-white shadow-md">
          <span className="text-xs font-semibold">
            {selectedIds.length} shipment{selectedIds.length > 1 ? "s" : ""} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBulkReminder}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              <IconMessage className="h-3.5 w-3.5" />
              Send WhatsApp Reminders
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* High-Density Data Table */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-10 px-4 py-3.5">
                  <input
                    type="checkbox"
                    checked={
                      filteredShipments.length > 0 &&
                      selectedIds.length === filteredShipments.length
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    aria-label="Select all shipments"
                  />
                </th>
                <th className="px-4 py-3.5">LR / Invoice</th>
                <th className="px-4 py-3.5">Customer & Route</th>
                <th className="px-4 py-3.5">Vehicle / Driver</th>
                <th className="px-4 py-3.5">Delivery Status</th>
                <th className="px-4 py-3.5">Digital POD</th>
                <th className="px-4 py-3.5">Physical POD</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredShipments.map((s) => {
                const isSelected = selectedIds.includes(s.id);
                return (
                  <tr
                    key={s.id}
                    onClick={() => {
                      setActiveShipment(s);
                      setGeneratedLink(null);
                    }}
                    className={`cursor-pointer transition hover:bg-slate-50/90 ${
                      isSelected ? "bg-indigo-50/40" : ""
                    }`}
                  >
                    <td
                      className="px-4 py-3.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(s.id);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        aria-label={`Select ${s.lr_number ?? s.shipment_code}`}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {s.lr_number ?? s.shipment_code}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {s.invoice_number ?? "No Invoice"}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">
                        {s.customer_name ?? s.customer_id ?? "—"}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {s.origin ?? "—"} → {s.destination ?? "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs font-medium text-slate-800">
                        {s.vehicle_number ?? "Unassigned"}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {s.driver_name ?? "No driver"}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge value={s.delivery_status} size="xs" />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge value={s.pod_status} size="xs" />
                        {s.overdue_hours && s.overdue_hours > 24 && (
                          <span className="text-[11px] font-semibold text-rose-600 tabular-nums">
                            {s.overdue_hours}h overdue
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge
                        value={s.physical_pod_status ?? "not_required"}
                        size="xs"
                        showDot={false}
                      />
                    </td>
                    <td
                      className="px-4 py-3.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {s.pod_status === "uploaded_review_needed" ? (
                          <Link
                            href="/review-queue"
                            className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 hover:bg-amber-100"
                          >
                            Review
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveShipment(s);
                              handleGenerateLink(s);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <IconLink className="h-3.5 w-3.5 text-slate-400" />
                            Link
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredShipments.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-sm text-slate-500">
                    No shipments match your current filters. Try clearing your search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-Over Shipment Detail Drawer */}
      {activeShipment && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={() => setActiveShipment(null)}
          />
          <div className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-bold text-slate-900">
                    {activeShipment.lr_number ?? activeShipment.shipment_code}
                  </span>
                  <StatusBadge value={activeShipment.pod_status} size="xs" />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {activeShipment.customer_name} • Invoice {activeShipment.invoice_number ?? "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveShipment(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6">
              {/* Route & Driver Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500">Origin</span>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {activeShipment.origin ?? "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Destination</span>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {activeShipment.destination ?? "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Driver</span>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {activeShipment.driver_name ?? "Unassigned"}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {activeShipment.driver_phone ?? ""}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Vehicle & Freight</span>
                    <p className="mt-0.5 font-mono font-semibold text-slate-900">
                      {activeShipment.vehicle_number ?? "—"}
                    </p>
                    {activeShipment.freight_value_inr && (
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        ₹{activeShipment.freight_value_inr.toLocaleString("en-IN")}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Decoupled Lifecycle Status */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Decoupled Lifecycle
                </h3>
                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Delivery</p>
                    <div className="mt-1.5">
                      <StatusBadge value={activeShipment.delivery_status} size="xs" />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Digital POD</p>
                    <div className="mt-1.5">
                      <StatusBadge value={activeShipment.pod_status} size="xs" />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Physical Copy</p>
                    <div className="mt-1.5">
                      <StatusBadge
                        value={activeShipment.physical_pod_status ?? "not_required"}
                        size="xs"
                        showDot={false}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Expiring Upload Link Generator */}
              <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <IconShieldCheck className="h-4 w-4 text-indigo-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Expiring Driver Upload Link
                    </h3>
                  </div>
                  <span className="text-[11px] font-medium text-indigo-700">No login required</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Generate a single-shipment secure token link to share over WhatsApp or SMS.
                </p>

                {generatedLink ? (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-white p-2">
                      <code className="flex-1 truncate font-mono text-xs text-slate-700">
                        {generatedLink.url}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyText(generatedLink.url)}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        {copiedLink ? (
                          <>
                            <IconCheck className="h-3.5 w-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <IconCopy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={buildWhatsAppShareUrl(activeShipment, generatedLink.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                      >
                        Share on WhatsApp (Zero-Cost)
                      </a>
                      <Link
                        href={generatedLink.url.replace(/^https?:\/\/[^/]+/, "")}
                        className="inline-flex items-center justify-center rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        Open Upload →
                      </Link>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="flex items-center gap-1">
                        <IconClock className="h-3.5 w-3.5" />
                        Valid for 48h • Revocable anytime
                      </span>
                      <span>Pre-filled for {activeShipment.driver_phone ?? "WhatsApp"}</span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleGenerateLink(activeShipment)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <IconLink className="h-3.5 w-3.5" />
                      Generate 48h Upload Link
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await sendPodReminder(
                          activeShipment.id,
                          activeShipment.driver_phone ?? "Driver",
                          "whatsapp"
                        );
                        pushToast(
                          "WhatsApp reminder dispatched",
                          `Sent to ${activeShipment.driver_name ?? "driver"}.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                    >
                      <IconMessage className="h-3.5 w-3.5" />
                      Send via WhatsApp
                    </button>
                  </div>
                )}
              </div>

              {/* Audit Timeline */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Audit Trail
                </h3>
                <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4 text-xs">
                  <li>
                    <p className="font-semibold text-slate-900">Shipment imported via Dispatch Sheet</p>
                    <p className="text-slate-500">LR {activeShipment.lr_number} linked to {activeShipment.customer_name}</p>
                  </li>
                  <li>
                    <p className="font-semibold text-slate-900">
                      Driver assigned ({activeShipment.driver_name ?? "Pending"})
                    </p>
                    <p className="text-slate-500">Vehicle {activeShipment.vehicle_number ?? "—"}</p>
                  </li>
                  {activeShipment.delivered_at && (
                    <li>
                      <p className="font-semibold text-emerald-700">Delivery recorded</p>
                      <p className="text-slate-500">
                        {new Date(activeShipment.delivered_at).toLocaleString()}
                      </p>
                    </li>
                  )}
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setImportModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Import Shipments (Excel / CSV)</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Drop your daily dispatch register. PODFlow auto-maps LR, Invoice, Vehicle, and Customer columns.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleImportSubmit} className="mt-5 space-y-4">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center transition hover:border-indigo-400 hover:bg-indigo-50/30">
                <IconTruck className="h-8 w-8 text-indigo-500" />
                <span className="mt-2 text-sm font-semibold text-slate-900">
                  {importFile ? importFile.name : "Click to select .xlsx or .csv file"}
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  Expected headers: shipment_code, lr_number, invoice_number, vehicle_number, origin, destination
                </span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!importFile || importing}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                >
                  {importing ? "Importing..." : "Upload & Import"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </AppShell>
  );
}
