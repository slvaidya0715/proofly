"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import {
  IconArrowRight,
  IconBuilding,
  IconCheckCircle,
  IconEye,
  IconEyeOff,
  IconLock,
  IconShieldCheck,
  IconSmartphone,
} from "@/components/Icons";
import { DEMO_ACCOUNTS, useAuth, type DemoAccount } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const { session, ready, login, registerOrganization } = useAuth();

  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("owner@apexfreight.in");
  const [password, setPassword] = useState("password123");
  const [showPassword, setShowPassword] = useState(false);

  // Registration fields
  const [orgName, setOrgName] = useState("");
  const [branchName, setBranchName] = useState("Head Office");
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ready && session) {
      router.replace("/");
    }
  }, [ready, session, router]);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await login(email, password);
    setSubmitting(false);
    if (res.ok) {
      const next =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next") || "/"
          : "/";
      router.push(next);
    } else {
      setError(res.error ?? "Sign in failed.");
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await registerOrganization({
      organization_name: orgName,
      branch_name: branchName,
      name: fullName,
      email: regEmail,
      password: regPassword,
    });
    setSubmitting(false);
    if (res.ok) {
      router.push("/");
    } else {
      setError(res.error ?? "Could not create organization.");
    }
  }

  async function quickLogin(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    setSubmitting(true);
    setError(null);
    const res = await login(account.email, account.password);
    setSubmitting(false);
    if (res.ok) {
      router.push("/");
    } else {
      setError(res.error ?? "Sign in failed.");
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 bg-slate-50 lg:grid-cols-12">
      {/* Left Brand Showcase Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0B1120] p-10 text-white lg:col-span-6 lg:flex xl:col-span-7 xl:p-14">
        {/* Subtle geometric glow */}
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-0 h-96 w-96 rounded-full bg-sky-500/15 blur-3xl" />

        {/* Logo */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-lg">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M5 12h14M13 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <span className="text-xl font-bold tracking-tight">PODFlow</span>
            <p className="text-[11px] font-medium uppercase tracking-widest text-slate-400">
              Multi-Tenant POD Operations Cloud
            </p>
          </div>
        </div>

        {/* Hero Copy & Live Snapshot Card */}
        <div className="relative z-10 my-auto max-w-xl py-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <IconShieldCheck className="h-3.5 w-3.5" />
            Strict Organization-Level Isolation
          </div>

          <h1 className="mt-5 text-4xl font-bold leading-tight tracking-tight text-white xl:text-[42px]">
            Collect, verify, and bill every Proof of Delivery without chasing WhatsApp chats.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Each transport company gets an isolated multi-branch workspace with role-based access,
            no-login driver upload links, deterministic OCR matching, and 1-click customer billing packs.
          </p>

          {/* Mini Operations Preview Card */}
          <div className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 backdrop-blur-sm">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="text-xs font-semibold text-slate-200">
                Live Reconciliation Health
              </span>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                96% OCR Auto-Match
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-950/70 p-3">
                <p className="text-[11px] text-slate-400">Collection Delay</p>
                <p className="mt-1 font-mono text-lg font-bold text-white">1.5 Days</p>
                <p className="text-[10px] text-emerald-400">↓ from 9 days</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 p-3">
                <p className="text-[11px] text-slate-400">Duplicate Check</p>
                <p className="mt-1 font-mono text-lg font-bold text-white">SHA-256</p>
                <p className="text-[10px] text-sky-400">Automatic on upload</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 p-3">
                <p className="text-[11px] text-slate-400">Driver App</p>
                <p className="mt-1 font-mono text-lg font-bold text-white">Zero</p>
                <p className="text-[10px] text-indigo-300">48h browser link</p>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <IconCheckCircle className="h-4 w-4 text-emerald-400" />
              Separate Delivery & POD lifecycles
            </div>
            <div className="flex items-center gap-2">
              <IconCheckCircle className="h-4 w-4 text-emerald-400" />
              Role-based office permissions
            </div>
          </div>
        </div>

        {/* Bottom Driver Portal Shortcut */}
        <div className="relative z-10 flex items-center justify-between border-t border-slate-800/80 pt-5 text-xs text-slate-400">
          <span>© 2026 PODFlow Logistics Cloud</span>
          <Link
            href="/upload/pod_demo_lr08412"
            className="inline-flex items-center gap-1.5 font-medium text-slate-300 transition hover:text-white"
          >
            <IconSmartphone className="h-3.5 w-3.5 text-emerald-400" />
            Drivers don&apos;t need a login — Preview Driver Link →
          </Link>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex flex-col justify-center px-5 py-10 sm:px-10 lg:col-span-6 xl:col-span-5">
        <div className="mx-auto w-full max-w-md">
          {/* Mobile Brand Header */}
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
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
              <div className="text-lg font-bold tracking-tight text-slate-900">PODFlow</div>
              <div className="text-[11px] text-slate-500">Multi-Organization POD Console</div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/90 bg-white p-7 shadow-elevated sm:p-8">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === "signin"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === "register"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                New Organization
              </button>
            </div>

            {mode === "signin" ? (
              <>
                <div className="mt-6">
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                    Welcome back
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Sign in with your organization User ID and password.
                  </p>
                </div>

                <form onSubmit={handleSignIn} className="mt-6 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      User ID / Work Email
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@company.in"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        Password
                      </label>
                      <span className="text-[11px] text-slate-400">Tenant-scoped session</span>
                    </div>
                    <div className="relative mt-1.5">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <IconEyeOff className="h-4 w-4" />
                        ) : (
                          <IconEye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <IconLock className="h-4 w-4" />
                    {submitting ? "Signing in..." : "Sign In to Workspace"}
                  </button>
                </form>

                {/* Multi-Organization Instant Switcher for Demo / Testing */}
                <div className="mt-7 border-t border-slate-100 pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Quick-Access Organizations
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      pass: password123
                    </span>
                  </div>

                  <div className="mt-3 space-y-2">
                    {DEMO_ACCOUNTS.map((acc) => (
                      <button
                        key={acc.organization_id}
                        type="button"
                        onClick={() => quickLogin(acc)}
                        className="group flex w-full items-center justify-between rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <IconBuilding className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                            <span className="truncate text-xs font-semibold text-slate-900">
                              {acc.organization_name}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                            {acc.email} • {acc.role_label}
                          </p>
                        </div>
                        <IconArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="mt-6">
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                    Create organization
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Provision an isolated workspace for your transport company in seconds.
                  </p>
                </div>

                <form onSubmit={handleRegister} className="mt-6 space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Organization Name
                      </label>
                      <input
                        type="text"
                        required
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder="e.g. Bharat Roadlines"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Primary Hub / Branch
                      </label>
                      <input
                        type="text"
                        required
                        value={branchName}
                        onChange={(e) => setBranchName(e.target.value)}
                        placeholder="e.g. Bengaluru Hub"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Admin Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Login ID / Work Email
                    </label>
                    <input
                      type="text"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="admin@bharatroadlines.in"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Password (min 6 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Create a secure password"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <IconBuilding className="h-4 w-4" />
                    {submitting ? "Creating workspace..." : "Create Organization & Launch"}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
