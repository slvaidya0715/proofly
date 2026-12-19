"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { IconClock, IconSearch, IconShieldCheck } from "@/components/Icons";
import { fetchAuditLogs, type AuditLogEntry } from "@/lib/api";

const ACTION_STYLE: Record<string, { label: string; badge: string }> = {
  "pod.uploaded": { label: "POD Uploaded", badge: "bg-sky-50 text-sky-700 ring-sky-200" },
  "pod.ocr_completed": { label: "OCR & Match", badge: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  "pod.approve": { label: "POD Approved", badge: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  "pod.reject": { label: "POD Rejected", badge: "bg-rose-50 text-rose-700 ring-rose-200" },
  "pod.reassign": { label: "POD Reassigned", badge: "bg-amber-50 text-amber-700 ring-amber-200" },
  "shipment.created": { label: "Shipment Created", badge: "bg-slate-100 text-slate-700 ring-slate-200" },
  "shipment.driver_assigned": { label: "Driver Assigned", badge: "bg-slate-100 text-slate-700 ring-slate-200" },
  "export.customer_pod_pack": { label: "Customer Pack", badge: "bg-violet-50 text-violet-700 ring-violet-200" },
};

export default function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("all");

  async function loadLogs() {
    setLoading(true);
    try {
      const res = await fetchAuditLogs(100);
      setLogs(res.data);
      setDataSource(res.source);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs();
  }, []);

  const distinctActions = useMemo(() => {
    const set = new Set(logs.map((l) => l.action));
    return ["all", ...Array.from(set)];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actionFilter !== "all" && entry.action !== actionFilter) return false;
      if (!q) return true;
      const detailsStr = entry.details ? JSON.stringify(entry.details).toLowerCase() : "";
      return (
        entry.action.toLowerCase().includes(q) ||
        (entry.actor_label ?? entry.actor_id).toLowerCase().includes(q) ||
        entry.entity_type.toLowerCase().includes(q) ||
        entry.entity_id.toLowerCase().includes(q) ||
        detailsStr.includes(q)
      );
    });
  }, [logs, search, actionFilter]);

  return (
    <AppShell
      title="Immutable Audit Trail"
      subtitle="End-to-end compliance log of every driver upload, OCR extraction, reviewer decision, and customer ZIP export."
      dataSource={dataSource}
      headerActions={
        <button
          type="button"
          onClick={loadLogs}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          {loading ? "Refreshing..." : "Refresh Log"}
        </button>
      }
    >
      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by actor, action, LR, or entity ID..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {distinctActions.slice(0, 6).map((act) => {
            const active = actionFilter === act;
            const meta = ACTION_STYLE[act];
            return (
              <button
                key={act}
                type="button"
                onClick={() => setActionFilter(act)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {act === "all" ? `All (${logs.length})` : meta?.label ?? act}
              </button>
            );
          })}
        </div>
      </div>

      {/* Audit Table */}
      <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <IconShieldCheck className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Tenant Event Ledger ({filtered.length} events)
            </h2>
          </div>
          <span className="text-xs text-slate-500">Append-only • Organization-scoped</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-5 py-3">Metadata & Signals</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-slate-500">
                    {loading
                      ? "Loading audit trail..."
                      : "No matching audit events yet. Upload, review, or export a POD to record live events."}
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => {
                  const style = ACTION_STYLE[entry.action] ?? {
                    label: entry.action,
                    badge: "bg-slate-100 text-slate-700 ring-slate-200",
                  };
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <IconClock className="h-3.5 w-3.5 text-slate-400" />
                          {new Date(entry.timestamp).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${style.badge}`}
                        >
                          {style.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                        {entry.actor_label ?? entry.actor_id}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-slate-600">
                        {entry.entity_type}:{entry.entity_id.slice(0, 8)}
                      </td>
                      <td className="px-5 py-3.5">
                        {entry.details ? (
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(entry.details).map(([k, v]) => (
                              <span
                                key={k}
                                className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700"
                              >
                                {k}: {String(v)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  );
}
