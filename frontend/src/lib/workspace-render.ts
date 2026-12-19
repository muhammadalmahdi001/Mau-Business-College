// A47 — pure helpers behind the workspace screens (no React): turning a catalogue operation plus typed form values into a request, and an API reply into table columns and cells.
import type { WField, WOp } from "./workspace-types";

export type Vals = Record<string, string | boolean | undefined>;
export type Built = { url: string; init?: RequestInit };

/** Path parameters of an operation, in order (`:x`, `:id`). */
export const pathParams = (op: WOp) => op.f.filter((f) => f.at === "path");
/** True when the operation can run the moment the screen opens: a read with no required input. */
export const isAutoLoad = (op: WOp) => op.m === "GET" && !op.bin && !op.f.some((f) => f.req);
/** Operations that act on one record of a list: they need exactly one path parameter. */
export const isRowOp = (op: WOp) => pathParams(op).length === 1;

export function buildRequest(op: WOp, vals: Vals, rowId?: string): Built {
  let path = op.p.replace(/^\/api/, "");
  const q: string[] = [];
  const body: Record<string, unknown> = {};
  for (const f of op.f) {
    let v = vals[f.name];
    if (f.at === "path") {
      if (rowId && (v === undefined || v === "")) v = rowId;
      if (v === undefined || String(v).trim() === "") throw new Error(`${f.label} is required.`);
      path = path.replace(/:\w+/, encodeURIComponent(String(v).trim()));
      continue;
    }
    const empty = v === undefined || v === "";
    if (empty && f.kind !== "bool") {
      if (f.req) throw new Error(`${f.label} is required.`);
      continue;
    }
    const x = coerce(f, v);
    if (f.at === "query") q.push(`${encodeURIComponent(f.name)}=${encodeURIComponent(String(x))}`);
    else body[f.name] = x;
  }
  const url = path + (q.length ? `?${q.join("&")}` : "");
  return op.m === "GET" ? { url } : { url, init: { method: op.m, body: JSON.stringify(body) } };
}

export function coerce(f: WField, v: string | boolean | undefined): unknown {
  if (f.kind === "bool") return !!v;
  const s = String(v ?? "");
  if (f.kind === "number") {
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number.`);
    return n;
  }
  if (f.kind === "json") {
    try {
      return JSON.parse(s);
    } catch {
      throw new Error(`${f.label} is not valid JSON. Check the brackets and quotes.`);
    }
  }
  if (f.kind === "datetime") {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) throw new Error(`${f.label} is not a valid date and time.`);
    return d.toISOString();
  }
  return s;
}

const SKIP = /(^|_)(password|hash|secret|token|salt)($|_)|Hash$|Secret$|Token$/i;
const FIRST = [
  "name",
  "title",
  "label",
  "code",
  "status",
  "state",
  "type",
  "kind",
  "email",
  "email",
  "userName",
  "courseTitle",
  "createdAt",
  "updatedAt",
  "dueAt",
  "date",
];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export const humanKey = (k: string) =>
  k
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

/** Unwraps the usual reply shapes ({ items: [...] }, { data: [...] }) to a list when there is one. */
export function asRows(data: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(data))
    return data.every((r) => r && typeof r === "object" && !Array.isArray(r))
      ? (data as Record<string, unknown>[])
      : null;
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    const arrays = Object.entries(o).filter(
      ([, v]) => Array.isArray(v) && v.length && v.every((r) => r && typeof r === "object"),
    );
    if (arrays.length === 1) return arrays[0][1] as Record<string, unknown>[];
  }
  return null;
}

export function pickColumns(rows: Record<string, unknown>[], max = 7): string[] {
  const seen = new Map<string, number>();
  for (const r of rows.slice(0, 30))
    for (const [k, v] of Object.entries(r))
      if (!SKIP.test(k) && k !== "id" && (v === null || typeof v !== "object"))
        seen.set(k, (seen.get(k) ?? 0) + 1);
  const keys = [...seen.keys()];
  keys.sort((a, b) => {
    const ia = FIRST.indexOf(a),
      ib = FIRST.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || seen.get(b)! - seen.get(a)!;
  });
  return keys.slice(0, max);
}

export function cell(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number")
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (typeof v === "string") {
    if (ISO.test(v)) {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime()))
        return d.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });
    }
    return v.length > 90 ? v.slice(0, 87) + "…" : v;
  }
  if (Array.isArray(v)) return v.length ? `${v.length} item${v.length === 1 ? "" : "s"}` : "None";
  return "Details";
}

/** Scalar fields of an object as label/value pairs, plus nested objects/arrays kept aside for their own blocks. */
export function splitObject(o: Record<string, unknown>) {
  const facts: [string, unknown][] = [];
  const nested: [string, unknown][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (SKIP.test(k)) continue;
    (v !== null && typeof v === "object" ? nested : facts).push([k, v]);
  }
  return { facts, nested };
}

export const rowId = (r: Record<string, unknown>) =>
  typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : undefined;
/** A short, plain reading of an action's reply for the confirmation line. */
export function summarise(data: unknown): string {
  if (data === null || data === undefined || data === "") return "Done.";
  if (typeof data === "string") return data;
  if (typeof data === "object") {
    const o = data as Record<string, unknown>;
    for (const k of ["message", "status", "result", "ok"])
      if (typeof o[k] === "string") return String(o[k]);
    if (o.ok === true) return "Done.";
  }
  return "Done. The result is shown below.";
}
