"use client";

import { useState, type ReactNode } from "react";

import { LEAD_STATUS_LABELS, statusGroup, type LeadStatus } from "@/lib/crm/status";
import { TEMPERATURE_LABELS, type Temperature } from "@/lib/crm/temperature";

/**
 * Admin design primitives.
 *
 * The admin surface is allowed to be information-dense in a way the report is
 * not, but it uses the same tokens as the rest of the product — no separate
 * palette, no one-off spacing. Everything here is shared by the pipeline, the
 * lead detail view and the forms.
 */

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="card p-4">
      <div className="eyebrow">{label}</div>
      <div className="num mt-1.5 text-2xl font-bold text-ink-900">{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-ink-400">{hint}</div>}
    </div>
  );
}

const GROUP_STYLES: Record<ReturnType<typeof statusGroup>, string> = {
  prospect: "border-ink-200 bg-ink-50 text-ink-600",
  engaged: "border-accent-200 bg-accent-50 text-accent-800",
  customer: "border-signal-positive/30 bg-signal-positive/10 text-signal-positive",
  closed: "border-ink-200 bg-white text-ink-400",
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-lg border px-2 py-1 text-[12px] font-semibold ${GROUP_STYLES[statusGroup(status)]}`}
    >
      {LEAD_STATUS_LABELS[status].en}
    </span>
  );
}

const TEMPERATURE_STYLES: Record<Temperature, string> = {
  cold: "border-ink-200 bg-white text-ink-400",
  warm: "border-signal-medium/40 bg-signal-medium/10 text-signal-medium",
  hot: "border-signal-high/40 bg-signal-high/10 text-signal-high",
  converted: "border-signal-positive/30 bg-signal-positive/10 text-signal-positive",
};

export function TemperatureBadge({
  temperature,
  score,
}: {
  temperature: Temperature;
  score?: number;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[12px] font-semibold uppercase tracking-[0.06em] ${TEMPERATURE_STYLES[temperature]}`}
    >
      {TEMPERATURE_LABELS[temperature].en}
      {score !== undefined && temperature !== "converted" && (
        <span className="num opacity-60">{score}</span>
      )}
    </span>
  );
}

export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-bold text-ink-900">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  name,
  defaultValue,
  type = "text",
  placeholder,
  required,
  hint,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-ink-700">{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        className="field mt-1.5 !py-2.5 !text-[14px]"
      />
      {hint && <span className="mt-1 block text-[12px] text-ink-400">{hint}</span>}
    </label>
  );
}

export function TextArea({
  label,
  name,
  defaultValue,
  rows = 4,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  rows?: number;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-ink-700">{label}</span>
      <textarea
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="field mt-1.5 !py-2.5 !text-[14px]"
      />
      {hint && <span className="mt-1 block text-[12px] text-ink-400">{hint}</span>}
    </label>
  );
}

/** Inline result banner for a server action. */
export function ActionMessage({
  state,
}: {
  state: { ok: boolean; message?: string } | null;
}) {
  if (!state?.message) return null;
  return (
    <p
      role="status"
      className={`mt-3 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${
        state.ok
          ? "border-signal-positive/30 bg-signal-positive/5 text-ink-700"
          : "border-signal-critical/30 bg-signal-critical/5 text-ink-700"
      }`}
    >
      {state.message}
    </p>
  );
}

/**
 * A button that runs a server action and reports what happened.
 *
 * Disabled while in flight — several of these actions send email, and a
 * double click that sends a candidate two identical messages is exactly the
 * kind of small failure that reads as unprofessional.
 */
export function ActionButton({
  label,
  pendingLabel,
  onRun,
  variant = "secondary",
  confirm,
}: {
  label: string;
  pendingLabel?: string;
  onRun: () => Promise<{ ok: boolean; message?: string }>;
  variant?: "primary" | "secondary" | "ghost";
  confirm?: string;
}) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<{ ok: boolean; message?: string } | null>(
    null,
  );

  const run = async () => {
    if (pending) return;
    if (confirm && !window.confirm(confirm)) return;
    setPending(true);
    setState(null);
    try {
      setState(await onRun());
    } catch {
      setState({ ok: false, message: "Something went wrong." });
    } finally {
      setPending(false);
    }
  };

  const className =
    variant === "primary"
      ? "btn-primary"
      : variant === "ghost"
        ? "btn-ghost"
        : "btn-secondary";

  return (
    <>
      <button
        type="button"
        onClick={() => void run()}
        disabled={pending}
        className={`${className} !min-h-[38px] !px-3.5 !text-[13px]`}
      >
        {pending ? (pendingLabel ?? "Working…") : label}
      </button>
      <ActionMessage state={state} />
    </>
  );
}
