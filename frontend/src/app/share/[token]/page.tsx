"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import React, { useEffect, useState } from "react";
import { IconArchive, IconClock, IconDownload, IconShieldCheck, IconTruck } from "@/components/Icons";
import { API_BASE, resolveApiAssetUrl } from "@/lib/api";

interface SharePackData {
  submission_id: string;
  organization_name: string;
  customer_name: string;
  period_label: string;
  recipient: string | null;
  expires_at: string | null;
  download_url: string;
}

export default function CustomerSharePackPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [pack, setPack] = useState<SharePackData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("Invalid share link.");
      setLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    fetch(`${API_BASE}/public/share/${token}`, { signal: controller.signal })
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as SharePackData;
          setPack({
            ...data,
            download_url: resolveApiAssetUrl(data.download_url) ?? data.download_url,
          });
        } else {
          const body = (await res.json().catch(() => null)) as { detail?: string } | null;
          setError(body?.detail ?? "This POD pack share link is invalid or has expired.");
        }
      })
      .catch(() => {
        if (active) setError("Unable to reach PODFlow server. Please try again shortly.");
      })
      .finally(() => {
        clearTimeout(timer);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-12">
      <div className="mx-auto max-w-lg">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
              <IconTruck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">PODFlow Customer Pack</div>
              <div className="text-xs text-slate-500">Verified Proof of Delivery Archive</div>
            </div>
          </div>
          <Link
            href="/login"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Console Login
          </Link>
        </div>

        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-elevated">
          <div className="bg-slate-900 px-6 py-5 text-white">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
              <IconShieldCheck className="h-3.5 w-3.5" />
              Audit-Ready Verified POD Bundle
            </span>
            <h1 className="mt-3 text-xl font-bold tracking-tight">
              {pack ? pack.customer_name : "Customer POD Archive"}
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              {pack ? `Issued by ${pack.organization_name}` : "Secure 7-day expiring download link"}
            </p>
          </div>

          <div className="p-6">
            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Verifying signed share link...
              </div>
            ) : error ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700">
                {error}
              </div>
            ) : pack ? (
              <div className="space-y-5">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Submission ID</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {pack.submission_id.slice(0, 12).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Billing Period</span>
                    <span className="font-semibold text-slate-900">{pack.period_label}</span>
                  </div>
                  {pack.recipient && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Prepared For</span>
                      <span className="font-semibold text-slate-900">{pack.recipient}</span>
                    </div>
                  )}
                  {pack.expires_at && (
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <IconClock className="h-3.5 w-3.5" /> Link Expires
                      </span>
                      <span className="font-medium text-slate-700">
                        {new Date(pack.expires_at).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  )}
                </div>

                <a
                  href={pack.download_url}
                  download
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  <IconDownload className="h-4 w-4" />
                  Download Verified POD Pack (.zip + manifest.csv)
                </a>

                <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500">
                  <IconArchive className="h-3.5 w-3.5" />
                  Contains renamed signed challans + CSV reconciliation manifest
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
