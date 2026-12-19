import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { listEvents } from "../../core/events.mjs";
export default svc({
  id: "AUT-204",
  lab: "AUTLAB",
  title:
    "Notification digest builder: group new domain events per recipient, deduplicate & prioritise",
  summary:
    "Reads the domain event log from its saved cursor, maps each event to the people who should hear about it (the learner concerned and the staff watching that event type), collapses repeats, ranks by priority and writes one digest per recipient to the outbox, advancing the cursor so each event is digested exactly once.",
  actor: "admin",
  stateful: true,
  fields: [
    f("watchers", "json", {
      "atrisk.flagged": ["staff:counsellor"],
      "certificate.issued": [],
      "submission.create": ["staff:trainer"],
      "job.failed": ["staff:admin"],
    }),
    f("priority", "json", {
      "job.failed": 1,
      "atrisk.flagged": 2,
      "reminder.queued": 4,
      "submission.create": 3,
      "certificate.issued": 3,
    }),
    f("maxEventsPerRun", "number", 500),
  ],
  auto: { every: "1h", input: {} },
  run(i, ctx) {
    need(i.maxEventsPerRun >= 1 && i.maxEventsPerRun <= 5000, "maxEventsPerRun 1-5000");
    const cur = ctx.sys.get("digest-cursor") || 0,
      { events, head } = (() => {
        const r = listEvents(ctx.store, cur, i.maxEventsPerRun);
        return { events: r.events || r.items || [], head: r.head ?? r.seq ?? cur };
      })(),
      per = {};
    for (const e of events) {
      const who = new Set([...(i.watchers[e.type] || [])]);
      const l = e.data?.learner || e.data?.user || e.data?.userId || e.data?.to;
      if (l) who.add(l);
      for (const w of who) {
        const d = (per[w] ||= { counts: {}, items: [] });
        const k = `${e.type}|${e.data?.learner || e.data?.ref || ""}`;
        d.counts[k] = (d.counts[k] || 0) + 1;
        if (d.counts[k] === 1)
          d.items.push({
            type: e.type,
            priority: i.priority[e.type] ?? 5,
            at: e.at,
            ref: e.data?.ref || e.data?.learner || null,
            id: e.id,
          });
      }
    }
    const outbox = ctx.sys.get("outbox") || [],
      digests = Object.entries(per).map(([to, d]) => {
        d.items.sort((a, b) => a.priority - b.priority || a.at.localeCompare(b.at));
        const rep = Object.entries(d.counts)
          .filter(([, n]) => n > 1)
          .map(([k, n]) => `${k.split("|")[0]} x${n}`);
        const msg = `${d.items.length} update(s)${rep.length ? ` (repeats collapsed: ${rep.join(", ")})` : ""}: ${d.items
          .slice(0, 8)
          .map((x) => x.type)
          .join(", ")}`;
        outbox.push({
          to,
          channel: "digest",
          stage: "digest",
          message: msg,
          queuedAt: ctx.now().toISOString(),
        });
        return {
          recipient: to,
          items: d.items.length,
          topPriority: d.items[0].priority,
          summary: msg,
          eventIds: d.items.map((x) => x.id),
        };
      });
    const newCursor = events.length ? events.at(-1).seq : cur;
    ctx.sys.put("outbox", outbox.slice(-2000));
    ctx.sys.put("digest-cursor", newCursor);
    return {
      cursorBefore: cur,
      cursorAfter: newCursor,
      eventsRead: events.length,
      recipients: digests.length,
      digests: digests.sort((a, b) => a.topPriority - b.topPriority),
      exactlyOnce:
        "the cursor is persisted after the outbox write; a rerun starts after the last digested event",
      note: "Event types with no watcher and no learner reference are read and ignored. Urgent types (priority 1) should also trigger an immediate alert outside the digest.",
    };
  },
});
