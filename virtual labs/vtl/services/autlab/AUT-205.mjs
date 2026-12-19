import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const DEF = {
  name: "Industrial-attachment approval",
  start: "submitted",
  states: {
    submitted: { sla: 48 },
    hod_review: { sla: 72 },
    registrar_review: { sla: 72 },
    approved: { final: true },
    rejected: { final: true },
  },
  transitions: [
    { from: "submitted", action: "forward", to: "hod_review", role: "trainer" },
    {
      from: "hod_review",
      action: "approve",
      to: "registrar_review",
      role: "trainer",
      guard: { field: "hostConfirmed", equals: true },
    },
    { from: "hod_review", action: "reject", to: "rejected", role: "trainer", requireReason: true },
    { from: "registrar_review", action: "approve", to: "approved", role: "admin" },
    {
      from: "registrar_review",
      action: "reject",
      to: "rejected",
      role: "admin",
      requireReason: true,
    },
  ],
};
export default svc({
  id: "AUT-205",
  lab: "AUTLAB",
  title:
    "Approval workflow engine: state machine with role checks, guards, mandatory reasons & audit trail",
  summary:
    "Runs approval cases through a declarative state machine: each action must be a defined transition from the case's current state, performed by the right role, satisfying its data guard and giving a reason where required. Cases persist, every step is time-stamped with how long the case waited, illegal moves are rejected with the reason and the full history is kept.",
  actor: "admin",
  stateful: true,
  fields: [
    f("definition", "json", DEF),
    f("caseId", "text", "CASE-001"),
    f("data", "json", { learner: "S001", host: "Telco A", hostConfirmed: true }),
    f("actions", "json", [
      { action: "forward", by: "u1", role: "trainer" },
      { action: "approve", by: "u1", role: "trainer" },
      { action: "approve", by: "u9", role: "admin" },
    ]),
    f("startedAt", "text", "2026-10-26T08:00:00Z"),
  ],
  run(i, ctx) {
    const D = i.definition;
    need(
      D.states?.[D.start] &&
        Array.isArray(D.transitions) &&
        D.transitions.every((t) => D.states[t.from] && D.states[t.to]),
      "definition: start state and transitions must reference defined states",
    );
    need(/^[\w-]{1,40}$/.test(i.caseId), "caseId 1-40 chars");
    const key = `wf:case:${i.caseId}`;
    let c = ctx.sys.get(key);
    if (!c)
      c = {
        id: i.caseId,
        workflow: D.name,
        state: D.start,
        data: i.data,
        history: [{ at: i.startedAt, state: D.start, note: "case opened" }],
      };
    c.data = { ...c.data, ...i.data };
    let last = new Date(c.history.at(-1).at).getTime();
    const log = [];
    for (const [n, a] of i.actions.entries()) {
      const st = D.states[c.state];
      if (st.final) {
        log.push({
          step: n + 1,
          action: a.action,
          result: "REJECTED",
          reason: `case is already ${c.state} (final)`,
        });
        continue;
      }
      const t = D.transitions.find((x) => x.from === c.state && x.action === a.action);
      if (!t) {
        log.push({
          step: n + 1,
          action: a.action,
          result: "REJECTED",
          reason: `"${a.action}" is not allowed from "${c.state}" (allowed: ${D.transitions
            .filter((x) => x.from === c.state)
            .map((x) => x.action)
            .join(", ")})`,
        });
        continue;
      }
      if (t.role && a.role !== t.role && a.role !== "admin") {
        log.push({
          step: n + 1,
          action: a.action,
          result: "REJECTED",
          reason: `requires role ${t.role}, got ${a.role}`,
        });
        continue;
      }
      if (t.guard && c.data[t.guard.field] !== t.guard.equals) {
        log.push({
          step: n + 1,
          action: a.action,
          result: "REJECTED",
          reason: `guard failed: ${t.guard.field} must equal ${t.guard.equals}`,
        });
        continue;
      }
      if (t.requireReason && !(a.reason && a.reason.length >= 5)) {
        log.push({
          step: n + 1,
          action: a.action,
          result: "REJECTED",
          reason: "a reason of at least 5 characters is required",
        });
        continue;
      }
      const at = a.at ? new Date(a.at).getTime() : last + 3600e3 * 5,
        waited = Math.round(((at - last) / 3600e3) * 10) / 10;
      c.history.push({
        at: new Date(at).toISOString(),
        from: c.state,
        state: t.to,
        action: a.action,
        by: a.by,
        role: a.role,
        reason: a.reason || null,
        hoursInPreviousState: waited,
        slaBreached: D.states[c.state].sla ? waited > D.states[c.state].sla : false,
      });
      log.push({
        step: n + 1,
        action: a.action,
        result: "OK",
        from: c.state,
        to: t.to,
        hoursWaited: waited,
      });
      c.state = t.to;
      last = at;
    }
    ctx.sys.put(key, c);
    const ids = ctx.sys.get("wf:index") || [];
    if (!ids.includes(i.caseId)) ctx.sys.put("wf:index", [...ids, i.caseId]);
    ctx.audit("workflow.step", i.caseId, { state: c.state });
    return {
      caseId: c.id,
      currentState: c.state,
      final: !!D.states[c.state].final,
      actionLog: log,
      history: c.history,
      slaBreaches: c.history.filter((h) => h.slaBreached).length,
      nextAllowedActions: D.states[c.state].final
        ? []
        : D.transitions
            .filter((t) => t.from === c.state)
            .map((t) => `${t.action} (${t.role || "any"}) -> ${t.to}`),
      note: "The definition is data, so departments can change their approval chain without code changes. Rejected actions never alter the case.",
    };
  },
});
