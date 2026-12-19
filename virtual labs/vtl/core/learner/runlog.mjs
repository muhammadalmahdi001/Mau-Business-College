// Per-learner run log: one compact record for every feature run (success or failure).
// The platform's own `attempt:<ID>` record keeps only the last input/result, so this is what
// lets a learner reopen an earlier attempt, compare runs and see an honest activity history.
import { sha } from "../util.mjs";

export const RUNLOG_MAX = 600;
const FIELD_CAP = 4000;
const INPUT_CAP = 20000;

const scopeOf = (store, userId) => store.scope(`learner:${userId}`);

/** Truncate oversized text fields so the log cannot balloon; flags what it cut. */
export function compactInput(input) {
  const out = {};
  let truncated = false;
  let size = 0;
  for (const [k, v] of Object.entries(input || {})) {
    let val = v;
    if (typeof v === "string" && v.length > FIELD_CAP) {
      val = `${v.slice(0, FIELD_CAP)}…`;
      truncated = true;
    } else if (v && typeof v === "object") {
      const s = JSON.stringify(v);
      if (s.length > FIELD_CAP) {
        val = `${s.slice(0, FIELD_CAP)}…`;
        truncated = true;
      }
    }
    size += JSON.stringify(val ?? null).length;
    if (size > INPUT_CAP) {
      truncated = true;
      break;
    }
    out[k] = val;
  }
  return { input: out, truncated };
}

/** A small, display-oriented description of a result. */
export function summariseResult(result) {
  if (result === null || result === undefined) return { kind: "empty" };
  if (Array.isArray(result)) return { kind: "list", rows: result.length };
  if (typeof result !== "object")
    return { kind: typeof result, preview: String(result).slice(0, 200) };
  const keys = Object.keys(result);
  const flags = [];
  if (typeof result.svg === "string") flags.push("svg");
  for (const [k, v] of Object.entries(result))
    if (Array.isArray(v) && v.length && typeof v[0] === "object") flags.push(`table:${k}`);
  let preview = "";
  for (const [k, v] of Object.entries(result)) {
    if (v === null || typeof v === "object" || k === "svg") continue;
    preview += `${k}=${String(v).slice(0, 40)}; `;
    if (preview.length > 160) break;
  }
  return {
    kind: "object",
    keys: keys.slice(0, 14),
    flags: flags.slice(0, 6),
    preview: preview.trim(),
  };
}

export function logRun(store, user, service, rawInput, outcome) {
  if (!user || user.id === "system") return null;
  const S = scopeOf(store, user.id);
  const runs = S.get("runlog") || [];
  const { input, truncated } = compactInput(rawInput);
  const entry = {
    id: sha(`${user.id}|${service.id}|${Date.now()}|${runs.length}|${Math.random()}`).slice(0, 12),
    featureId: service.id,
    lab: service.lab,
    at: new Date().toISOString(),
    ms: Math.max(0, Math.round(outcome.ms || 0)),
    ok: !!outcome.ok,
    input,
    truncated,
    ...(outcome.ok
      ? { summary: summariseResult(outcome.result) }
      : { error: String(outcome.error || "failed").slice(0, 300) }),
  };
  runs.push(entry);
  S.put("runlog", runs.length > RUNLOG_MAX ? runs.slice(-RUNLOG_MAX) : runs);
  return entry;
}

export function readRuns(
  store,
  userId,
  { limit = 50, before = null, featureId = null, okOnly = false } = {},
) {
  let runs = (scopeOf(store, userId).get("runlog") || []).slice().reverse();
  if (featureId) runs = runs.filter((r) => r.featureId === featureId);
  if (okOnly) runs = runs.filter((r) => r.ok);
  if (before) runs = runs.filter((r) => r.at < before);
  return runs.slice(0, limit);
}

export function allRuns(store, userId) {
  return scopeOf(store, userId).get("runlog") || [];
}

export function getRun(store, userId, runId) {
  return (scopeOf(store, userId).get("runlog") || []).find((r) => r.id === runId) || null;
}

export function clearRuns(store, userId) {
  scopeOf(store, userId).put("runlog", []);
}
