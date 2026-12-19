import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
import { SECRET } from "../../core/auth.mjs";
export default svc({
  id: "EVL-015",
  lab: "EVLAB",
  title: "Controlled result handoff to the main portal (outbox, ack, reconcile)",
  summary:
    "Creates idempotent, HMAC-signed PRACTICAL_RESULT messages for the portal; records portal acknowledgements; reconciles pending/mismatched/duplicate messages. Messages can never carry an official grade.",
  stateful: true,
  actor: "trainer",
  fields: [
    f("action", "text", "create", "create | ack | reconcile"),
    f("learnerId", "text", "student1"),
    f("unitCode", "text", "SAMPLE-UNIT-01"),
    f("outcome", "text", "COMPETENT", "COMPETENT | NOT_YET_COMPETENT"),
    f("scorePct", "number", 78),
    f("evidenceRoot", "text", ""),
    f("messageId", "text", ""),
    f("portalReceipt", "text", "PORTAL-REC-1"),
    f("portalHash", "text", ""),
  ],
  run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const S = ctx.shared;
    if (i.action === "create") {
      need(
        ["COMPETENT", "NOT_YET_COMPETENT"].includes(i.outcome),
        "outcome must be COMPETENT or NOT_YET_COMPETENT",
      );
      need(i.scorePct >= 0 && i.scorePct <= 100, "scorePct 0-100");
      need(/^[\w.-]{2,40}$/.test(i.unitCode), "invalid unit code");
      const idem = sha(
          `${i.learnerId}|${i.unitCode}|${i.outcome}|${i.scorePct}|${i.evidenceRoot}`,
        ).slice(0, 24),
        exist = S.get(`outbox:idem:${idem}`);
      if (exist)
        return {
          duplicate: true,
          message: S.get(`outbox:msg:${exist}`),
          note: "Idempotent: same result already queued, not duplicated.",
        };
      const conflict = S.keys("outbox:msg:")
        .map((k) => S.get(k))
        .find(
          (m) =>
            m.payload.learnerId === i.learnerId &&
            m.payload.unitCode === i.unitCode &&
            m.payload.outcome !== i.outcome,
        );
      const id = "MSG-" + String(S.keys("outbox:msg:").length + 1).padStart(5, "0"),
        payload = {
          type: "PRACTICAL_RESULT",
          learnerId: i.learnerId,
          unitCode: i.unitCode,
          outcome: i.outcome,
          scorePct: i.scorePct,
          evidenceRoot: i.evidenceRoot || null,
          assessor: ctx.user.id,
          registrarGradeOverwrite: false,
        },
        msg = {
          id,
          payload,
          signature: hmac(SECRET, JSON.stringify(payload)),
          status: "PENDING",
          createdAt: ctx.now().toISOString(),
          conflictsWith: conflict?.id || null,
        };
      S.put(`outbox:msg:${id}`, msg);
      S.put(`outbox:idem:${idem}`, id);
      ctx.audit("handoff.create", id, { unit: i.unitCode });
      return {
        message: msg,
        warning: conflict
          ? `Conflicts with ${conflict.id} (different outcome for same learner/unit): resolve via moderation before sending`
          : null,
      };
    }
    if (i.action === "ack") {
      const m = S.get(`outbox:msg:${i.messageId}`);
      need(m, "Unknown messageId");
      const expected = sha(JSON.stringify(m.payload)).slice(0, 16);
      m.status = i.portalHash && i.portalHash !== expected ? "MISMATCH" : "ACKNOWLEDGED";
      m.ack = { receipt: i.portalReceipt, hash: i.portalHash || null, at: ctx.now().toISOString() };
      S.put(`outbox:msg:${i.messageId}`, m);
      ctx.audit("handoff.ack", i.messageId, { status: m.status });
      return { messageId: m.id, status: m.status, expectedPayloadHash: expected };
    }
    const all = S.keys("outbox:msg:").map((k) => S.get(k));
    return {
      total: all.length,
      acknowledged: all.filter((m) => m.status === "ACKNOWLEDGED").length,
      pending: all.filter((m) => m.status === "PENDING").map((m) => m.id),
      mismatched: all.filter((m) => m.status === "MISMATCH").map((m) => m.id),
      conflicts: all
        .filter((m) => m.conflictsWith)
        .map((m) => ({ id: m.id, conflictsWith: m.conflictsWith })),
      integrity: all.every((m) => m.signature === hmac(SECRET, JSON.stringify(m.payload)))
        ? "all signatures valid"
        : "SIGNATURE FAILURE: outbox tampered",
    };
  },
});
