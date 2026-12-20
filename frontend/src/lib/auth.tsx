"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { API_BASE, extractApiErrorMessage } from "./api";

export interface AuthSession {
  access_token: string;
  organization_id: string;
  organization_name: string;
  branch_name: string;
  user_id: string;
  user_name: string;
  email: string;
  role: string;
  source: "live" | "demo";
}

export interface DemoAccount {
  organization_id: string;
  organization_name: string;
  branch_name: string;
  user_id: string;
  user_name: string;
  email: string;
  password: string;
  role: string;
  role_label: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    organization_id: "org_apex_freight",
    organization_name: "Apex Freight Logistics",
    branch_name: "Bengaluru Hub • 3 Branches",
    user_id: "usr_apex_owner",
    user_name: "Arjun Mehta",
    email: "owner@apexfreight.in",
    password: "password123",
    role: "owner",
    role_label: "Owner",
  },
  {
    organization_id: "org_vanguard_cargo",
    organization_name: "Vanguard Cargo Lines",
    branch_name: "Pune Hub • 2 Branches",
    user_id: "usr_vanguard_mgr",
    user_name: "Sneha Deshmukh",
    email: "ops@vanguardcargo.in",
    password: "password123",
    role: "manager",
    role_label: "Operations Manager",
  },
  {
    organization_id: "org_deccan_express",
    organization_name: "Deccan Express Transport",
    branch_name: "Chennai Hub • 4 Branches",
    user_id: "usr_deccan_doc",
    user_name: "Karthik Sundaram",
    email: "docs@deccanexpress.in",
    password: "password123",
    role: "documentation_executive",
    role_label: "Documentation Executive",
  },
];

const SESSION_KEY = "podflow_session_v1";
const CUSTOM_ORGS_KEY = "podflow_demo_orgs_v1";

interface AuthContextValue {
  session: AuthSession | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerOrganization: (payload: {
    organization_name: string;
    branch_name: string;
    name: string;
    email: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadCustomDemoAccounts(): DemoAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_ORGS_KEY);
    return raw ? (JSON.parse(raw) as DemoAccount[]) : [];
  } catch {
    return [];
  }
}

export function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed.access_token || null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (raw) {
        setSession(JSON.parse(raw) as AuthSession);
      }
    } catch {
      // Ignore corrupted localStorage
    } finally {
      setReady(true);
    }
    // Silent non-blocking warmup ping for Render free-tier cold starts
    const healthUrl = `${API_BASE.replace(/\/api\/v1\/?$/, "")}/health`;
    fetch(healthUrl, { method: "GET" }).catch(() => {});
  }, []);

  function persistSession(next: AuthSession) {
    setSession(next);
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(next));
  }

  async function login(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const normalizedId = email.trim().toLowerCase();
    if (!normalizedId || !password) {
      return { ok: false, error: "Please enter both your User ID / Email and password." };
    }

    // 1. Attempt live FastAPI backend authentication first
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedId, password }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          access_token: string;
          organization_id: string;
          organization_name?: string;
          user_id?: string;
          user_name?: string;
          email?: string;
          role: string;
        };
        persistSession({
          access_token: data.access_token,
          organization_id: data.organization_id,
          organization_name: data.organization_name ?? "PODFlow Organization",
          branch_name: "Connected Workspace",
          user_id: data.user_id ?? normalizedId,
          user_name: data.user_name ?? normalizedId.split("@")[0],
          email: data.email ?? normalizedId,
          role: data.role,
          source: "live",
        });
        return { ok: true };
      }

      if (res.status === 401 || res.status === 403 || res.status === 422 || res.status === 429) {
        const errBody = await res.json().catch(() => null);
        return {
          ok: false,
          error: extractApiErrorMessage(errBody, "Invalid user ID or password."),
        };
      }
    } catch {
      // Backend offline — fall through to multi-organization local preview auth
    }

    // 2. Interactive multi-organization preview login when backend is offline
    const allAccounts = [...DEMO_ACCOUNTS, ...loadCustomDemoAccounts()];
    const matched = allAccounts.find(
      (acc) => acc.email.toLowerCase() === normalizedId && acc.password === password
    );

    if (!matched) {
      return {
        ok: false,
        error:
          "Invalid ID or password. Use one of the organization demo accounts below or create a new organization.",
      };
    }

    persistSession({
      access_token: `demo_jwt_${matched.organization_id}_${Date.now()}`,
      organization_id: matched.organization_id,
      organization_name: matched.organization_name,
      branch_name: matched.branch_name,
      user_id: matched.user_id,
      user_name: matched.user_name,
      email: matched.email,
      role: matched.role,
      source: "demo",
    });
    return { ok: true };
  }

  async function registerOrganization(payload: {
    organization_name: string;
    branch_name: string;
    name: string;
    email: string;
    password: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const normalizedId = payload.email.trim().toLowerCase();
    if (payload.password.length < 6) {
      return { ok: false, error: "Password must be at least 6 characters." };
    }

    // 1. Try live FastAPI registration
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      const res = await fetch(`${API_BASE}/auth/register-organization`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, email: normalizedId }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          access_token: string;
          organization_id: string;
          organization_name: string;
          user_id: string;
          user_name: string;
          email: string;
          role: string;
        };
        persistSession({
          access_token: data.access_token,
          organization_id: data.organization_id,
          organization_name: data.organization_name,
          branch_name: payload.branch_name || "Head Office",
          user_id: data.user_id,
          user_name: data.user_name,
          email: data.email,
          role: data.role,
          source: "live",
        });
        return { ok: true };
      }

      if (res.status === 409 || res.status === 400 || res.status === 422 || res.status === 429) {
        const errBody = await res.json().catch(() => null);
        return {
          ok: false,
          error: extractApiErrorMessage(errBody, "Could not create organization."),
        };
      }
    } catch {
      // Backend offline — register in local preview storage
    }

    const custom = loadCustomDemoAccounts();
    const exists = [...DEMO_ACCOUNTS, ...custom].some(
      (a) => a.email.toLowerCase() === normalizedId
    );
    if (exists) {
      return { ok: false, error: "This User ID / Email is already registered." };
    }

    const orgId = `org_${Date.now().toString(36)}`;
    const newAccount: DemoAccount = {
      organization_id: orgId,
      organization_name: payload.organization_name.trim(),
      branch_name: payload.branch_name.trim() || "Head Office",
      user_id: `usr_${Date.now().toString(36)}`,
      user_name: payload.name.trim(),
      email: normalizedId,
      password: payload.password,
      role: "owner",
      role_label: "Owner",
    };

    window.localStorage.setItem(CUSTOM_ORGS_KEY, JSON.stringify([newAccount, ...custom]));

    persistSession({
      access_token: `demo_jwt_${orgId}_${Date.now()}`,
      organization_id: newAccount.organization_id,
      organization_name: newAccount.organization_name,
      branch_name: newAccount.branch_name,
      user_id: newAccount.user_id,
      user_name: newAccount.user_name,
      email: newAccount.email,
      role: newAccount.role,
      source: "demo",
    });
    return { ok: true };
  }

  function logout() {
    setSession(null);
    window.localStorage.removeItem(SESSION_KEY);
  }

  return (
    <AuthContext.Provider value={{ session, ready, login, registerOrganization, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
