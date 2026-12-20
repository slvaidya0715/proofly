"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  IconArchive,
  IconCheck,
  IconDownload,
  IconLink,
  IconShieldCheck,
} from "@/components/Icons";
import { StatusBadge } from "@/components/StatusBadge";
import { ToastStack, type ToastMessage } from "@/components/Toast";
import {
  fetchCustomerReconciliation,
  fetchExportPacks,
  generateCustomerPack,
  getInitialExportPacks,
} from "@/lib/api";
import { MOCK_CUSTOMER_RECONCILIATION } from "@/lib/mockData";
import type { CustomerExportPack, CustomerReconciliationRow } from "@/types/podflow";

export default function ReconciliationPage() {
  const [customerRows, setCustomerRows] = useState<CustomerReconciliationRow[]>(
    MOCK_CUSTOMER_RECONCILIATION
  );
  const [packs, setPacks] = useState<CustomerExportPack[]>(() => getInitialExportPacks());
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [selectedCustomerId, setSelectedCustomerId] = useState(
    MOCK_CUSTOMER_RECONCILIATION[0].customer_id
  );
  const [periodStart, setPeriodStart] = useState("2026-12-01");
  const [periodEnd, setPeriodEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [recipient, setRecipient] = useState("freight.audit@bharatauto.co.in");
  const [createShareLink, setCreateShareLink] = useState(true);
  const [includeManifest, setIncludeManifest] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCustomerReconciliation(), fetchExportPacks()]).then(([custRes, packRes]) => {
      if (!active) return;
      setDataSource(custRes.source === "live" || packRes.source === "live" ? "live" : "demo");
      if (custRes.source === "live") {
        setCustomerRows(custRes.data);
        setSelectedCustomerId(custRes.data[0]?.customer_id ?? "");
      }
      if (packRes.source === "live") {
        setPacks(packRes.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const activeCustomer =
    customerRows.find((c) => c.customer_id === selectedCustomerId) ??
    customerRows[0] ??
    null;

  function pushToast(title: string, description?: string, tone: ToastMessage["tone"] = "success") {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }

  async function handleGeneratePack(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCustomer) {
      pushToast("No customer selected", "Import or assign shipments with a customer first.", "warning");
      return;
    }
    setGenerating(true);
    try {
      const res = await generateCustomerPack({
        customer_id: activeCustomer.customer_id,
        customer_name: activeCustomer.customer_name,
        period_start: periodStart,
        period_end: periodEnd,
        recipient,
        create_share_link: createShareLink,
      });
      setPacks((prev) => [res.pack, ...prev]);
      pushToast(
        `Customer POD Pack ${res.pack.submission_id} Ready`,
        `Bundled ${res.pack.pod_count} verified PODs + CSV manifest for ${activeCustomer.customer_name}.`
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopyShare(pack: CustomerExportPack) {
    if (!pack.share_url) return;
    const full =
      typeof window !== "undefined" ? `${window.location.origin}${pack.share_url}` : pack.share_url;
    try {
      await navigator.clipboard.writeText(full);
    } catch {
      // Ignore if clipboard unavailable
    }
    setCopiedId(pack.submission_id);
    setTimeout(() => setCopiedId(null), 2500);
    pushToast(
      "Expiring share link copied",
      `Valid for 7 days • Ready to email to ${pack.recipient}.`,
      "info"
    );
  }

  const totalBillingHold = customerRows.reduce((sum, c) => sum + c.billing_hold_inr, 0);
  const totalVerified = customerRows.reduce((sum, c) => sum + c.pod_verified, 0);
  const totalDelivered = customerRows.reduce((sum, c) => sum + c.total_delivered, 0);

  return (
    <AppShell
      title="Reconciliation & Customer Packs"
      subtitle="Audit customer-wise POD completeness and bundle verified ZIP + CSV billing packs."
      dataSource={dataSource}
    >
      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Overall Verification Rate
          </p>
          <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">
            {((totalVerified / Math.max(totalDelivered, 1)) * 100).toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalVerified} verified out of {totalDelivered} delivered trips
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Freight on Billing Hold
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-rose-700 tabular-nums">
            ₹{(totalBillingHold / 100000).toFixed(2)}L
          </p>
          <p className="mt-1 text-xs text-slate-500">Awaiting missing or rejected PODs</p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Customer Packs Issued
          </p>
          <p className="mt-2 text-3xl font-bold text-indigo-700 tabular-nums">{packs.length}</p>
          <p className="mt-1 text-xs text-slate-500">ZIP archives with audit-ready CSV manifests</p>
        </div>
      </div>

      {/* Main Grid: Customer Table + Pack Builder */}
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Customer Reconciliation Table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-8">
          <div className="border-b border-slate-100 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">Customer-Wise POD Readiness</h2>
            <p className="text-xs text-slate-500">
              Click any account to pre-fill the Customer Billing Pack Builder
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Customer & Hub</th>
                  <th className="px-4 py-3.5 text-right">Delivered</th>
                  <th className="px-4 py-3.5 text-right">Verified</th>
                  <th className="px-4 py-3.5 text-right">Overdue</th>
                  <th className="px-4 py-3.5">Completeness</th>
                  <th className="px-4 py-3.5 text-right">Billing Hold</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {customerRows.map((row) => {
                  const isSelected = row.customer_id === selectedCustomerId;
                  return (
                    <tr
                      key={row.customer_id}
                      onClick={() => setSelectedCustomerId(row.customer_id)}
                      className={`cursor-pointer transition ${
                        isSelected ? "bg-indigo-50/60" : "hover:bg-slate-50/80"
                      }`}
                    >
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{row.customer_name}</p>
                        <p className="text-xs text-slate-500">{row.branch}</p>
                      </td>
                      <td className="px-4 py-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {row.total_delivered}
                      </td>
                      <td className="px-4 py-4 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {row.pod_verified}
                      </td>
                      <td className="px-4 py-4 text-right font-mono text-xs font-semibold text-rose-600 tabular-nums">
                        {row.pod_overdue}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                row.completeness_pct >= 85
                                  ? "bg-emerald-500"
                                  : row.completeness_pct >= 65
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                              }`}
                              style={{ width: `${row.completeness_pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                            {row.completeness_pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                        ₹{(row.billing_hold_inr / 100000).toFixed(2)}L
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCustomerId(row.customer_id);
                          }}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                            isSelected
                              ? "bg-indigo-600 text-white"
                              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {isSelected ? "Selected" : "Build Pack"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Customer POD Pack Builder */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card xl:col-span-4">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <IconArchive className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Build Customer POD Pack</h2>
              <p className="text-xs text-slate-500">ZIP of renamed PDFs/images + CSV manifest</p>
            </div>
          </div>

          <form onSubmit={handleGeneratePack} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Customer Account</label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
              >
                {customerRows.map((c) => (
                  <option key={c.customer_id} value={c.customer_id}>
                    {c.customer_name} ({c.pod_verified} verified)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Period Start</label>
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Period End</label>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Customer AP / Billing Recipient
              </label>
              <input
                type="email"
                required
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                placeholder="billing@customer.com"
              />
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={includeManifest}
                  onChange={(e) => setIncludeManifest(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="font-medium text-slate-700">
                  Include CSV manifest (LR, Invoice, Vehicle, SHA-256)
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={createShareLink}
                  onChange={(e) => setCreateShareLink(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="font-medium text-slate-700">
                  Create expiring 7-day customer download link
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={generating || !activeCustomer}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <IconArchive className="h-4 w-4" />
              {generating
                ? "Bundling Verified PODs..."
                : activeCustomer
                  ? `Generate Pack (${activeCustomer.pod_verified} PODs)`
                  : "No Customer Accounts Yet"}
            </button>
          </form>
        </section>
      </div>

      {/* Recent Export Packs */}
      <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Generated Submission Packs & Audit Log
            </h2>
            <p className="text-xs text-slate-500">
              Every pack is immutable, logged with timestamp, and traceable by submission ID
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <IconShieldCheck className="h-4 w-4 text-emerald-600" />
            Signed URLs Enabled
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {packs.map((pack) => (
            <div
              key={pack.submission_id}
              className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-900">
                    {pack.submission_id}
                  </span>
                  <span className="text-sm font-semibold text-slate-900">
                    {pack.customer_name}
                  </span>
                  <StatusBadge value={pack.status} size="xs" />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {pack.pod_count} verified PODs • {pack.period_label} • Recipient: {pack.recipient}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pack.share_url && (
                  <button
                    type="button"
                    onClick={() => handleCopyShare(pack)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedId === pack.submission_id ? (
                      <>
                        <IconCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Link Copied
                      </>
                    ) : (
                      <>
                        <IconLink className="h-3.5 w-3.5 text-slate-400" />
                        Copy Share Link
                      </>
                    )}
                  </button>
                )}
                {pack.download_url && !pack.download_url.startsWith("#") ? (
                  <a
                    href={pack.download_url}
                    download
                    onClick={() =>
                      pushToast(
                        `Downloading ${pack.submission_id.slice(0, 12)}.zip`,
                        `Contains ${pack.pod_count} verified POD files + manifest.csv.`,
                        "info"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <IconDownload className="h-3.5 w-3.5" />
                    Download ZIP
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      pushToast(
                        `Downloading ${pack.submission_id}.zip`,
                        `Contains ${pack.pod_count} verified POD files + manifest.csv.`,
                        "info"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <IconDownload className="h-3.5 w-3.5" />
                    Download ZIP
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </AppShell>
  );
}
