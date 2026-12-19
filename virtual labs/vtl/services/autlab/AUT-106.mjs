import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-106",
  lab: "AUTLAB",
  title: "Deadline reminder engine (T-7 / T-2 / T-0 / overdue, de-duplicated)",
  summary:
    "For every task deadline, finds learners who have not submitted and queues a reminder at each stage (7 days, 2 days, due day, overdue) exactly once per learner per stage, ready for the portal's notification channel.",
  actor: "admin",
  stateful: true,
  fields: [
    f("deadlines", "json", [
      { taskId: "IPL-048-evidence", due: "2026-10-30T15:00:00Z" },
      { taskId: "SDL-report", due: "2026-10-27T15:00:00Z" },
    ]),
    f("learners", "json", [], "empty = all provisioned/active workspaces"),
    f("stages", "json", [7, 2, 0]),
  ],
  auto: { every: "1h", input: { deadlines: [] } },
  run(i, ctx) {
    const now = ctx.now(),
      prov = ctx.sys.get("provisioned") || {},
      learners = i.learners.length
        ? i.learners
        : Object.keys(prov)
            .filter((k) => prov[k].status === "active" && (prov[k].role || "student") === "student")
            .concat(ctx.store.namespaces("ws:").map((n) => n.slice(3)))
            .filter((x, k, a) => a.indexOf(x) === k);
    const queued = [],
      R = ctx.shared;
    let skipped = 0;
    for (const d of i.deadlines) {
      const due = new Date(d.due);
      need(!Number.isNaN(+due), `bad due date for ${d.taskId}`);
      const days = (due - now) / 864e5,
        stage =
          days < 0
            ? "overdue"
            : days <= 1 && i.stages.includes(0)
              ? "T-0"
              : days <= 2 && i.stages.includes(2)
                ? "T-2"
                : days <= 7 && i.stages.includes(7)
                  ? "T-7"
                  : null;
      if (!stage) continue;
      for (const l of learners) {
        const sub = ctx.store.scope(`ws:${l}`).get(`svc:EVL-004:${d.taskId}`);
        if (sub && sub.versions?.length) {
          skipped++;
          continue;
        }
        const key = `reminder:${l}:${d.taskId}:${stage}`;
        if (R.get(key)) continue;
        const r = {
          learner: l,
          taskId: d.taskId,
          stage,
          due: d.due,
          message:
            stage === "overdue"
              ? `${d.taskId} was due ${d.due.slice(0, 10)}: submit now; late penalties apply (AUT-107)`
              : `${d.taskId} is due ${d.due.slice(0, 16).replace("T", " ")} UTC (${stage}).`,
          queuedAt: now.toISOString(),
          status: "QUEUED",
        };
        R.put(key, r);
        ctx.audit("reminder.queued", key, { stage });
        queued.push({ learner: l, taskId: d.taskId, stage });
      }
    }
    return {
      learnersChecked: learners.length,
      deadlinesChecked: i.deadlines.length,
      queued,
      alreadySubmittedSkipped: skipped,
      note: "Reminders are queued in the shared store; the portal notification service (or AUT-103 subscriber) delivers them.",
    };
  },
});
