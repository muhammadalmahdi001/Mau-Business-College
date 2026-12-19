// Append-only domain event log: the integration seam for the main portal (pull via /api/v1/portal/events, or push via AUT-104).
import { sha } from "./util.mjs";
const pad = (n) => String(n).padStart(8, "0");
export const PUBLISHED = new Set([
  "submission.create",
  "assessment.decision",
  "handoff.create",
  "handoff.ack",
  "evidence.register",
  "job.run",
  "job.failed",
  "autograde.result",
  "workspace.provisioned",
  "reminder.queued",
  "certificate.issued",
  "atrisk.flagged",
  "portal.roster",
]);
export function emit(store, type, data = {}, actor = "system", now = new Date()) {
  const S = store.scope("events");
  const seq = (S.get("seq") || 0) + 1;
  const e = { seq, id: `EV-${pad(seq)}`, type, actor, at: now.toISOString(), data };
  e.digest = sha(JSON.stringify([e.seq, e.type, e.at, e.data])).slice(0, 16);
  S.put(`ev:${pad(seq)}`, e);
  S.put("seq", seq);
  return e;
}
export const listEvents = (store, after = 0, limit = 200) => {
  const S = store.scope("events"),
    seq = S.get("seq") || 0,
    out = [];
  for (let n = after + 1; n <= seq && out.length < limit; n++) {
    const e = S.get(`ev:${pad(n)}`);
    if (e) out.push(e);
  }
  return { head: seq, events: out };
};
