import React from "react";

interface BadgeConfig {
  label: string;
  bg: string;
  text: string;
  dot: string;
  ring: string;
}

const STYLES: Record<string, BadgeConfig> = {
  // POD Statuses
  verified: {
    label: "Verified",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    ring: "ring-emerald-600/20",
  },
  submitted: {
    label: "Submitted",
    bg: "bg-sky-50",
    text: "text-sky-700",
    dot: "bg-sky-500",
    ring: "ring-sky-600/20",
  },
  uploaded_review_needed: {
    label: "Needs Review",
    bg: "bg-amber-50",
    text: "text-amber-700",
    dot: "bg-amber-500",
    ring: "ring-amber-600/20",
  },
  pending: {
    label: "Pending POD",
    bg: "bg-slate-100",
    text: "text-slate-700",
    dot: "bg-slate-400",
    ring: "ring-slate-500/20",
  },
  rejected: {
    label: "Rejected",
    bg: "bg-rose-50",
    text: "text-rose-700",
    dot: "bg-rose-500",
    ring: "ring-rose-600/20",
  },
  not_required: {
    label: "Not Required",
    bg: "bg-slate-50",
    text: "text-slate-500",
    dot: "bg-slate-300",
    ring: "ring-slate-400/20",
  },

  // Delivery Statuses
  delivered: {
    label: "Delivered",
    bg: "bg-emerald-50/70",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    ring: "ring-emerald-600/15",
  },
  assigned: {
    label: "In Transit",
    bg: "bg-indigo-50",
    text: "text-indigo-700",
    dot: "bg-indigo-500",
    ring: "ring-indigo-600/20",
  },
  created: {
    label: "Created",
    bg: "bg-slate-100",
    text: "text-slate-600",
    dot: "bg-slate-400",
    ring: "ring-slate-500/15",
  },
  exception: {
    label: "Exception",
    bg: "bg-rose-50",
    text: "text-rose-700",
    dot: "bg-rose-500",
    ring: "ring-rose-600/20",
  },

  // Physical POD statuses
  received_at_ho: {
    label: "Physical @ HO",
    bg: "bg-teal-50",
    text: "text-teal-700",
    dot: "bg-teal-500",
    ring: "ring-teal-600/20",
  },
  in_transit: {
    label: "Courier In Transit",
    bg: "bg-indigo-50",
    text: "text-indigo-700",
    dot: "bg-indigo-500",
    ring: "ring-indigo-600/20",
  },
  pending_courier: {
    label: "Physical Pending",
    bg: "bg-orange-50",
    text: "text-orange-700",
    dot: "bg-orange-400",
    ring: "ring-orange-600/20",
  },

  // Match / Export statuses
  exact: {
    label: "Exact Match",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    ring: "ring-emerald-600/20",
  },
  fuzzy: {
    label: "Fuzzy Match",
    bg: "bg-amber-50",
    text: "text-amber-700",
    dot: "bg-amber-500",
    ring: "ring-amber-600/20",
  },
  mismatch: {
    label: "Mismatch",
    bg: "bg-rose-50",
    text: "text-rose-700",
    dot: "bg-rose-500",
    ring: "ring-rose-600/20",
  },
  ready: {
    label: "Pack Ready",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    ring: "ring-emerald-600/20",
  },
};

export function StatusBadge({
  value,
  size = "sm",
  showDot = true,
}: {
  value: string;
  size?: "xs" | "sm";
  showDot?: boolean;
}) {
  const cfg = STYLES[value] ?? {
    label: value.replaceAll("_", " "),
    bg: "bg-slate-100",
    text: "text-slate-700",
    dot: "bg-slate-400",
    ring: "ring-slate-500/20",
  };

  const sizeClass =
    size === "xs"
      ? "px-2 py-0.5 text-[11px] gap-1.5"
      : "px-2.5 py-1 text-xs gap-1.5";

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full font-medium ring-1 ring-inset ${sizeClass} ${cfg.bg} ${cfg.text} ${cfg.ring}`}
    >
      {showDot && <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />}
      {cfg.label}
    </span>
  );
}
