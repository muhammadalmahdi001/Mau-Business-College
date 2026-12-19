// A60 — shared pieces for the batch 60 hand-built screens (platform settings and desk, extensions desk, customisation desk, builders, examiner evidence).
// Builds on ui51 (useGet, Loaded, Tabs, useAction), ui56 (Field, Card, Figure), ui57 (asArr, str, num, DataTable) and ui59 (ItemList, Go, Panel).
// Nothing here asks a person for an id or for JSON: lists are edited row by row and sent in the shape the server expects.
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Notice } from "./ui51";
import { Card, type Tone } from "./ui56";
import { asArr, label as words, num, rec, str, type Rec } from "./ui57";
import { Go } from "./ui59";

/* ---------- reading ---------- */

/** Reads a record's fields as a plain list of label and value pairs, skipping empty values and nested objects. */
export function plainFacts(r: Rec, skip: string[] = []): { k: string; v: string }[] {
  const out: { k: string; v: string }[] = [];
  for (const [k, v] of Object.entries(r)) {
    if (skip.includes(k) || v === null || v === undefined || v === "") continue;
    if (Array.isArray(v)) {
      if (!v.length) continue;
      out.push({
        k: words(k),
        v: v
          .map((x) =>
            typeof x === "object"
              ? str(rec(x).label ?? rec(x).name ?? rec(x).key ?? rec(x).id, "…")
              : String(x),
          )
          .join(", "),
      });
    } else if (typeof v === "object") {
      continue;
    } else {
      out.push({ k: words(k), v: String(v) });
    }
  }
  return out;
}

/** A list of keys out of an object, an array of strings, or an array of records with a key field (default "key"); `containers` names fields that may hold the array. */
export function keysOf(d: unknown, keyField = "key", ...containers: string[]): string[] {
  if (Array.isArray(d)) {
    return d
      .map((x) => (typeof x === "string" ? x : str(rec(x)[keyField] ?? rec(x).id ?? rec(x).name)))
      .filter(Boolean);
  }
  const o = rec(d);
  for (const f of containers) if (Array.isArray(o[f])) return keysOf(o[f], keyField, ...containers);
  return Object.keys(o);
}

/** The text of a number, with a fallback dash. */
export const numText = (v: unknown, suffix = ""): string => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `${Math.round(n * 100) / 100}${suffix}` : String(v);
};

/** Minutes as a short human length: "45 min", "2 h 10 min", "3 days". */
export function lengthOf(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 60 * 24) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.round((minutes / 60 / 24) * 10) / 10;
  return `${d} ${d === 1 ? "day" : "days"}`;
}

/** Bytes as a short size. */
export function sizeOf(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : Math.round(v * 10) / 10} ${u[i]}`;
}

/** Sorts records by a text field, case blind. */
export const sortBy = <T extends Rec>(rows: T[], key: string): T[] =>
  [...rows].sort((a, b) =>
    str(a[key]).localeCompare(str(b[key]), undefined, { sensitivity: "base" }),
  );

/** Keeps the digits of a typed number, allowing one minus and one point. */
export const cleanNumber = (s: string): string => s.replace(/[^0-9.\-]/g, "");

/** A whole number from text, or null when it is not one. */
export const wholeOrNull = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isInteger(n) ? n : null;
};

/** Something that can be sent: a number from text, or null. */
export const numOrNull = (s: string): number | null => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};

/* ---------- small bits ---------- */

/** A coloured dot and a word, for a state. */
export function State({ tone, children }: { tone: Tone; children: ReactNode }) {
  const dot =
    tone === "ok"
      ? "bg-forest"
      : tone === "warn"
        ? "bg-gold"
        : tone === "danger"
          ? "bg-red-600"
          : "bg-ink/40";
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

/** A small framed note that says what a thing does in plain words. */
export function Aside({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className="border-l-4 border-navy/40 bg-cream/50 p-3 text-sm text-ink/80">
      {title && <p className="font-medium">{title}</p>}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </aside>
  );
}

/** A form with a heading, the busy state, and the result shown under the button. */
export function FormCard({
  title,
  note,
  submit,
  onSubmit,
  busy,
  msg,
  err,
  disabled,
  children,
  tone,
  danger,
}: {
  title: string;
  note?: string;
  submit: string;
  onSubmit: () => unknown;
  busy?: boolean;
  msg?: string;
  err?: string;
  disabled?: boolean;
  children: ReactNode;
  tone?: Tone;
  danger?: boolean;
}) {
  const go = (e: FormEvent) => {
    e.preventDefault();
    void onSubmit();
  };
  return (
    <Card title={title} tone={tone}>
      <form onSubmit={go} className="space-y-3">
        {note && <p className="text-xs text-ink/60">{note}</p>}
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <Go type="submit" busy={busy} disabled={disabled} danger={danger}>
            {submit}
          </Go>
          <Notice msg={msg} err={err} />
        </div>
      </form>
    </Card>
  );
}

/** A row of controls that wraps on a phone. */
export function Inline({ children, end }: { children: ReactNode; end?: boolean }) {
  return (
    <div className={`flex flex-wrap items-end gap-3 ${end ? "justify-end" : ""}`}>{children}</div>
  );
}

/** A section heading used inside a tab. */
export function Block({
  title,
  hint,
  children,
  action,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="font-display text-base">{title}</h3>
          {hint && <p className="text-xs text-ink/60">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A plain labelled select over a fixed list of words. */
export function Select({
  label: text,
  value,
  onChange,
  options,
  hint,
  none,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
  hint?: string;
  none?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {text}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <select
        id={id}
        disabled={disabled}
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {none !== undefined && <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A group of tick boxes over a fixed list; the chosen ids are returned in the order of the list. */
export function TickGroup({
  legend,
  options,
  value,
  onChange,
  hint,
  columns = 2,
}: {
  legend: string;
  options: { id: string; label: string; note?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  hint?: string;
  columns?: 1 | 2 | 3;
}) {
  const toggle = (id: string) => {
    const on = value.includes(id);
    const next = on ? value.filter((x) => x !== id) : [...value, id];
    onChange(
      options
        .map((o) => o.id)
        .filter((x) => next.includes(x))
        .concat(next.filter((x) => !options.some((o) => o.id === x))),
    );
  };
  const grid =
    columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : columns === 2 ? "sm:grid-cols-2" : "";
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className={`mt-1 grid gap-1 ${grid}`}>
        {options.map((o) => (
          <label
            key={o.id}
            className="flex cursor-pointer items-start gap-2 border border-line bg-white p-2 text-sm"
          >
            <input
              type="checkbox"
              className="mt-1"
              checked={value.includes(o.id)}
              onChange={() => toggle(o.id)}
            />
            <span>
              {o.label}
              {o.note && <span className="block text-xs text-ink/60">{o.note}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ---------- editable lists ---------- */

/** A list of text lines that a person adds to, edits, removes and moves up or down. */
export function LineList({
  label: text,
  items,
  onChange,
  max = 20,
  placeholder,
  hint,
  addLabel = "Add a line",
}: {
  label: string;
  items: string[];
  onChange: (v: string[]) => void;
  max?: number;
  placeholder?: string;
  hint?: string;
  addLabel?: string;
}) {
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{text}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <ol className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1">
            <span className="w-6 text-right text-xs text-ink/50">{i + 1}.</span>
            <input
              className="input min-w-0 flex-1"
              aria-label={`${text}, line ${i + 1}`}
              value={it}
              placeholder={placeholder}
              onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))}
            />
            <button
              type="button"
              className="min-h-[36px] px-2 text-sm underline disabled:opacity-40"
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label="Move up"
            >
              ↑
            </button>
            <button
              type="button"
              className="min-h-[36px] px-2 text-sm underline disabled:opacity-40"
              disabled={i === items.length - 1}
              onClick={() => move(i, 1)}
              aria-label="Move down"
            >
              ↓
            </button>
            <button
              type="button"
              className="min-h-[36px] px-2 text-sm text-red-700 underline"
              onClick={() => onChange(items.filter((_, k) => k !== i))}
              aria-label="Remove"
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      {items.length < max && (
        <button
          type="button"
          className="text-sm text-navy underline"
          onClick={() => onChange([...items, ""])}
        >
          {addLabel}
        </button>
      )}
    </fieldset>
  );
}

/** A table-like editor: each row is a record of text boxes; rows can be added and removed. */
export type GridCol = {
  key: string;
  head: string;
  width?: string;
  type?: "text" | "number" | "select" | "tick";
  options?: { id: string; label: string }[];
  placeholder?: string;
};
export function RowGrid({
  label: text,
  columns,
  rows,
  onChange,
  blank,
  max = 20,
  addLabel = "Add a row",
  hint,
}: {
  label: string;
  columns: GridCol[];
  rows: Record<string, string>[];
  onChange: (v: Record<string, string>[]) => void;
  blank: Record<string, string>;
  max?: number;
  addLabel?: string;
  hint?: string;
}) {
  const set = (i: number, key: string, v: string) =>
    onChange(rows.map((r, k) => (k === i ? { ...r, [key]: v } : r)));
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{text}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-ink/55">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className="px-1 py-1 font-normal"
                  style={c.width ? { width: c.width } : undefined}
                >
                  {c.head}
                </th>
              ))}
              <th className="w-16 px-1 py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key} className="px-1 py-0.5">
                    {c.type === "select" ? (
                      <select
                        className="input w-full"
                        aria-label={`${c.head}, row ${i + 1}`}
                        value={r[c.key] ?? ""}
                        onChange={(e) => set(i, c.key, e.target.value)}
                      >
                        {(c.options ?? []).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : c.type === "tick" ? (
                      <input
                        type="checkbox"
                        aria-label={`${c.head}, row ${i + 1}`}
                        checked={r[c.key] === "true"}
                        onChange={(e) => set(i, c.key, e.target.checked ? "true" : "false")}
                      />
                    ) : (
                      <input
                        className="input w-full"
                        aria-label={`${c.head}, row ${i + 1}`}
                        inputMode={c.type === "number" ? "decimal" : undefined}
                        placeholder={c.placeholder}
                        value={r[c.key] ?? ""}
                        onChange={(e) =>
                          set(
                            i,
                            c.key,
                            c.type === "number" ? cleanNumber(e.target.value) : e.target.value,
                          )
                        }
                      />
                    )}
                  </td>
                ))}
                <td className="px-1 py-0.5 text-right">
                  <button
                    type="button"
                    className="text-sm text-red-700 underline"
                    onClick={() => onChange(rows.filter((_, k) => k !== i))}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < max && (
        <button
          type="button"
          className="text-sm text-navy underline"
          onClick={() => onChange([...rows, { ...blank }])}
        >
          {addLabel}
        </button>
      )}
    </fieldset>
  );
}

/* ---------- interaction helpers ---------- */

/** Holds a record being edited: starts from the saved copy, tells when it differs, and resets. */
export function useDraft<T extends Record<string, unknown>>(saved: T | null) {
  const [draft, setDraft] = useState<T | null>(saved);
  const key = JSON.stringify(saved);
  useEffect(() => {
    setDraft(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const dirty = useMemo(() => JSON.stringify(draft) !== key, [draft, key]);
  return {
    draft,
    dirty,
    set: <K extends keyof T>(k: K, v: T[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d)),
    reset: () => setDraft(saved),
  };
}

/** Counts items by a field into a list of label and value pairs, biggest first. */
export function tallyBy(
  rows: Rec[],
  field: (r: Rec) => string,
): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = field(r) || "other";
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([label, value]) => ({ label: words(label), value }))
    .sort((a, b) => b.value - a.value);
}

/** Splits a list of rows on a yes/no test. */
export const split = <T,>(rows: T[], test: (r: T) => boolean): [T[], T[]] => [
  rows.filter(test),
  rows.filter((r) => !test(r)),
];

/** The first array found in a response, whatever it is called. */
export const listIn = (d: unknown): Rec[] => {
  if (Array.isArray(d)) return d as Rec[];
  const o = rec(d);
  for (const v of Object.values(o))
    if (Array.isArray(v) && v.every((x) => typeof x === "object")) return v as Rec[];
  return asArr<Rec>(d);
};

/** A number field from a record, using the first of several names. */
export const numberOf = (r: Rec, ...keys: string[]): number => {
  for (const k of keys) if (r[k] !== undefined && r[k] !== null && r[k] !== "") return num(r[k]);
  return 0;
};
