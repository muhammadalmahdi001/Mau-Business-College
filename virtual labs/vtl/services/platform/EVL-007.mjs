import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-007",
  lab: "EVLAB",
  title: "Trainer feedback & resubmission workflow",
  summary:
    "Trainers review a learner's latest submission version, record a decision (competent / resubmit) with comments; resubmit re-opens the task, competent locks it. Decisions are audited and visible to the learner.",
  stateful: true,
  actor: "trainer",
  fields: [
    f("action", "text", "queue", "queue | review"),
    f("learnerId", "text", "student1"),
    f("taskId", "text", "IPL-048-evidence"),
    f("version", "number", 1),
    f("decision", "text", "resubmit", "competent | resubmit"),
    f("comments", "area", "Addressing plan overlaps in Lab VLAN. Re-run VLSM and attach evidence."),
  ],
  run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const ws = ctx.wsOf(i.learnerId);
    if (i.action === "queue")
      return {
        learner: i.learnerId,
        tasks: ws.keys("svc:EVL-004:").map((k) => {
          const s = ws.get(k);
          return {
            taskId: k.slice(12),
            status: s.status,
            latestVersion: s.versions.length,
            awaitingReview: s.status === "submitted",
          };
        }),
      };
    need(i.action === "review", "action must be queue or review");
    need(["competent", "resubmit"].includes(i.decision), "decision must be competent or resubmit");
    need(i.comments.trim().length >= 10, "comments must give the learner actionable feedback");
    const key = `svc:EVL-004:${i.taskId}`,
      S = ws.get(key);
    need(S && S.versions.length, "No submission for this task");
    need(S.status === "submitted", `Task status is "${S.status}": nothing awaiting review`);
    const v = S.versions.find((x) => x.v === i.version);
    need(v, `No version ${i.version}`);
    need(i.version === S.versions.length, "Review the latest version only");
    S.feedback.push({
      version: i.version,
      sha: v.sha.slice(0, 12),
      decision: i.decision,
      comments: i.comments,
      assessor: ctx.user.id,
      at: ctx.now().toISOString(),
    });
    S.status = i.decision === "competent" ? "competent" : "resubmit-requested";
    ws.put(key, S);
    ctx.audit("assessment.decision", `${i.learnerId}/${i.taskId}`, {
      v: i.version,
      decision: i.decision,
    });
    return {
      learner: i.learnerId,
      taskId: i.taskId,
      status: S.status,
      message:
        i.decision === "competent"
          ? "Task locked as COMPETENT."
          : "Learner can now submit a new version.",
      feedbackCount: S.feedback.length,
    };
  },
});
