// A57 — shared pieces for the A57 hand-built LMS screens (live companion, path coach, portfolio desk, AI screens, library desk, admin consoles).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui52 (Pick, Records) and ui56 (Figure, Meter, Card, Field, Check, useCall).
// Nothing here asks a person for an id or for JSON; every list is shown as readable rows, tables, bars or cards.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "./Primitives";
import { toneOf, type Tone } from "./ui56";
import { downloadFrom } from "../../lib/api";

export type Rec = Record<string, unknown>;

/* ---------- reading loosely-typed payloads ---------- */
export const rec = (v: unknown): Rec =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};
export const str = (v: unknown, fallback = ""): string =>
  typeof v === "string"
    ? v
    : typeof v === "number" || typeof v === "boolean"
      ? String(v)
      : fallback;
export const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
export const bool = (v: unknown): boolean => v === true || v === "true" || v === 1;
/** Pulls a list out of an array, or out of an object under the first of `keys` that holds one. */
export function asArr<T = Rec>(d: unknown, ...keys: string[]): T[] {
  if (Array.isArray(d)) return d as T[];
  const o = rec(d);
  for (const k of keys) if (Array.isArray(o[k])) return o[k] as T[];
  return [];
}
export const first = (...vs: unknown[]): string => {
  for (const v of vs) {
    const s = str(v);
    if (s) return s;
  }
  return "";
};
export const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
export const label = (s?: string | null) =>
  s
    ? s
        .replace(/[_-]+/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/^./, (c) => c.toUpperCase())
    : "";
export const money = (n: number, cur = "KES") =>
  `${cur} ${Math.round(n).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
export const money2 = (n: number, cur = "USD") =>
  `${cur} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const compact = (n: number) =>
  Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const pct1 = (n: number) => `${(Math.round(n * 10) / 10).toString()}%`;
export const ago = (v?: string | null, now = Date.now()) => {
  if (!v) return "—";
  const s = Math.round((now - new Date(v).getTime()) / 1000);
  if (Number.isNaN(s)) return "—";
  if (s < 0) return "soon";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(v).toLocaleDateString(undefined, { dateStyle: "medium" });
};
export const inDays = (v?: string | null, now = Date.now()) =>
  v ? Math.ceil((new Date(v).getTime() - now) / 86400000) : null;
export const seconds = (s: number) => {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`;
};
export const bytes = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : n >= 1e3
        ? `${Math.round(n / 1e3)} kB`
        : `${n} B`;
export const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/* ---------- layout ---------- */
export function PageHeader({
  title,
  intro,
  actions,
}: {
  title: string;
  intro?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl">{title}</h1>
        {intro && <p className="mt-1 max-w-2xl text-sm text-ink/70">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Banner({
  tone = "neutral",
  title,
  children,
  action,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const edge =
    tone === "danger"
      ? "border-red-300 bg-red-50"
      : tone === "warn"
        ? "border-gold/60 bg-gold/10"
        : tone === "ok"
          ? "border-forest/40 bg-forest/5"
          : "border-line bg-cream/60";
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`border p-3 text-sm ${edge}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {title && <p className="font-medium">{title}</p>}
          {children && <div className={title ? "mt-0.5 text-ink/80" : ""}>{children}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}

export function Cols({ n = 2, children }: { n?: 2 | 3; children: ReactNode }) {
  return (
    <div className={`grid gap-4 ${n === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>{children}</div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-ink/60">{children}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="border border-dashed border-line p-4 text-center text-sm text-ink/60">
      {children}
    </p>
  );
}

/** A quiet facts list: label on the left, value on the right. */
export function KeyValue({ items }: { items: { k: string; v: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {items.map((i) => (
        <div key={i.k} className="flex flex-wrap justify-between gap-2 py-1.5">
          <dt className="text-ink/60">{i.k}</dt>
          <dd className="min-w-0 break-words text-right">{i.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A disclosure box. Open state is local, so long screens can fold away what is not being used. */
export function Fold({
  title,
  meta,
  children,
  open: start = false,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  open?: boolean;
}) {
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <section className="border border-line bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2 text-left"
      >
        <span className="text-sm font-medium">{title}</span>
        <span className="flex items-center gap-2 text-xs text-ink/60">
          {meta}
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </span>
      </button>
      {open && (
        <div id={id} className="border-t border-line p-4">
          {children}
        </div>
      )}
    </section>
  );
}

/* ---------- small controls ---------- */
export function Toggle({
  label: text,
  on,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <label id={`${id}-l`} className="text-sm font-medium">
          {text}
        </label>
        {hint && <p className="text-xs text-ink/60">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-l`}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50 ${on ? "border-navy bg-navy" : "border-line bg-cream"}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`}
        />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  name,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; count?: number }[];
  name: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex flex-wrap border border-line">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-[36px] px-3 py-1 text-sm ${value === o.id ? "bg-navy text-white" : "bg-white text-ink/80 hover:bg-cream"}`}
        >
          {o.label}
          {o.count !== undefined && <span className="ml-1 text-xs opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function NumberField({
  label: text,
  value,
  onChange,
  min,
  max,
  step = 1,
  hint,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  suffix?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {text}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 flex items-center gap-2">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          className="input w-full"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && <span className="text-sm text-ink/60">{suffix}</span>}
      </div>
    </div>
  );
}

export function DateTimeField({
  label: text,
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
        {text}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        type="datetime-local"
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** A text box that lists comma-separated tags as removable chips under it. */
export function TagInput({
  label: text,
  tags,
  onChange,
  max = 8,
  hint,
}: {
  label: string;
  tags: string[];
  onChange: (t: string[]) => void;
  max?: number;
  hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && !tags.includes(t));
    if (parts.length) onChange([...tags, ...parts].slice(0, max));
    setDraft("");
  };
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {text}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          className="input w-full"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          className="btn-secondary"
          onClick={add}
          disabled={!draft.trim() || tags.length >= max}
        >
          Add
        </button>
      </div>
      {tags.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li
              key={t}
              className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1 text-xs"
            >
              {t}
              <button
                type="button"
                aria-label={`Remove ${t}`}
                className="text-ink/60 hover:text-red-700"
                onClick={() => onChange(tags.filter((x) => x !== t))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- tables ---------- */
export type Column<T> = {
  key: string;
  head: string;
  cell: (r: T) => ReactNode;
  sort?: (r: T) => number | string;
  align?: "right";
  width?: string;
};

/** A sortable table. Click a heading to sort; the current direction is announced with aria-sort. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty = "Nothing to show.",
  caption,
  pageSize = 15,
  initialSort,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (r: T, i: number) => string;
  empty?: string;
  caption: string;
  pageSize?: number;
  initialSort?: { key: string; dir: 1 | -1 };
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort ?? null);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const f = col.sort;
    return [...rows].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const at = Math.min(page, pages - 1);
  const shown = sorted.slice(at * pageSize, at * pageSize + pageSize);
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-ink/55">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  style={c.width ? { width: c.width } : undefined}
                  aria-sort={
                    sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined
                  }
                  className={`pb-2 pr-3 font-medium ${c.align === "right" ? "text-right" : ""}`}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      className="underline-offset-2 hover:underline"
                      onClick={() =>
                        setSort(
                          sort?.key === c.key
                            ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 }
                            : { key: c.key, dir: 1 },
                        )
                      }
                    >
                      {c.head}
                      {sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                    </button>
                  ) : (
                    c.head
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((r, i) => (
              <tr key={rowKey(r, at * pageSize + i)}>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`py-2 pr-3 align-top ${c.align === "right" ? "text-right tabular-nums" : ""}`}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-2 flex items-center justify-between text-xs text-ink/60">
          <span>
            {at * pageSize + 1}–{Math.min(sorted.length, at * pageSize + pageSize)} of{" "}
            {sorted.length}
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              className="underline disabled:no-underline disabled:opacity-40"
              disabled={at === 0}
              onClick={() => setPage(at - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="underline disabled:no-underline disabled:opacity-40"
              disabled={at >= pages - 1}
              onClick={() => setPage(at + 1)}
            >
              Next
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

/* ---------- small charts (no chart library: plain SVG and divs) ---------- */
export function Sparkline({
  values,
  label: text,
  height = 40,
  tone = "navy",
}: {
  values: number[];
  label: string;
  height?: number;
  tone?: "navy" | "forest" | "red";
}) {
  if (values.length < 2) return <p className="text-xs text-ink/50">Not enough points yet.</p>;
  const w = 240;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map(
    (v, i) => `${(i / (values.length - 1)) * w},${height - 4 - ((v - min) / span) * (height - 8)}`,
  );
  const stroke = tone === "forest" ? "#2F5233" : tone === "red" ? "#b91c1c" : "rgb(var(--c-navy))";
  return (
    <svg
      viewBox={`0 0 ${w} ${height}`}
      role="img"
      aria-label={`${text}: from ${values[0]} to ${values[values.length - 1]}`}
      className="h-10 w-full max-w-[240px]"
    >
      <polyline fill="none" stroke={stroke} strokeWidth="2" points={pts.join(" ")} />
    </svg>
  );
}

export function ColumnChart({
  items,
  label: text,
  height = 120,
}: {
  items: { label: string; value: number }[];
  label: string;
  height?: number;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-sm text-ink/60">No data yet.</p>;
  return (
    <figure>
      <div role="img" aria-label={text} className="flex items-end gap-1" style={{ height }}>
        {items.map((i) => (
          <div
            key={i.label}
            className="flex min-w-0 flex-1 flex-col items-center justify-end"
            style={{ height: "100%" }}
          >
            <span className="text-[10px] tabular-nums text-ink/60">{i.value}</span>
            <div
              className="w-full bg-navy/80"
              style={{ height: `${Math.max(2, (i.value / max) * (height - 28))}px` }}
              title={`${i.label}: ${i.value}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1">
        {items.map((i) => (
          <span
            key={i.label}
            className="min-w-0 flex-1 truncate text-center text-[10px] text-ink/60"
            title={i.label}
          >
            {i.label}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** One stacked bar for parts of a whole (for example completed / in progress / not started). */
export function StackedBar({
  parts,
  label: text,
}: {
  parts: { label: string; value: number; tone?: Tone }[];
  label: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const fill = (t?: Tone) =>
    t === "ok"
      ? "bg-forest"
      : t === "warn"
        ? "bg-gold"
        : t === "danger"
          ? "bg-red-600"
          : "bg-ink/30";
  return (
    <div>
      <div
        role="img"
        aria-label={`${text}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}
        className="flex h-3 w-full overflow-hidden bg-cream"
      >
        {total > 0 &&
          parts.map((p) => (
            <div
              key={p.label}
              className={fill(p.tone)}
              style={{ width: `${(p.value / total) * 100}%` }}
            />
          ))}
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink/70">
        {parts.map((p) => (
          <li key={p.label} className="inline-flex items-center gap-1">
            <span className={`inline-block h-2 w-2 ${fill(p.tone)}`} />
            {p.label} {p.value}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A vertical sequence of steps with a state each (done, current, locked). */
export function Steps({
  items,
}: {
  items: {
    id: string;
    title: string;
    note?: ReactNode;
    state: "done" | "current" | "locked" | "open";
  }[];
}) {
  const mark = { done: "✓", current: "●", open: "○", locked: "🔒" } as const;
  const ring = {
    done: "border-forest bg-forest text-white",
    current: "border-navy bg-navy text-white",
    open: "border-line bg-white text-ink/60",
    locked: "border-line bg-cream text-ink/50",
  } as const;
  return (
    <ol className="space-y-0">
      {items.map((s, i) => (
        <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < items.length - 1 && (
            <span
              aria-hidden="true"
              className="absolute left-3.5 top-7 h-[calc(100%-1.5rem)] w-px bg-line"
            />
          )}
          <span
            aria-hidden="true"
            className={`z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs ${ring[s.state]}`}
          >
            {mark[s.state]}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className={`text-sm font-medium ${s.state === "locked" ? "text-ink/55" : ""}`}>
              {s.title}
              <span className="sr-only">
                {" "}
                —{" "}
                {s.state === "done"
                  ? "complete"
                  : s.state === "current"
                    ? "in progress"
                    : s.state === "locked"
                      ? "locked"
                      : "open"}
              </span>
            </p>
            {s.note && <div className="text-xs text-ink/65">{s.note}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export const ToneBadge = ({ text, tone }: { text?: string | null; tone?: Tone }) =>
  text ? <Badge tone={tone ?? toneOf(text)}>{label(text)}</Badge> : null;

/* ---------- hooks ---------- */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Calls `fn` now and then every `ms` while the page is visible. Used by live screens. */
export function usePolling(fn: () => void, ms: number, on = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    const tick = () => {
      if (document.visibilityState === "visible") ref.current();
    };
    const t = setInterval(tick, ms);
    return () => clearInterval(t);
  }, [ms, on]);
}

/** A string kept in this browser so a person returns to the course or tab they were on. */
export function usePersisted(key: string, initial: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => {
    try {
      return window.localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: string) => {
      setV(next);
      try {
        window.localStorage.setItem(key, next);
      } catch {
        /* storage may be blocked */
      }
    },
    [key],
  );
  return [v, set];
}

export function useNow(everyMs = 30000): number {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setN(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return n;
}

/** Saves a table as a CSV file in the browser. Cells that start with = + - @ are prefixed so a spreadsheet does not run them. */
export function saveCsv(
  name: string,
  head: string[],
  rows: (string | number | null | undefined)[][],
) {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export { downloadFrom };

/** Splits CSV text into rows for a preview. Quoted cells and doubled quotes are handled; nothing is sent anywhere. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}
