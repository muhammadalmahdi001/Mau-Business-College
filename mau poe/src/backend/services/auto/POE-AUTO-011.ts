import { defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  DAY_MS,
  queueNotification,
  type CorrectiveActionDoc,
  type EvidenceDoc,
  type StaffDoc,
} from "../../runtime/domain";

/**
 * Handles an upload that the scanner quarantined: the evidence is withdrawn from review, the learner is told in neutral
 * language (a scanner can be wrong), QA is told the technical reason, and three quarantines for one learner in 30 days
 * raise a corrective action for a coordinator. Safe to run twice: every notification has a dedupe key.
 */
export default defineService<
  { evidenceId: string; reason: string },
  {
    evidenceId: string;
    learnerNotified: boolean;
    qaNotified: number;
    repeatOffences: number;
    correctiveActionId?: string;
  }
>(
  {
    code: "POE-AUTO-011",
    name: "Handle quarantined uploads and repeated scan failures",
    roles: ["system_admin", "qa_officer", "institution_admin"],
  },
  ({ evidenceId, reason }, ctx) => {
    const rt = needRt(ctx);
    ensure(evidenceId && reason, "evidenceId and reason are required");
    const ev = rt.store.get<EvidenceDoc>(C.evidence, evidenceId);
    if (!ev) throw notFound(`evidence ${evidenceId} not found`);
    const now = ctx.now();
    const nowIso = now.toISOString();
    rt.store.put(C.evidence, evidenceId, {
      ...ev,
      status: "rejected",
      quarantinedReason: reason,
    } as EvidenceDoc);
    rt.store.put(C.quarantine, evidenceId, {
      evidenceId,
      learnerId: ev.learnerId,
      reason,
      at: nowIso,
    });
    const l = queueNotification(
      rt.store,
      {
        to: ev.learnerId,
        channel: "email",
        template: "evidence.quarantined",
        vars: { title: ev.title, portfolioId: ev.portfolioId },
        dedupeKey: `quar-learner:${evidenceId}`,
      },
      nowIso,
    );
    let qa = 0;
    for (const { doc: s } of rt.store.list<StaffDoc>(
      C.staff,
      (x) => x.active && x.roles.includes("qa_officer"),
    ))
      if (
        queueNotification(
          rt.store,
          {
            to: s.id,
            channel: "email",
            template: "evidence.quarantined_qa",
            vars: { evidenceId, reason, learnerId: ev.learnerId },
            dedupeKey: `quar-qa:${evidenceId}:${s.id}`,
            priority: "urgent",
          },
          nowIso,
        ).queued
      )
        qa++;
    const recent = rt.store.list<{ learnerId: string; at: string }>(
      C.quarantine,
      (q) => q.learnerId === ev.learnerId && now.getTime() - Date.parse(q.at) <= 30 * DAY_MS,
    ).length;
    let caId: string | undefined;
    if (recent >= 3) {
      caId = `CA-quar-${ev.learnerId}-${nowIso.slice(0, 7)}`;
      if (!rt.store.version(C.correctiveAction, caId)) {
        const owner =
          rt.store.list<StaffDoc>(
            C.staff,
            (x) => x.active && x.roles.includes("programme_coordinator"),
          )[0]?.id ?? "unassigned";
        rt.store.put(C.correctiveAction, caId, {
          id: caId,
          title: `Review repeated upload quarantines for learner ${ev.learnerId}`,
          ownerId: owner,
          raisedAt: nowIso,
          dueAt: new Date(now.getTime() + 7 * DAY_MS).toISOString(),
          status: "open",
          severity: "major",
        } satisfies CorrectiveActionDoc);
      }
    }
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.quarantine_handled",
      entity: "evidence",
      entityId: evidenceId,
      data: { reason },
    });
    return {
      evidenceId,
      learnerNotified: l.queued,
      qaNotified: qa,
      repeatOffences: recent,
      correctiveActionId: caId,
    };
  },
);
