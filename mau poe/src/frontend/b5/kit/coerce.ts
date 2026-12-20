import type { FieldSpec, PanelSpec } from "./spec";
export interface CoerceResult {
  ok: boolean;
  value?: unknown;
  errors: Record<string, string>;
}
export const initialValues = (fields: FieldSpec[]): Record<string, string | boolean> =>
  Object.fromEntries(
    fields.map((f) => [
      f.name,
      f.type === "bool"
        ? Boolean(f.default ?? false)
        : f.default !== undefined
          ? String(f.default)
          : "",
    ]),
  );
const setPath = (o: Record<string, any>, path: string, v: unknown) => {
  const k = path.split(".");
  let cur = o;
  for (const s of k.slice(0, -1)) {
    if (s === "__proto__" || s === "constructor") return;
    cur = cur[s] ??= {};
  }
  const last = k[k.length - 1];
  if (last !== "__proto__") cur[last] = v;
};
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
/** Turns raw form strings into the typed request. Empty optional fields are omitted (never sent as ""), numbers must be finite and within bounds, JSON must parse, required fields must be present. */
export function coerce(spec: PanelSpec, raw: Record<string, string | boolean>): CoerceResult {
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of spec.fields) {
    if (f.showWhen && String(raw[f.showWhen.field]) !== String(f.showWhen.equals)) continue;
    const r = raw[f.name];
    const target = f.path ?? f.name;
    const empty = r === "" || r === undefined || r === null;
    if (f.type === "bool") {
      setPath(out, target, Boolean(r));
      continue;
    }
    if (empty) {
      if (f.required) errors[f.name] = `${f.label} is required`;
      continue;
    }
    const s = String(r).trim();
    switch (f.type) {
      case "number": {
        const n = Number(s);
        if (!Number.isFinite(n)) {
          errors[f.name] = `${f.label} must be a number`;
          break;
        }
        if (f.min !== undefined && n < f.min) {
          errors[f.name] = `${f.label} must be at least ${f.min}`;
          break;
        }
        if (f.max !== undefined && n > f.max) {
          errors[f.name] = `${f.label} must be at most ${f.max}`;
          break;
        }
        setPath(out, target, n);
        break;
      }
      case "date":
        if (!isoDate.test(s) || Number.isNaN(Date.parse(s)))
          errors[f.name] = `${f.label} must be a date (YYYY-MM-DD)`;
        else setPath(out, target, s);
        break;
      case "datetime": {
        const t = Date.parse(s);
        if (Number.isNaN(t)) errors[f.name] = `${f.label} must be a date and time`;
        else setPath(out, target, new Date(t).toISOString());
        break;
      }
      case "list":
        setPath(
          out,
          target,
          s
            .split(/[\n,]+/)
            .map((x) => x.trim())
            .filter(Boolean),
        );
        break;
      case "json":
        try {
          const parsed = JSON.parse(s);
          if (f.name === "__body") {
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
              errors[f.name] = `${f.label} must be a JSON object`;
            else Object.assign(out, parsed);
          } else setPath(out, target, parsed);
        } catch (e: any) {
          errors[f.name] = `${f.label} is not valid JSON (${String(e.message).slice(0, 80)})`;
        }
        break;
      case "select":
        if (f.options && !f.options.some((o) => o.value === s))
          errors[f.name] = `${f.label}: choose one of the listed options`;
        else setPath(out, target, s);
        break;
      default:
        setPath(out, target, s);
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  try {
    return { ok: true, value: spec.build ? spec.build(out) : out, errors };
  } catch (e: any) {
    return { ok: false, errors: { _form: String(e.message ?? e) } };
  }
}
/** Pulls the headline facts out of any service result for the summary strip: booleans named ok/valid/allowed/ready/intact and a status/level string. */
export function headline(
  result: unknown,
): { tone: "good" | "bad" | "neutral"; label: string } | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const r = result as Record<string, unknown>;
  for (const k of [
    "ok",
    "valid",
    "allowed",
    "ready",
    "intact",
    "accepted",
    "chainIntact",
    "verified",
    "inSync",
  ])
    if (typeof r[k] === "boolean")
      return { tone: r[k] ? "good" : "bad", label: `${k}: ${r[k] ? "yes" : "no"}` };
  for (const k of ["status", "level", "overall", "state", "mode"])
    if (typeof r[k] === "string") {
      const v = r[k] as string;
      return {
        tone: /^(ok|healthy|normal|complete|sent|active|accepted|verified|good)$/i.test(v)
          ? "good"
          : /(fail|critical|down|unhealthy|reject|denied|broken|error)/i.test(v)
            ? "bad"
            : "neutral",
        label: `${k}: ${v}`,
      };
    }
  return null;
}
