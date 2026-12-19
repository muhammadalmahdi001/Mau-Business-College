// A66 — small shared pieces for the batch 66 desks (student pickers, result banners, lists that never show an id).
// Builds on ui51 (useGet, Loaded, useAction), ui56 (Card, Figure, Field), ui57 (asArr, rec, str, num), ui59 (ItemList, Go, Panel) and ui60 (FormCard, Select).
import { useId, useMemo, useState, type ReactNode } from "react";
import { useGet } from "../ui51";
import { Card, type Tone } from "../ui56";
import { asArr, clip, rec, str, type Rec } from "../ui57";

export type Pickable = { id: string; label: string; hint?: string };

/** The first usable text among several field names; used to name a row without showing its id. */
export const nameFrom = (r: Rec, ...keys: string[]): string => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
};

/** Reads rows out of a bare array or an object that holds the array under a known key. */
export function rowsFrom(d: unknown, ...keys: string[]): Rec[] {
  return asArr<Rec>(d, ...keys).map((r) => rec(r));
}

/** All students, as a short list a person can search by name or number. */
export function useStudentOptions(): { options: Pickable[]; busy: boolean; ok: boolean } {
  const q = useGet<unknown>("/students");
  const options = useMemo(
    () =>
      rowsFrom(q.data, "students", "items", "data")
        .map((r) => ({
          id: str(r.id),
          label: nameFrom(r, "fullName", "name") || "Unnamed student",
          hint: nameFrom(r, "studentNumber", "admissionNumber"),
        }))
        .filter((o) => o.id),
    [q.data],
  );
  return { options, busy: q.busy, ok: !q.err };
}

/** A search box over a short list. Shows at most eight matches; choosing one calls onChange with its id. */
export function FindOne({
  labelText,
  options,
  value,
  onChange,
  hint,
  empty = "Nothing matches.",
  disabled,
}: {
  labelText: string;
  options: Pickable[];
  value: string;
  onChange: (id: string) => void;
  hint?: string;
  empty?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const chosen = options.find((o) => o.id === value);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pool = s
      ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(s))
      : options;
    return pool.slice(0, 8);
  }, [q, options]);
  if (chosen) {
    return (
      <div>
        <p className="text-sm font-medium">{labelText}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 border border-line bg-white p-2 text-sm">
          <span className="font-medium">{chosen.label}</span>
          {chosen.hint && <span className="text-ink/60">{chosen.hint}</span>}
          <button
            type="button"
            disabled={disabled}
            className="ml-auto min-h-[36px] underline disabled:opacity-50"
            onClick={() => onChange("")}
          >
            Change
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {labelText}
      </label>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      <input
        id={id}
        className="input mt-1 w-full"
        value={q}
        disabled={disabled}
        placeholder="Type part of a name or number"
        onChange={(e) => setQ(e.target.value)}
      />
      <ul
        className="mt-1 max-h-56 overflow-auto border border-line bg-white"
        aria-label={`${labelText} matches`}
      >
        {matches.length === 0 && <li className="p-2 text-sm text-ink/60">{empty}</li>}
        {matches.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-cream"
              onClick={() => onChange(o.id)}
            >
              <span>{o.label}</span>
              {o.hint && <span className="text-xs text-ink/60">{o.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One line of figures across the top of a desk. */
export function Strip({ items }: { items: { k: string; v: ReactNode; tone?: Tone }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((i) => (
        <Card key={i.k} tone={i.tone}>
          <p className="text-xs uppercase tracking-wide text-ink/55">{i.k}</p>
          <p className="mt-1 font-display text-xl">{i.v}</p>
        </Card>
      ))}
    </div>
  );
}

/** Sorts rows newest first by the first date field they have. */
export function newestFirst(rows: Rec[], ...keys: string[]): Rec[] {
  const at = (r: Rec) => {
    for (const k of keys) {
      const t = Date.parse(str(r[k]));
      if (!Number.isNaN(t)) return t;
    }
    return 0;
  };
  return [...rows].sort((a, b) => at(b) - at(a));
}

/** A short plain sentence for a count of things. */
export const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Pulls a percentage out of a record that may call it by several names; returns null when none is present. */
export function percentOf(r: Rec, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = r[k];
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    if (Number.isFinite(n))
      return Math.max(
        0,
        Math.min(100, Math.round(n <= 1 && /ratio|fraction/i.test(k) ? n * 100 : n)),
      );
  }
  return null;
}

/** Names the author of a row without ever printing an id. */
export const who = (r: Rec, fallback = "Someone"): string =>
  nameFrom(
    r,
    "fullName",
    "studentName",
    "name",
    "authorName",
    "reviewerName",
    "userName",
    "email",
  ) || fallback;

export const brief = (v: unknown, n = 140) => clip(str(v), n);

/** Mutations take a plain list of numbers typed as text; this turns it into a number or null. */
export const toNumber = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
