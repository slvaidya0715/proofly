"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  IconArchive,
  IconBell,
  IconDashboard,
  IconFileCheck,
  IconLogOut,
  IconMenu,
  IconSearch,
  IconShieldCheck,
  IconSmartphone,
  IconTruck,
  IconUpload,
  IconUsers,
  IconX,
} from "./Icons";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const PRIMARY_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: IconDashboard },
  { href: "/shipments", label: "Shipments", icon: IconTruck },
  { href: "/review-queue", label: "Review Queue", icon: IconFileCheck, badge: "3" },
  { href: "/reconciliation", label: "Reconciliation & Packs", icon: IconArchive },
  { href: "/audit-log", label: "Audit Trail", icon: IconShieldCheck },
  { href: "/team", label: "Team & Roles", icon: IconUsers },
];

function formatRole(role: string): string {
  const map: Record<string, string> = {
    owner: "Owner",
    manager: "Operations Manager",
    documentation_executive: "Documentation Executive",
    readonly_reviewer: "Read-Only Reviewer",
  };
  return map[role] ?? role.replaceAll("_", " ");
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PF";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppShell({
  children,
  title,
  subtitle,
  dataSource = "demo",
  headerActions,
}: {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  dataSource?: "live" | "demo";
  headerActions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, ready, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  useEffect(() => {
    if (ready && !session) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/")}`);
    }
  }, [ready, session, router, pathname]);

  if (!ready || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600" />
          <p className="text-xs font-medium text-slate-500">Loading workspace...</p>
        </div>
      </div>
    );
  }

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = quickSearch.trim();
    if (!q) return;
    router.push(`/shipments?q=${encodeURIComponent(q)}`);
  }

  function handleSignOut() {
    logout();
    router.push("/login");
  }

  const effectiveSource = session.source === "live" || dataSource === "live" ? "live" : "demo";

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B1120] text-slate-300">
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-5">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              className="h-4.5 w-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M5 12h14M13 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">PODFlow</div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              POD Ops Cloud
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <IconX className="h-5 w-5" />
        </button>
      </div>

      {/* Active Organization Card */}
      <div className="px-4 pt-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Organization
            </span>
            <span className="h-2 w-2 rounded-full bg-emerald-400" title="Tenant Isolated" />
          </div>
          <div className="mt-1 truncate text-sm font-semibold text-white">
            {session.organization_name}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-400">{session.branch_name}</div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="mt-5 flex-1 space-y-1 px-3">
        <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Operations
        </div>
        {PRIMARY_NAV.map((item) => {
          const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? "bg-indigo-600/15 text-white ring-1 ring-inset ring-indigo-500/30"
                  : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`h-4 w-4 transition-colors ${
                    isActive ? "text-indigo-400" : "text-slate-500 group-hover:text-slate-300"
                  }`}
                />
                {item.label}
              </span>
              {item.badge && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    isActive
                      ? "bg-indigo-500 text-white"
                      : "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/30"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}

        <div className="px-3 pb-1.5 pt-6 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Field & Driver Experience
        </div>
        <Link
          href="/upload/pod_demo_lr08412"
          onClick={() => setMobileMenuOpen(false)}
          className="group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-slate-400 transition-all hover:bg-slate-800/70 hover:text-slate-100"
        >
          <span className="flex items-center gap-3">
            <IconSmartphone className="h-4 w-4 text-slate-500 group-hover:text-emerald-400" />
            Driver Upload Preview
          </span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
            Mobile
          </span>
        </Link>
      </nav>

      {/* Footer User Card + Sign Out */}
      <div className="border-t border-slate-800/80 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
            {getInitials(session.user_name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{session.user_name}</div>
            <div className="truncate text-xs text-slate-400">{formatRole(session.role)}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-rose-400"
            title="Sign out or switch organization"
            aria-label="Sign out"
          >
            <IconLogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:fixed lg:inset-y-0 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Sticky Top Command Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <IconMenu className="h-5 w-5" />
            </button>

            <form onSubmit={handleQuickSearch} className="relative hidden w-full max-w-md sm:block">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search LR number, invoice, vehicle, or customer..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/80 py-2 pl-9 pr-14 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 md:inline-block">
                Enter
              </kbd>
            </form>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Live vs Demo API pill */}
            <div
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset sm:inline-flex ${
                effectiveSource === "live"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                  : "bg-slate-100 text-slate-600 ring-slate-300/60"
              }`}
              title={
                effectiveSource === "live"
                  ? "Authenticated against FastAPI backend"
                  : "Interactive multi-tenant preview mode"
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  effectiveSource === "live" ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {effectiveSource === "live" ? "Live API" : "Interactive Preview"}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((prev) => !prev)}
                className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                aria-label="Recent POD activity"
              >
                <IconBell className="h-4 w-4" />
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-elevated">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Recent Activity
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-2 space-y-2.5 text-xs">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <p className="font-medium text-slate-900">POD uploaded for LR-BLR-08412</p>
                      <p className="mt-0.5 text-slate-500">OCR 96% exact match • 14m ago</p>
                    </div>
                    <div className="rounded-lg bg-amber-50/70 p-2.5">
                      <p className="font-medium text-amber-900">Duplicate SHA-256 flagged</p>
                      <p className="mt-0.5 text-amber-700">LR-PUN-02914 needs office check • 2h ago</p>
                    </div>
                    <div className="rounded-lg bg-rose-50/70 p-2.5">
                      <p className="font-medium text-rose-900">LR-BLR-08409 overdue (74h)</p>
                      <p className="mt-0.5 text-rose-700">Deccan Pharma • Reminder ready</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/shipments?import=1"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              <IconUpload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Import Excel</span>
            </Link>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {(title || headerActions) && (
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                {title && (
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
                )}
                {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
              </div>
              {headerActions && (
                <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>
              )}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
