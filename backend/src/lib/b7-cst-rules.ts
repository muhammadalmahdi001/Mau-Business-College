// B7 CNL-009 restricted case statistics and CNL-010 wellbeing report: small-number suppression with no differencing. Pure.

export const MIN_CELL = 5;
export type Cell = { label: string; n: number };
export type Shown = { label: string; n: number | null; shown: string; suppressed: boolean };

/**
 * Primary suppression hides any cell below MIN_CELL (but above zero). If exactly one cell in a group is hidden and a total
 * is published, the hidden figure could be recovered by subtraction, so the next smallest cell is hidden as well.
 */
export function suppress(cells: Cell[], totalShown: boolean): Shown[] {
  const hide = cells.map((c) => c.n > 0 && c.n < MIN_CELL);
  if (totalShown && hide.filter(Boolean).length === 1) {
    let idx = -1;
    cells.forEach((c, i) => {
      if (!hide[i] && c.n > 0 && (idx < 0 || c.n < cells[idx].n)) idx = i;
    });
    if (idx >= 0) hide[idx] = true;
  }
  return cells.map((c, i) => ({
    label: c.label,
    n: hide[i] ? null : c.n,
    shown: hide[i] ? `fewer than ${MIN_CELL}` : String(c.n),
    suppressed: hide[i],
  }));
}
export const totalOrNull = (cells: Cell[]) => {
  const t = cells.reduce((a, b) => a + b.n, 0);
  return t > 0 && t < MIN_CELL ? null : t;
};
export function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function months(from: Date, to: Date): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (d.getTime() <= to.getTime()) {
    out.push(monthKey(d));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}
export function count<T>(rows: T[], key: (r: T) => string, labels: string[]): Cell[] {
  const m = new Map<string, number>(labels.map((l) => [l, 0]));
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  return [...m].map(([label, n]) => ({ label, n }));
}
/** Median days from request to first appointment; null when fewer than MIN_CELL cases. */
export function medianDays(values: number[]): number | null {
  if (values.length < MIN_CELL) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) * 10) / 10;
}
export type Period = { id: string; start: Date; end: Date; label: string };
export function periodOf(p: string): Period | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(p);
  if (q) {
    const y = Number(q[1]);
    const s = (Number(q[2]) - 1) * 3;
    return {
      id: p,
      start: new Date(Date.UTC(y, s, 1)),
      end: new Date(Date.UTC(y, s + 3, 1) - 1),
      label: `Quarter ${q[2]} of ${y}`,
    };
  }
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(p);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    return {
      id: p,
      start: new Date(Date.UTC(y, mo, 1)),
      end: new Date(Date.UTC(y, mo + 1, 1) - 1),
      label: `${new Date(Date.UTC(y, mo, 1)).toLocaleString("en", { month: "long", timeZone: "UTC" })} ${y}`,
    };
  }
  return null;
}
export const RECIPIENTS = [
  { id: "PRINCIPAL", label: "Principal" },
  { id: "DEPUTY_PRINCIPAL", label: "Deputy Principal" },
  { id: "BOARD_MEMBER", label: "Board members" },
  { id: "QA_OFFICER", label: "Quality officer" },
  { id: "DEPARTMENT_HEAD", label: "Heads of department" },
] as const;
/** A report is safe to issue only when every published figure is either null, zero or at least MIN_CELL. */
export function unsafeFigures(figures: unknown): string[] {
  const bad: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (
      typeof v === "number" &&
      Number.isInteger(v) &&
      v > 0 &&
      v < MIN_CELL &&
      /(^|\.)n$|count|total/i.test(path)
    )
      bad.push(path);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(figures, "");
  return bad;
}
export const CLOSURE_REASONS = [
  "goals_met",
  "referred_out",
  "student_withdrew",
  "no_contact",
  "left_programme",
  "other",
];
export const suppressLabels = () => CLOSURE_REASONS;
