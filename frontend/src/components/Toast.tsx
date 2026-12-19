"use client";

import React from "react";
import { IconCheckCircle, IconX } from "./Icons";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: "success" | "info" | "warning";
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-full max-w-sm flex-col gap-2.5">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-900 px-4 py-3 text-white shadow-elevated transition-all"
        >
          <IconCheckCircle
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              toast.tone === "warning"
                ? "text-amber-400"
                : toast.tone === "info"
                  ? "text-sky-400"
                  : "text-emerald-400"
            }`}
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-tight">{toast.title}</p>
            {toast.description && (
              <p className="mt-1 text-xs leading-snug text-slate-300">{toast.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="rounded-md p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Dismiss notification"
          >
            <IconX className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
