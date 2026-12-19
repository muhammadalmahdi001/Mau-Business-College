import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
const reduce = (state, e) => {
  const parts = String(e.path).split(".");
  let o = state;
  for (const p of parts.slice(0, -1)) o = o[p] ??= {};
  const k = parts.at(-1);
  if (e.op === "set") o[k] = e.value;
  else if (e.op === "inc") o[k] = (o[k] || 0) + (e.value ?? 1);
  else if (e.op === "push") (o[k] ||= []).push(e.value);
  else if (e.op === "delete") delete o[k];
  else throw new VErr(`unknown op ${e.op}`);
  return state;
};
export default svc({
  id: "SIM-003",
  lab: "SIMCORE",
  title: "Scenario session persistence & crash recovery",
  summary:
    "Event-sourced scenario session: every learner action is an appended event; state is rebuilt by replay, checkpoints carry a state hash, and resume verifies recovery matches the last checkpoint (detects corruption).",
  stateful: true,
  fields: [
    f("action", "text", "start", "start | apply | checkpoint | resume | status"),
    f("sessionId", "text", "sess-1"),
    f("event", "json", { op: "inc", path: "budget.spent", value: 1200 }),
    f("initial", "json", { budget: { limit: 5000, spent: 0 } }),
  ],
  run(i, ctx) {
    need(/^[\w-]{1,40}$/.test(i.sessionId), "sessionId: letters, digits, - or _");
    const key = `svc:SIM-003:${i.sessionId}`;
    let S = ctx.ws.get(key);
    const replay = (s) => {
        let st = structuredClone(s.initial);
        s.events.forEach((e) => reduce(st, e));
        return st;
      },
      h = (x) => sha(JSON.stringify(x)).slice(0, 16);
    if (i.action === "start") {
      need(!S, "Session already exists: use resume or choose another id");
      S = { initial: i.initial, events: [], checkpoints: [], created: ctx.now().toISOString() };
      ctx.ws.put(key, S);
      return { started: i.sessionId, state: S.initial };
    }
    need(S, "Unknown session: start it first");
    if (i.action === "apply") {
      reduce(replay(S), i.event);
      S.events.push({ ...i.event, seq: S.events.length + 1, at: ctx.now().toISOString() });
      ctx.ws.put(key, S);
      ctx.audit("sim.event", i.sessionId, { seq: S.events.length });
      return { seq: S.events.length, state: replay(S) };
    }
    if (i.action === "checkpoint") {
      const st = replay(S);
      S.checkpoints.push({ seq: S.events.length, hash: h(st) });
      ctx.ws.put(key, S);
      return { checkpoint: S.checkpoints.at(-1) };
    }
    if (i.action === "resume") {
      const st = replay(S),
        cp = S.checkpoints.at(-1);
      let verdict = "no checkpoint to verify against";
      if (cp) {
        const partial = structuredClone(S.initial);
        S.events.slice(0, cp.seq).forEach((e) => reduce(partial, e));
        verdict =
          h(partial) === cp.hash
            ? `recovery verified against checkpoint at event ${cp.seq}`
            : "RECOVERY MISMATCH: stored events no longer reproduce the checkpoint (corruption)";
      }
      return {
        eventsReplayed: S.events.length,
        state: st,
        verdict,
        resumableFromSeq: S.events.length,
      };
    }
    return {
      events: S.events.length,
      checkpoints: S.checkpoints,
      state: replay(S),
      created: S.created,
    };
  },
});
