"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { IconShieldCheck, IconUsers } from "@/components/Icons";
import { StatusBadge } from "@/components/StatusBadge";
import { ToastStack, type ToastMessage } from "@/components/Toast";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "inactive";
}

const ROLE_OPTIONS = [
  { value: "manager", label: "Operations Manager", desc: "Import Excel, assign drivers, approve PODs, manage team" },
  { value: "documentation_executive", label: "Documentation Executive", desc: "Review POD queue, approve/reject, generate customer packs" },
  { value: "readonly_reviewer", label: "Read-Only Reviewer", desc: "View dashboard, shipments, and audit logs only" },
];

export default function TeamPage() {
  const { session } = useAuth();
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [dataSource, setDataSource] = useState<"live" | "demo">("demo");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("documentation_executive");
  const [saving, setSaving] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    apiFetch<TeamUser[]>("/users")
      .then((list) => {
        if (!active) return;
        setUsers(list);
        setDataSource("live");
      })
      .catch(() => {
        if (!active) return;
        setUsers([
          {
            id: session?.user_id ?? "u1",
            name: session?.user_name ?? "Arjun Mehta",
            email: session?.email ?? "owner@apexfreight.in",
            role: session?.role ?? "owner",
            status: "active",
          },
          {
            id: "u2",
            name: "Priya Nair",
            email: "dispatch@apexfreight.in",
            role: "manager",
            status: "active",
          },
          {
            id: "u3",
            name: "Rohan Kulkarni",
            email: "docs@apexfreight.in",
            role: "documentation_executive",
            status: "active",
          },
        ]);
        setDataSource("demo");
      });
    return () => {
      active = false;
    };
  }, [session]);

  function pushToast(title: string, description?: string, tone: ToastMessage["tone"] = "success") {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiFetch<TeamUser>("/users", {
        method: "POST",
        body: JSON.stringify({ name, email, password, role }),
      });
      setUsers((prev) => [...prev, created]);
      pushToast("Staff account created", `${created.name} can now sign in with ${created.email}.`);
      setName("");
      setEmail("");
      setPassword("");
    } catch (err) {
      if (err instanceof ApiError || dataSource === "live") {
        const msg = err instanceof ApiError ? err.detail : "Could not create staff account.";
        pushToast("Could not create staff account", msg, "warning");
        return;
      }
      const demoUser: TeamUser = {
        id: `usr_${Date.now().toString(36)}`,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        status: "active",
      };
      setUsers((prev) => [...prev, demoUser]);
      pushToast(
        "Staff account added (Preview Mode)",
        `${demoUser.name} added to ${session?.organization_name ?? "your organization"}.`
      );
      setName("");
      setEmail("");
      setPassword("");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(target: TeamUser) {
    const nextStatus = target.status === "active" ? "inactive" : "active";
    try {
      await apiFetch(`/users/${target.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
    } catch (err) {
      if (err instanceof ApiError || dataSource === "live") {
        const msg = err instanceof ApiError ? err.detail : "Could not update account status.";
        pushToast("Status update blocked", msg, "warning");
        return;
      }
    }
    setUsers((prev) =>
      prev.map((u) => (u.id === target.id ? { ...u, status: nextStatus } : u))
    );
    pushToast(
      `Account ${nextStatus === "active" ? "reactivated" : "deactivated"}`,
      `${target.name} (${target.email}) is now ${nextStatus}.`,
      "info"
    );
  }

  const canManage = session?.role === "owner" || session?.role === "manager";

  return (
    <AppShell
      title="Team & Role Access"
      subtitle={`Manage staff accounts and role permissions inside ${session?.organization_name ?? "your organization"}.`}
      dataSource={dataSource}
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Team Directory */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div className="flex items-center gap-2">
              <IconUsers className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Organization Members ({users.length})
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <IconShieldCheck className="h-3.5 w-3.5" />
              Tenant Scoped
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {users.map((member) => {
              const isSelf = member.email === session?.email;
              return (
                <div
                  key={member.id}
                  className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{member.name}</span>
                      {isSelf && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          You
                        </span>
                      )}
                      <StatusBadge
                        value={member.status === "active" ? "verified" : "rejected"}
                        size="xs"
                      />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">
                      {member.email} • <span className="font-sans capitalize">{member.role.replaceAll("_", " ")}</span>
                    </p>
                  </div>

                  {canManage && !isSelf && !(member.role === "owner" && session?.role !== "owner") && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(member)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      {member.status === "active" ? "Deactivate" : "Reactivate"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Add Staff Member Form */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card xl:col-span-5">
          <h2 className="text-base font-semibold text-slate-900">Add Team Member</h2>
          <p className="mt-1 text-xs text-slate-500">
            Provision a login ID & password for dispatchers, documentation executives, or auditors.
          </p>

          {!canManage ? (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
              Only an Organization Owner or Operations Manager can create new staff accounts.
            </div>
          ) : (
            <form onSubmit={handleCreateUser} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Suresh Verma"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Login ID / Work Email
                </label>
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="suresh@company.in"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Initial Password (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Set temporary password"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  {ROLE_OPTIONS.find((r) => r.value === role)?.desc}
                </p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? "Creating Account..." : "Create Staff Login"}
              </button>
            </form>
          )}
        </section>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </AppShell>
  );
}
