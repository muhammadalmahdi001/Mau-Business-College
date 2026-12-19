// A56 — shared pieces for the A56 hand-built LMS screens (feedback, portfolio, competency, library, offline, paths, AI, integrity, live).
// Builds on ui51 (useGet, Loaded, Tabs, useAction, Row) and ui52 (Records, Pick). Nothing here asks a person for an id or for JSON.
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Badge } from "./Primitives";
import { apiFetch } from "../../lib/api";
import { Pick, type Opt } from "./ui52";
import { useGet } from "./ui51";

export type Tone = "ok" | "warn" | "danger" | "neutral";

/** A small figure with a label, used in rows of three or four across the top of a screen. */
export function Figure({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
}) {
  const colour =
    tone === "danger"
      ? "text-red-700"
      : tone === "warn"
        ? "text-gold-dark"
        : tone === "ok"
          ? "text-forest"
          : "text-ink";
  return (
    <div className="border border-line bg-white p-4">
      <p className="text-xs uppercase tracking-wide text-ink/55">{label}</p>
      <p className={`mt-1 font-display text-2xl ${colour}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink/55">{hint}</p>}
    </div>
  );
}

export function FigureRow({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>;
}

/** A horizontal meter. `value` and `max` are plain numbers; the label is read out by screen readers. */
export function Meter({
  value,
  max = 100,
  label,
  tone = "ok",
}: {
  value: number;
  max?: number;
  label: string;
  tone?: Tone;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const fill =
    tone === "danger"
      ? "bg-red-600"
      : tone === "warn"
        ? "bg-gold"
        : tone === "neutral"
          ? "bg-ink/40"
          : "bg-forest";
  return (
    <div className="w-full">
      <div
        className="h-2 w-full bg-cream"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className={`h-2 ${fill}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Bars for a small set of counted things (a rating spread, tags by use). */
export function BarList({
  items,
  total,
  empty = "Nothing to show yet.",
}: {
  items: { label: string; value: number }[];
  total?: number;
  empty?: string;
}) {
  const max = total ?? Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-sm text-ink/60">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((i) => (
        <li
          key={i.label}
          className="grid grid-cols-[minmax(6rem,12rem)_1fr_2.5rem] items-center gap-2 text-sm"
        >
          <span className="truncate" title={i.label}>
            {i.label}
          </span>
          <Meter value={i.value} max={max} label={`${i.label}: ${i.value}`} tone="neutral" />
          <span className="text-right tabular-nums text-ink/70">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** A pill that a person can switch on and off, used for filters and for tags. */
export function Chip({
  on,
  onClick,
  children,
  count,
}: {
  on?: boolean;
  onClick?: () => void;
  children: ReactNode;
  count?: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-[36px] rounded-full border px-3 py-1 text-sm ${on ? "border-navy bg-navy text-white" : "border-line bg-white text-ink/80 hover:border-navy"}`}
    >
      {children}
      {count !== undefined && (
        <span className={`ml-1 text-xs ${on ? "text-white/80" : "text-ink/50"}`}>{count}</span>
      )}
    </button>
  );
}

/** A heading with an optional right-hand action, for use inside a panel. */
export function SubHead({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h3 className="font-display text-base">{title}</h3>
        {hint && <p className="text-xs text-ink/60">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/** A framed block with a small title. Lighter than PortalSection. */
export function Card({
  title,
  children,
  tone,
  action,
}: {
  title?: string;
  children: ReactNode;
  tone?: Tone;
  action?: ReactNode;
}) {
  const edge =
    tone === "danger"
      ? "border-red-300 bg-red-50/40"
      : tone === "warn"
        ? "border-gold/60 bg-gold/5"
        : tone === "ok"
          ? "border-forest/40 bg-forest/5"
          : "border-line bg-white";
  return (
    <div className={`border p-4 ${edge}`}>
      {(title || action) && (
        <div className="mb-2 flex items-center justify-between gap-2">
          {title && <h4 className="text-sm font-medium">{title}</h4>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

/** A text input with its label, hint and error wired up. */
export function Field({
  label,
  value,
  onChange,
  hint,
  type = "text",
  required,
  max,
  placeholder,
  area,
  rows = 3,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  type?: string;
  required?: boolean;
  max?: number;
  placeholder?: string;
  area?: boolean;
  rows?: number;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {hint && (
        <p id={`${id}-h`} className="text-xs text-ink/60">
          {hint}
        </p>
      )}
      {area ? (
        <textarea
          id={id}
          aria-describedby={hint ? `${id}-h` : undefined}
          className="input mt-1 w-full"
          rows={rows}
          maxLength={max}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          aria-describedby={hint ? `${id}-h` : undefined}
          type={type}
          className="input mt-1 w-full"
          maxLength={max}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {max && area && (
        <p className="text-right text-xs text-ink/50">
          {value.length}/{max}
        </p>
      )}
    </div>
  );
}

/** A checkbox with its label beside it. */
export function Check({
  label,
  checked,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id} className="text-sm">
        {label}
        {hint && <span className="block text-xs text-ink/60">{hint}</span>}
      </label>
    </div>
  );
}

/** One to five, chosen with radio buttons so a keyboard works. */
export function Scale({
  label,
  value,
  onChange,
  low = "Low",
  high = "High",
  max = 5,
  name,
}: {
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  low?: string;
  high?: string;
  max?: number;
  name?: string;
}) {
  const group = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink/60">{low}</span>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <label
            key={n}
            className={`flex h-10 w-10 cursor-pointer items-center justify-center border text-sm ${value === n ? "border-navy bg-navy text-white" : "border-line bg-white hover:border-navy"}`}
          >
            <input
              type="radio"
              className="sr-only"
              name={name ?? group}
              checked={value === n}
              onChange={() => onChange(n)}
            />
            {n}
          </label>
        ))}
        <span className="text-xs text-ink/60">{high}</span>
      </div>
    </fieldset>
  );
}

/** A small list kept in this browser only (for things the server has no "list mine" route for). */
export function useLocalList<T>(key: string): [T[], (next: T[]) => void] {
  const [items, setItems] = useState<T[]>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T[]) : [];
    } catch {
      return [];
    }
  });
  const save = useCallback(
    (next: T[]) => {
      setItems(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage can be blocked; the list still works for this visit */
      }
    },
    [key],
  );
  return [items, save];
}

/** The learner's courses as picker options. */
export function useMyCourseOptions(): { options: Opt[]; busy: boolean } {
  const q = useGet<{ courseId: string; title: string }[]>("/me/courses");
  const options = useMemo(
    () => (q.data ?? []).map((c) => ({ id: c.courseId, label: c.title })),
    [q.data],
  );
  return { options, busy: q.busy };
}

/** The trainer's courses as picker options. */
export function useTrainerCourseOptions(): { options: Opt[]; busy: boolean } {
  const q = useGet<{ id: string; title: string }[]>("/trainer-self/course-options");
  const options = useMemo(
    () => (q.data ?? []).map((c) => ({ id: c.id, label: c.title })),
    [q.data],
  );
  return { options, busy: q.busy };
}

/** A course picker that remembers the first course when there is only a short list. */
export function CourseSelect({
  options,
  value,
  onChange,
  label = "Course",
}: {
  options: Opt[];
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  useEffect(() => {
    if (!value && options.length) onChange(options[0].id);
  }, [options, value, onChange]);
  return (
    <Pick
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      none="Choose a course…"
    />
  );
}

export { downloadFrom } from "../../lib/api";

/** Runs a read or write by hand and keeps its own busy and error state. For buttons that are not part of a form. */
export function useCall<T = unknown>() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [data, setData] = useState<T | null>(null);
  const call = useCallback(
    async (path: string, method = "GET", body?: unknown): Promise<T | null> => {
      setBusy(true);
      setErr("");
      try {
        const out = await apiFetch<T>(path, {
          method,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        setData(out);
        return out;
      } catch (e) {
        setErr((e as Error).message || "That did not work. Try again.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [],
  );
  return { call, busy, err, data, setData };
}

export const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const toneOf = (s?: string | null): Tone => {
  const v = (s ?? "").toLowerCase();
  if (
    /(approved|complete|competent|met|signed|valid|active|open|published|resolved|done|accepted|ok|passed)/.test(
      v,
    )
  )
    return "ok";
  if (/(pending|draft|scheduled|partial|review|progress|due|awaiting|submitted)/.test(v))
    return "warn";
  if (
    /(reject|revoked|failed|overdue|closed|expired|not_|not yet|danger|stale|withdrawn|breach)/.test(
      v,
    )
  )
    return "danger";
  return "neutral";
};
export const StatusPill = ({ status }: { status?: string | null }) =>
  status ? <Badge tone={toneOf(status)}>{status.replace(/[_-]+/g, " ")}</Badge> : null;

/** The date a person typed into a date box, as an ISO string the API accepts. */
export const dateIso = (v: string) => (v ? new Date(`${v}T00:00:00`).toISOString() : "");
export const stamp = (v?: string | null) =>
  v ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
export const dayOnly = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";

/** Wraps list content in a filterable search box. */
export function useFilter<T>(
  rows: T[],
  text: (r: T) => string,
): { query: string; setQuery: (v: string) => void; shown: T[] } {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => text(r).toLowerCase().includes(q)) : rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query]);
  return { query, setQuery, shown };
}

export function SearchBox({
  value,
  onChange,
  label = "Search",
  placeholder = "Type to filter",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="max-w-sm">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        className="input w-full"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** A two-step "are you sure" button that does not need a dialog. */
export function TwoStep({
  label,
  sure = "Yes, do it",
  onYes,
  danger,
  disabled,
}: {
  label: string;
  sure?: string;
  onYes: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <button
        type="button"
        disabled={disabled}
        className={`text-sm underline ${danger ? "text-red-700" : "text-navy"} disabled:opacity-50`}
        onClick={() => setAsk(true)}
      >
        {label}
      </button>
    );
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <button
        type="button"
        className={`${danger ? "bg-red-700" : "bg-navy"} px-2 py-1 text-white`}
        onClick={() => {
          setAsk(false);
          onYes();
        }}
      >
        {sure}
      </button>
      <button type="button" className="underline" onClick={() => setAsk(false)}>
        Cancel
      </button>
    </span>
  );
}
