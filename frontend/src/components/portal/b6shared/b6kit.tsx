// B6 — small helpers shared by the batch B6 screens (survey, messaging, consent, retention, alumni, employer).
import { useState, type ReactNode } from "react";
import { Notice, useAction } from "../ui51";
import { ActionButton } from "../b3shared";
import { Card } from "../ui56";

/** One mutation with its own message line. `done` runs after a successful call. */
export function useDo(done?: () => void) {
  const a = useAction(done);
  return { ...a, view: <Notice msg={a.msg} err={a.err} /> };
}
export const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
export const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
export const dateOnly = (v: string) => (v ? new Date(`${v}T12:00:00`).toISOString() : "");
export const inputDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
export const clip = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A list of ticked choices with a label each. */
export function Ticks({
  label,
  options,
  value,
  onChange,
  hint,
}: {
  label: string;
  options: { id: string; label: string; hint?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  hint?: string;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 grid gap-1 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.id} className="flex min-h-[36px] items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={value.includes(o.id)}
              onChange={() => onChange(toggle(value, o.id))}
            />
            <span>
              {o.label}
              {o.hint && <span className="block text-xs text-ink/60">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A reason box plus a button, used for decisions that must be explained. */
export function ReasonAction({
  label,
  min = 15,
  placeholder,
  onGo,
  busy,
  kind = "warn",
}: {
  label: string;
  min?: number;
  placeholder?: string;
  onGo: (reason: string) => void;
  busy?: boolean;
  kind?: "primary" | "plain" | "warn";
}) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState("");
  if (!open)
    return (
      <button
        type="button"
        className="min-h-[44px] text-sm underline"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
    );
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">
        {label}
        <textarea
          className="input mt-1 w-full"
          rows={2}
          value={t}
          placeholder={placeholder}
          onChange={(e) => setT(e.target.value)}
        />
      </label>
      <div className="flex items-center gap-3">
        <ActionButton
          kind={kind}
          busy={busy}
          disabled={t.trim().length < min}
          why={`At least ${min} characters.`}
          onClick={() => {
            onGo(t.trim());
            setT("");
            setOpen(false);
          }}
        >
          {label}
        </ActionButton>
        <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-ink/55">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
export function Facts({ children }: { children: ReactNode }) {
  return <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</dl>;
}

/** A bordered row for a record with a title, badges and actions. */
export function Item({
  title,
  sub,
  badges,
  children,
  actions,
}: {
  title: ReactNode;
  sub?: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          {sub && <p className="text-xs text-ink/60">{sub}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{badges}</div>
      </div>
      {children && <div className="mt-2 space-y-2 text-sm">{children}</div>}
      {actions && <div className="mt-3 flex flex-wrap items-center gap-3">{actions}</div>}
    </Card>
  );
}
export function Horizontal({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-48 shrink-0 truncate">{label}</span>
      <div className="h-3 flex-1 bg-line" role="img" aria-label={`${label}: ${pct} percent`}>
        <div className="h-3 bg-navy" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
      <span className="w-12 text-right tabular-nums">{pct}%</span>
    </div>
  );
}

/** Rates each factor from 0 to 3 with a plain drop-down. */
export function FactorPicker({
  factors,
  value,
  onChange,
}: {
  factors: { id: string; label: string; hint?: string }[];
  value: Record<string, number>;
  onChange: (v: Record<string, number>) => void;
}) {
  const names = ["0 — none", "1 — some", "2 — considerable", "3 — high"];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {factors.map((f) => (
        <label key={f.id} className="block text-sm font-medium">
          {f.label}
          {f.hint && <span className="block text-xs font-normal text-ink/60">{f.hint}</span>}
          <select
            className="input mt-1 min-h-[44px] w-full"
            value={value[f.id] ?? 0}
            onChange={(e) => onChange({ ...value, [f.id]: Number(e.target.value) })}
          >
            {names.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
export const levelTone = (l: string) =>
  (l === "very_high" || l === "high" ? "danger" : l === "medium" ? "warn" : "ok") as
    | "danger"
    | "warn"
    | "ok";
export const emptyFactors = (fs: { id: string }[]) =>
  Object.fromEntries(fs.map((f) => [f.id, 0])) as Record<string, number>;
