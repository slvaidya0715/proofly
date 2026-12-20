"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCheckCircle,
  IconClock,
  IconCopy,
  IconFileCheck,
  IconMessage,
  IconTruck,
} from "@/components/Icons";
import { StatusBadge } from "@/components/StatusBadge";
import { ToastStack, type ToastMessage } from "@/components/Toast";
import {
  createUploadLink,
  fetchCustomerReconciliation,
  fetchReconciliationSummary,
  fetchShipments,
  sendPodReminder,
} from "@/lib/api";
import {
  MOCK_CUSTOMER_RECONCILIATION,
  MOCK_DAILY_TREND,
  MOCK_RECONCILIATION_SUMMARY,
  MOCK_SHIPMENTS,
} from "@/lib/mockData";
import type { CustomerReconciliationRow, ReconciliationSummary, Shipment } from "@/types/podflow";

const PERIODS = ["Last 7 Days", "This Month", "Last 30 Days"] as const;

export default function DashboardPage() {
  const [summary, setSummary] = useState<ReconciliationSummary>(MOCK_RECONCILIATION_SUMMARY);
  const [shipments, setShipments] = useState<Shipment[]>(MOCK_SHIPMENTS);
  const [allCustomers, setAllCustomers] = useState<CustomerReconciliationRow[]>(
    MOCK_CUSTOMER_RECONCILIATION
  );
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [branch, setBranch] = useState<string>("All Branches");
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>("This Month");
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [remindedIds, setRemindedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchReconciliationSummary(),
      fetchShipments(),
      fetchCustomerReconciliation(),
    ]).then(([sumRes, shpRes, custRes]) => {
      if (!active) return;
      setSummary(sumRes.data);
      setShipments(shpRes.data);
      setAllCustomers(custRes.data);
      setDataSource(
        sumRes.source === "live" || shpRes.source === "live" || custRes.source === "live"
          ? "live"
          : "demo"
      );
    });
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

  async function handleReminder(shipment: Shipment) {
    const recipient = shipment.driver_phone ?? shipment.driver_name ?? "Assigned Driver";
    await sendPodReminder(shipment.id, recipient, "whatsapp");
    setRemindedIds((prev) => ({ ...prev, [shipment.id]: true }));
    pushToast(
      `WhatsApp reminder queued for ${shipment.lr_number ?? shipment.shipment_code}`,
      `Sent to ${shipment.driver_name ?? "driver"} with secure upload link.`
    );
  }

  async function handleCopyLink(shipment: Shipment) {
    const link = await createUploadLink(shipment.id, 48);
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${link.upload_url}`
        : link.upload_url;
    try {
      await navigator.clipboard.writeText(fullUrl);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
    pushToast(
      `Upload link copied for ${shipment.lr_number ?? shipment.shipment_code}`,
      `Expires in 48 hours • No driver login required.`,
      "info"
    );
  }

  const overdueShipments = useMemo(() => {
    return shipments
      .filter((s) => {
        const matchesBranch = branch === "All Branches" || s.branch_name === branch;
        const isUrgent =
          (s.overdue_hours && s.overdue_hours > 24) ||
          s.pod_status === "rejected" ||
          s.delivery_status === "exception";
        return matchesBranch && isUrgent;
      })
      .sort((a, b) => (b.overdue_hours ?? 0) - (a.overdue_hours ?? 0));
  }, [shipments, branch]);

  const branchOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of shipments) {
      if (s.branch_name) names.add(s.branch_name);
    }
    for (const c of allCustomers) {
      if (c.branch) names.add(c.branch);
    }
    return ["All Branches", ...Array.from(names)];
  }, [shipments, allCustomers]);

  const customerRows = useMemo(() => {
    return allCustomers.filter(
      (c) => branch === "All Branches" || c.branch === branch
    );
  }, [allCustomers, branch]);

  const maxDailyDelivered = Math.max(...MOCK_DAILY_TREND.map((d) => d.delivered), 1);

  const funnelStages = [
    {
      label: "Total Dispatched",
      value: summary.total_shipments,
      pct: 100,
      color: "bg-slate-800",
    },
    {
      label: "Delivered",
      value: summary.delivered,
      pct: Math.round((summary.delivered / Math.max(summary.total_shipments, 1)) * 100),
      color: "bg-indigo-600",
    },
    {
      label: "POD Received",
      value: summary.pod_received,
      pct: Math.round((summary.pod_received / Math.max(summary.total_shipments, 1)) * 100),
      color: "bg-sky-500",
    },
    {
      label: "Office Verified (Billing Ready)",
      value: summary.pod_verified,
      pct: Math.round((summary.pod_verified / Math.max(summary.total_shipments, 1)) * 100),
      color: "bg-emerald-500",
    },
  ];

  return (
    <AppShell
      title="Reconciliation Overview"
      subtitle="Real-time Proof of Delivery health, overdue follow-ups, and customer billing readiness."
      dataSource={dataSource}
      headerActions={
        <>
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-indigo-500 focus:outline-none"
            aria-label="Filter by branch"
          >
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as (typeof PERIODS)[number])}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-indigo-500 focus:outline-none"
            aria-label="Filter by period"
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <Link
            href="/reconciliation"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            Generate Billing Pack
            <IconArrowRight className="h-3.5 w-3.5" />
          </Link>
        </>
      }
    >
      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Link
          href="/shipments"
          className="group rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card transition hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Shipments
            </span>
            <span className="rounded-lg bg-slate-100 p-1.5 text-slate-600">
              <IconTruck className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {summary.total_shipments}
            </span>
            <span className="text-xs font-semibold text-emerald-600">+12.4%</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{period} • {branch}</p>
        </Link>

        <Link
          href="/shipments?delivery=delivered"
          className="group rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card transition hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Delivered
            </span>
            <span className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600">
              <IconCheckCircle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {summary.delivered}
            </span>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {Math.round((summary.delivered / Math.max(summary.total_shipments, 1)) * 100)}% of total
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Delivery recorded on ground</p>
        </Link>

        <Link
          href="/shipments?pod=verified"
          className="group rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-card transition hover:border-emerald-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              POD Verified
            </span>
            <span className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
              <IconFileCheck className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {summary.pod_verified}
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
              {summary.submission_completeness_pct}%
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Ready for customer billing pack</p>
        </Link>

        <Link
          href="/review-queue"
          className="group rounded-2xl border border-amber-200/90 bg-white p-5 shadow-card transition hover:border-amber-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-700">
              Needs Review
            </span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <IconClock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {summary.needs_review}
            </span>
            <span className="text-xs font-medium text-amber-700">OCR ready</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500 group-hover:text-amber-700">
            Open office verification queue →
          </p>
        </Link>

        <Link
          href="/shipments?pod=overdue"
          className="group rounded-2xl border border-rose-200/90 bg-gradient-to-br from-white to-rose-50/40 p-5 shadow-card transition hover:border-rose-300 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-rose-700">
              Missing / Overdue
            </span>
            <span className="rounded-lg bg-rose-100/80 p-1.5 text-rose-600">
              <IconAlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-rose-700 tabular-nums">
              {summary.pod_missing_overdue}
            </span>
            <span className="text-xs font-semibold text-rose-600">
              +{summary.rejected} rejected
            </span>
          </div>
          <p className="mt-1.5 text-xs text-rose-700/80">Past 24h grace period • Billing held</p>
        </Link>
      </div>

      {/* Middle Analytics Grid: Velocity Chart + Lifecycle Funnel */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 7-Day POD Collection Velocity */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                7-Day POD Collection Velocity
              </h2>
              <p className="text-xs text-slate-500">
                Daily delivered trips vs. verified PODs cleared for invoicing
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />
                Delivered
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />
                POD Verified
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                Overdue
              </span>
            </div>
          </div>

          <div className="mt-6 grid h-52 grid-cols-7 items-end gap-3 border-b border-slate-100 pb-3 pt-4">
            {MOCK_DAILY_TREND.map((point) => {
              const delHeight = Math.round((point.delivered / maxDailyDelivered) * 100);
              const verHeight = Math.round((point.verified / maxDailyDelivered) * 100);
              return (
                <div key={point.day} className="group flex h-full flex-col items-center justify-end">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-500 opacity-0 transition group-hover:opacity-100 tabular-nums">
                    {point.verified}/{point.delivered}
                  </div>
                  <div className="relative flex h-full w-full max-w-[44px] items-end justify-center gap-1">
                    <div
                      style={{ height: `${delHeight}%` }}
                      className="w-4 rounded-t-md bg-slate-200 transition-all group-hover:bg-slate-300"
                      title={`Delivered: ${point.delivered}`}
                    />
                    <div
                      style={{ height: `${verHeight}%` }}
                      className="w-4 rounded-t-md bg-indigo-600 transition-all group-hover:bg-indigo-500"
                      title={`Verified: ${point.verified}`}
                    />
                  </div>
                  <div className="mt-2 flex flex-col items-center">
                    <span className="text-xs font-medium text-slate-700">{point.day}</span>
                    {point.overdue > 0 && (
                      <span className="mt-0.5 text-[10px] font-semibold text-rose-600 tabular-nums">
                        {point.overdue} late
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* POD Lifecycle Funnel */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">POD Reconciliation Funnel</h2>
              <p className="text-xs text-slate-500">
                Decoupled delivery vs. document verification progression
              </p>
            </div>
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 tabular-nums">
              {summary.submission_completeness_pct}% Complete
            </span>
          </div>

          <div className="mt-6 space-y-4">
            {funnelStages.map((stage) => (
              <div key={stage.label}>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{stage.label}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {stage.value}{" "}
                    <span className="font-normal text-slate-400">({stage.pct}%)</span>
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${stage.color}`}
                    style={{ width: `${stage.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">Estimated Freight Held for POD</span>
              <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                ₹29,51,000
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Clearing the 19 overdue & 14 review-queue PODs unlocks billing for 5 enterprise accounts.
            </p>
          </div>
        </section>
      </div>

      {/* Bottom Operational Split: Overdue Action Queue + Customer Billing Readiness */}
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Urgent Overdue PODs */}
        <section className="rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Action Required — Overdue & Exception PODs
              </h2>
              <p className="text-xs text-slate-500">
                Send 1-click WhatsApp upload links to drivers or brokers to unblock billing
              </p>
            </div>
            <Link
              href="/shipments?pod=overdue"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View all →
            </Link>
          </div>

          <div className="divide-y divide-slate-100">
            {overdueShipments.map((shipment) => {
              const reminded = Boolean(remindedIds[shipment.id]);
              return (
                <div
                  key={shipment.id}
                  className="flex flex-col gap-3 px-6 py-4 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {shipment.lr_number ?? shipment.shipment_code}
                      </span>
                      <StatusBadge value={shipment.pod_status} size="xs" />
                      {shipment.overdue_hours && (
                        <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 tabular-nums">
                          {shipment.overdue_hours}h overdue
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{shipment.customer_name}</span>
                      <span>
                        {shipment.origin} → {shipment.destination}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {shipment.vehicle_number}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyLink(shipment)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      <IconCopy className="h-3.5 w-3.5 text-slate-400" />
                      Copy Link
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReminder(shipment)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        reminded
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }`}
                    >
                      <IconMessage className="h-3.5 w-3.5" />
                      {reminded ? "Reminder Sent" : "WhatsApp Remind"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Customer Billing Readiness */}
        <section className="rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Customer Billing Readiness</h2>
              <p className="text-xs text-slate-500">Verified POD completeness by key account</p>
            </div>
            <Link
              href="/reconciliation"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Export packs →
            </Link>
          </div>

          <div className="divide-y divide-slate-100">
            {customerRows.map((row) => (
              <div key={row.customer_id} className="px-6 py-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {row.customer_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {row.pod_verified}/{row.total_delivered} verified •{" "}
                      <span className="font-medium text-rose-600">{row.pod_overdue} overdue</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-slate-900 tabular-nums">
                      {row.completeness_pct}%
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      ₹{(row.billing_hold_inr / 100000).toFixed(2)}L held
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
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
              </div>
            ))}
          </div>
        </section>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </AppShell>
  );
}
