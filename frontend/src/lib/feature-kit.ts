// A48 — pure helpers and types for the designed feature pages (no React). A page is a FeatureSpec: tabs of panels, each panel wired to real API paths.
// The register script (scripts/a48-mark.py) reads the `code:` / `path:` literals of these specs to decide which features have a working screen.

export type FKind =
  | "text"
  | "area"
  | "number"
  | "bool"
  | "select"
  | "list"
  | "datetime"
  | "json"
  | "file";
export type FField = {
  name: string;
  label: string;
  kind?: FKind;
  options?: string[];
  req?: boolean;
  hint?: string;
  def?: string | boolean;
  at?: "query" | "body";
  into?: string;
  uploadTo?: string;
  accept?: string;
};
export type FMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
/** One request. `{key}` in `path` is filled from the clicked row, then from the form. `fromRow` copies row keys into the body (body key -> row key). `fixed` adds constants. */
export type FAct = {
  label: string;
  method: FMethod;
  path: string;
  code?: string;
  fields?: FField[];
  fromRow?: Record<string, string>;
  fixed?: Record<string, unknown>;
  confirm?: string;
  danger?: boolean;
  blob?: boolean;
  done?: string;
  show?: "table" | "facts" | "note";
  questionnaire?: { submit: string };
  when?: (row: Record<string, unknown>) => boolean;
};
export type FPanel =
  | {
      t: "records";
      title: string;
      hint?: string;
      code?: string;
      path: string;
      query?: FField[];
      pick?: string;
      cols?: [string, string][];
      rowActions?: FAct[];
      open?: FAct;
      create?: FAct;
      empty?: string;
      badge?: string;
    }
  | { t: "form"; title: string; hint?: string; code?: string; act: FAct }
  | {
      t: "guide";
      title: string;
      hint?: string;
      code?: string;
      path: string;
      stepPath?: string;
      statsPath?: string;
      ackPath?: string;
    }
  | {
      t: "checklist";
      title: string;
      hint?: string;
      code?: string;
      path: string;
      startPath: string;
      tickPath: string;
      templatePath?: string;
    }
  | { t: "facts"; title: string; hint?: string; code?: string; path: string; query?: FField[] }
  | { t: "run"; title: string; hint?: string; code?: string; act: FAct }
  | {
      t: "stats";
      title: string;
      hint?: string;
      code?: string;
      path: string;
      keys?: [string, string][];
    };
export type FTab = {
  id: string;
  label: string;
  codes: string[];
  panels: FPanel[];
  portals?: Portal[];
};
export type Portal = "student" | "trainer" | "admin";
export type FeatureSpec = {
  slug: string;
  title: string;
  blurb: string;
  portals: Portal[];
  tabs: FTab[];
};

export type Vals = Record<string, string | boolean | undefined>;
const API = /^\/api/;

/** Fills `{key}` placeholders from the row first, then the form values; throws a plain message if one is missing. */
export function fillPath(
  path: string,
  row: Record<string, unknown> | undefined,
  vals: Vals,
): { path: string; used: Set<string> } {
  const used = new Set<string>();
  const out = path.replace(API, "").replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = row?.[k] ?? vals[k];
    if (v === undefined || v === null || String(v).trim() === "")
      throw new Error(`${k} is required.`);
    used.add(k);
    return encodeURIComponent(String(v).trim());
  });
  return { path: out, used };
}

export function coerceField(f: FField, v: string | boolean | undefined): unknown {
  if (f.kind === "bool") return !!v;
  const s = String(v ?? "").trim();
  if (f.kind === "number") {
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number.`);
    return n;
  }
  if (f.kind === "list")
    return s
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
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

export function buildAct(
  act: FAct,
  row: Record<string, unknown> | undefined,
  vals: Vals,
): { url: string; init?: RequestInit } {
  const { path, used } = fillPath(act.path, row, vals);
  const q: string[] = [];
  const body: Record<string, unknown> = { ...(act.fixed ?? {}) };
  for (const [bk, rk] of Object.entries(act.fromRow ?? {}))
    if (row && row[rk] !== undefined) body[bk] = row[rk];
  for (const f of act.fields ?? []) {
    if (used.has(f.name)) continue;
    const v = vals[f.name];
    const empty = v === undefined || v === "" || (typeof v === "string" && !v.trim());
    if (empty && f.kind !== "bool") {
      if (f.req) throw new Error(`${f.label} is required.`);
      continue;
    }
    const x = coerceField(f, v);
    if (f.name === "$body") {
      if (x && typeof x === "object" && !Array.isArray(x)) Object.assign(body, x);
      else throw new Error(`${f.label} must be a JSON object.`);
      continue;
    }
    if (f.at === "query" || act.method === "GET")
      q.push(`${encodeURIComponent(f.name)}=${encodeURIComponent(String(x))}`);
    else if (f.into)
      body[f.into] = { ...((body[f.into] as Record<string, unknown>) ?? {}), [f.name]: x };
    else body[f.name] = x;
  }
  const url = path + (q.length ? (path.includes("?") ? "&" : "?") + q.join("&") : "");
  return act.method === "GET"
    ? { url }
    : { url, init: { method: act.method, body: JSON.stringify(body) } };
}

/** Initial form values from the declared defaults. */
export const initialVals = (fields: FField[] | undefined): Vals =>
  Object.fromEntries(
    (fields ?? [])
      .filter((f) => f.def !== undefined)
      .map((f) => [f.name, f.def as string | boolean]),
  );
/** A GET with no required field can run as soon as the panel opens. */
export const needsInput = (act: FAct) =>
  (act.fields ?? []).some((f) => f.req) || /\{\w+\}/.test(act.path);
export const pathsOf = (spec: FeatureSpec): string[] => {
  const out: string[] = [];
  const add = (a?: FAct) => {
    if (a) {
      out.push(a.method + " " + a.path);
      if (a.questionnaire) out.push("POST " + a.questionnaire.submit);
    }
  };
  for (const t of spec.tabs)
    for (const p of t.panels) {
      if (p.t === "records") {
        out.push("GET " + p.path);
        add(p.open);
        add(p.create);
        p.rowActions?.forEach(add);
      } else if (p.t === "form" || p.t === "run") add(p.act);
      else if (p.t === "guide") {
        out.push("GET " + p.path);
        if (p.stepPath) out.push("POST " + p.stepPath);
        if (p.statsPath) out.push("GET " + p.statsPath);
        if (p.ackPath) out.push("POST " + p.ackPath);
      } else if (p.t === "checklist") {
        out.push("GET " + p.path, "POST " + p.startPath, "POST " + p.tickPath);
        if (p.templatePath) out.push("POST " + p.templatePath);
      } else out.push("GET " + p.path);
    }
  return out;
};
