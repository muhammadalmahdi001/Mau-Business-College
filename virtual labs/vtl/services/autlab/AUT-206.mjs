import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-206",
  lab: "AUTLAB",
  title: "Workflow SLA sweeper: find stalled approval cases, escalate by level & queue reminders",
  summary:
    "Scans every open approval case held by the workflow engine, compares the time in the current state with that state's SLA, escalates in levels (reminder to the approver, then their supervisor, then the head of institution) at set multiples of the SLA, queues each escalation exactly once and reports ageing buckets, so no request silently waits forever.",
  actor: "admin",
  stateful: true,
  fields: [
    f(
      "definitionSla",
      "json",
      { submitted: 48, hod_review: 72, registrar_review: 72 },
      "hours per state; blank = from case history",
    ),
    f("levels", "json", [
      { multiple: 1, to: "approver", label: "reminder" },
      { multiple: 2, to: "supervisor", label: "escalation" },
      { multiple: 4, to: "head-of-institution", label: "critical escalation" },
    ]),
    f("asOf", "text", "", "blank = now"),
  ],
  auto: { every: "15m", input: {} },
  run(i, ctx) {
    const now = i.asOf ? new Date(i.asOf).getTime() : ctx.now().getTime();
    need(!isNaN(now), "asOf must be a valid date-time");
    const ids = ctx.sys.get("wf:index") || [],
      sent = ctx.sys.get("wf:escalations") || {},
      outbox = ctx.sys.get("outbox") || [],
      rows = [],
      queued = [];
    for (const id of ids) {
      const c = ctx.sys.get(`wf:case:${id}`);
      if (!c) continue;
      const sla = i.definitionSla[c.state];
      if (!sla) continue;
      const since = new Date(c.history.at(-1).at).getTime(),
        age = (now - since) / 3600e3,
        mult = age / sla,
        lvl = [...i.levels].sort((a, b) => b.multiple - a.multiple).find((l) => mult >= l.multiple);
      rows.push({
        caseId: id,
        state: c.state,
        hoursInState: Math.round(age * 10) / 10,
        slaHours: sla,
        timesSla: Math.round(mult * 100) / 100,
        level: lvl ? lvl.label : "within SLA",
      });
      if (lvl) {
        const k = `${id}|${c.state}|${lvl.label}`;
        if (!sent[k]) {
          sent[k] = new Date(now).toISOString();
          outbox.push({
            to: lvl.to,
            channel: "email",
            stage: lvl.label,
            message: `Case ${id} has been in "${c.state}" for ${Math.round(age)}h (SLA ${sla}h).`,
            queuedAt: new Date(now).toISOString(),
          });
          queued.push({ caseId: id, to: lvl.to, label: lvl.label });
          ctx.audit("workflow.escalate", id, { label: lvl.label, state: c.state });
        }
      }
    }
    ctx.sys.put("wf:escalations", sent);
    ctx.sys.put("outbox", outbox.slice(-2000));
    const open = rows.length;
    return {
      openCasesScanned: open,
      withinSla: rows.filter((r) => r.level === "within SLA").length,
      ageing: {
        "<1x SLA": rows.filter((r) => r.timesSla < 1).length,
        "1-2x": rows.filter((r) => r.timesSla >= 1 && r.timesSla < 2).length,
        "2-4x": rows.filter((r) => r.timesSla >= 2 && r.timesSla < 4).length,
        ">=4x": rows.filter((r) => r.timesSla >= 4).length,
      },
      escalationsQueuedThisRun: queued,
      cases: rows.sort((a, b) => b.timesSla - a.timesSla),
      note: "Each (case, state, level) escalates once. Final-state cases and states without an SLA are ignored.",
    };
  },
});
