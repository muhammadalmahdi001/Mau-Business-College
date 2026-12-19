// B9 — small form pieces shared by the B9 desks. Labelled, 44px targets, no ids typed by hand.
import { useId, type ReactNode } from "react";

export function TextBox({
  label,
  value,
  onChange,
  hint,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  type?: string;
  placeholder?: string;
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
        type={type}
        className="input mt-1 min-h-[44px] w-full"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
export function TextArea({
  label,
  value,
  onChange,
  hint,
  rows = 4,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  rows?: number;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <textarea
        id={id}
        rows={rows}
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
export function Pill({
  text,
  tone = "neutral",
}: {
  text: string;
  tone?: "ok" | "warn" | "danger" | "neutral";
}) {
  const c =
    tone === "ok"
      ? "bg-forest/10 text-forest"
      : tone === "warn"
        ? "bg-gold/20 text-ink"
        : tone === "danger"
          ? "bg-red-100 text-red-800"
          : "bg-ink/10 text-ink";
  return <span className={`inline-block px-2 py-0.5 text-xs ${c}`}>{text}</span>;
}
export const statusTone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  ["approved", "completed", "verified", "accepted", "done", "held", "active", "employed"].includes(
    s,
  )
    ? "ok"
    : ["rejected", "revoked", "reopened", "cancelled", "expired", "dropped"].includes(s)
      ? "danger"
      : [
            "open",
            "needs_info",
            "requested",
            "provided",
            "addressed",
            "identified",
            "planned",
            "in_progress",
            "not started",
          ].includes(s)
        ? "warn"
        : "neutral";
export function Box({ children }: { children: ReactNode }) {
  return <div className="space-y-3 border border-line bg-white p-4">{children}</div>;
}
export const toDayIso = (v: string) => (v ? new Date(`${v}T12:00:00`).toISOString() : null);
export const toLocalIso = (v: string) => (v ? new Date(v).toISOString() : "");
export function Why({ children }: { children: ReactNode }) {
  return <p className="text-xs text-ink/60">{children}</p>;
}
