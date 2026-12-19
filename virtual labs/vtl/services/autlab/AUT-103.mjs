import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { listEvents } from "../../core/events.mjs";
export default svc({
  id: "AUT-103",
  lab: "AUTLAB",
  title: "Event bus: schema-checked fan-out with retries and dead-letter queue",
  summary:
    "Reads the domain event log from a persisted cursor and delivers each event to every matching subscriber inbox after validating the required data keys; failures are retried with a counter and moved to a dead-letter queue after the maximum attempts.",
  actor: "admin",
  stateful: true,
  fields: [
    f("subscribers", "json", [
      {
        name: "portal-sync",
        types: ["handoff.create", "handoff.ack", "certificate.issued"],
        requires: ["id"],
      },
      { name: "early-warning", types: ["autograde.result", "atrisk.flagged"], requires: [] },
      { name: "audit-all", types: ["*"], requires: [] },
    ]),
    f("maxAttempts", "number", 3),
    f("batch", "number", 200),
  ],
  auto: { every: "1m", input: {} },
  run(i, ctx) {
    need(i.maxAttempts >= 1 && i.maxAttempts <= 10, "maxAttempts 1-10");
    const S = ctx.sys;
    let delivered = 0,
      retried = 0,
      dead = 0;
    const cur = S.get("bus:cursor") || 0,
      { head, events } = listEvents(ctx.store, cur, i.batch);
    const pending = S.get("bus:pending") || [];
    for (const e of events)
      for (const s of i.subscribers)
        if (s.types.includes("*") || s.types.includes(e.type))
          pending.push({ sub: s.name, seq: e.seq, attempts: 0 });
    const keep = [],
      byseq = new Map(events.map((e) => [e.seq, e]));
    for (const p of pending) {
      const e = byseq.get(p.seq) || listEvents(ctx.store, p.seq - 1, 1).events[0],
        s = i.subscribers.find((x) => x.name === p.sub);
      if (!e || !s) continue;
      const missing = (s.requires || []).filter(
        (k) => e.data?.[k] === undefined && e[k] === undefined,
      );
      if (missing.length) {
        p.attempts++;
        p.lastError = `missing ${missing.join(", ")}`;
        if (p.attempts >= i.maxAttempts) {
          const dlq = S.get("bus:dead") || [];
          dlq.push({ ...p, type: e.type, deadAt: ctx.now().toISOString() });
          S.put("bus:dead", dlq.slice(-500));
          dead++;
        } else {
          keep.push(p);
          retried++;
        }
        continue;
      }
      const key = `inbox:${p.sub}`,
        box = ctx.shared.get(key) || [];
      if (!box.some((x) => x.seq === e.seq)) {
        box.push({ seq: e.seq, id: e.id, type: e.type, at: e.at, data: e.data });
        ctx.shared.put(key, box.slice(-1000));
      }
      delivered++;
    }
    S.put("bus:pending", keep);
    S.put("bus:cursor", events.length ? events.at(-1).seq : cur);
    return {
      cursorFrom: cur,
      cursorTo: events.length ? events.at(-1).seq : cur,
      eventLogHead: head,
      eventsRead: events.length,
      delivered,
      retriedLater: retried,
      deadLettered: dead,
      deadLetterSize: (S.get("bus:dead") || []).length,
      backlog: keep.length,
    };
  },
});
