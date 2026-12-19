// B3 — small shared form pieces for the batch B3 screens. Nothing here asks a person for an id.
import { useId, type ReactNode } from "react";
import type { Tone } from "./ui56";

export type Opt = { id: string; label: string };

/** A labelled drop-down. `blank` adds a first, empty choice with that text. */
export function SelectField({
  label,
  value,
  onChange,
  options,
  blank,
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Opt[];
  blank?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <select
        id={id}
        className="input mt-1 min-h-[44px] w-full"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function NumberBox({
  label,
  value,
  onChange,
  hint,
  min = 0,
  max,
  step = 1,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        type="number"
        inputMode="decimal"
        className="input mt-1 min-h-[44px] w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function DateBox({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        type="date"
        className="input mt-1 min-h-[44px] w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Primary action button that explains why it is disabled. */
export function ActionButton({
  children,
  onClick,
  disabled,
  why,
  kind = "primary",
  busy,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  why?: string;
  kind?: "primary" | "plain" | "warn";
  busy?: boolean;
}) {
  const cls =
    kind === "primary"
      ? "bg-navy text-white"
      : kind === "warn"
        ? "border border-gold"
        : "border border-navy text-navy";
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={disabled || busy}
        onClick={onClick}
        className={`min-h-[44px] px-3 text-sm disabled:opacity-50 ${cls}`}
      >
        {busy ? "Working…" : children}
      </button>
      {disabled && why && <span className="mt-1 text-xs text-ink/60">{why}</span>}
    </span>
  );
}

export const tone = (s: string): Tone =>
  [
    "approved",
    "resolved",
    "applied",
    "published",
    "acknowledged",
    "handled_manually",
    "open_ok",
    "good",
    "green",
    "met",
    "complete",
    "completed",
    "released",
    "accepted",
    "sent",
    "delivered",
    "done",
  ].includes(s)
    ? "ok"
    : [
          "failed",
          "critical",
          "overdue",
          "rejected",
          "breach",
          "red",
          "late",
          "blocked",
          "bounced",
          "high",
          "escalated",
        ].includes(s)
      ? "danger"
      : [
            "pending",
            "in_review",
            "due_soon",
            "open",
            "amber",
            "medium",
            "draft",
            "partial",
            "queued",
            "approaching",
            "at_risk",
          ].includes(s)
        ? "warn"
        : "neutral";

export const toNumberOrNull = (v: string): number | null =>
  v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v);

export function csvLink(base: string, path: string): string {
  return `${base}${path}`;
}

export function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
