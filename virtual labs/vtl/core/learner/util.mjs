// Small helpers shared by the learner modules. No dependencies.
import { VErr } from "../util.mjs";
import { randomBytes } from "node:crypto";

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Short random id, URL safe. */
export const uid = (prefix = "") => prefix + randomBytes(6).toString("base64url");

/**
 * Local calendar day (YYYY-MM-DD) of an ISO timestamp for a learner whose
 * browser reports `tzOffsetMin` as Date.getTimezoneOffset() (UTC minus local,
 * so Nairobi, UTC+3, reports -180).
 */
export function dayKey(iso, tzOffsetMin = 0) {
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) throw new VErr(`Not a timestamp: ${iso}`);
  return new Date(t - tzOffsetMin * 60000).toISOString().slice(0, 10);
}

export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** Monday-based week start for a YYYY-MM-DD day. */
export function weekStart(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function cleanText(s, max, label = "text") {
  const v = String(s ?? "")
    .replace(/\u0000/g, "")
    .trim();
  if (v.length > max) throw new VErr(`${label} is too long (max ${max} characters)`);
  return v;
}

export function requireText(s, max, label) {
  const v = cleanText(s, max, label);
  if (!v) throw new VErr(`${label} is required`);
  return v;
}

export function cleanTags(tags, { max = 8, len = 24 } = {}) {
  const arr = Array.isArray(tags) ? tags : String(tags ?? "").split(",");
  const out = [];
  for (const t of arr) {
    const v = String(t)
      .toLowerCase()
      .replace(/[^a-z0-9 _-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, len);
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

export const isFeatureId = (s) => /^[A-Z]+-\d{2,4}$/.test(String(s));

export function needFeature(registry, id) {
  if (!isFeatureId(id) || !registry.has(id))
    throw new VErr(`Unknown feature: ${id}`, undefined, 404);
  return registry.get(id);
}

export function isoNow(ctx) {
  return (ctx?.now ? ctx.now() : new Date()).toISOString();
}

/** Parse ?limit= style integers with sane bounds. */
export function intParam(v, def, lo, hi) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? clamp(n, lo, hi) : def;
}

/** Replace the first element matching pred, or push; returns the new array. */
export function upsertBy(arr, pred, item) {
  const i = arr.findIndex(pred);
  if (i < 0) return [...arr, item];
  const copy = arr.slice();
  copy[i] = item;
  return copy;
}

/** Case-insensitive, accent-insensitive substring search over several fields. */
export function matches(q, ...fields) {
  const needle = String(q || "")
    .normalize("NFKD")
    .toLowerCase()
    .trim();
  if (!needle) return true;
  const hay = fields.join(" ").normalize("NFKD").toLowerCase();
  return needle.split(/\s+/).every((w) => hay.includes(w));
}

export function paginate(list, { limit = 50, offset = 0 } = {}) {
  return { total: list.length, offset, limit, items: list.slice(offset, offset + limit) };
}
