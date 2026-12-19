// A45 INT015 — human review before consequential decisions: a named person records what they reviewed (evidence, the learner's response), what they found and what they recommend; the case cannot be upheld until the latest review supports it, and an automated flag alone is never enough.
import { prisma } from "./prisma.js";
import {
  reviewProblem,
  decisionGate,
  REVIEW_ROLES,
  FINDINGS,
  RECOMMENDATIONS,
} from "./a45-int-rules.js";
import { count as evidenceCount } from "./investigation-evidence-collection-service.js";
import { requested } from "./student-response-records-service.js";
import { fail, audit, openCase, mustBeRole, caseCtx, type Actor } from "./a45-int-kit.js";

export async function record(
  actor: Actor,
  caseId: string,
  i: {
    finding: string;
    recommendation: string;
    note: string;
    evidenceReviewed: boolean;
    responseReviewed: boolean;
  },
) {
  mustBeRole(
    actor,
    REVIEW_ROLES,
    "Only the registrar, examination office or an administrator can record a case review.",
  );
  const { c } = await openCase(actor, caseId, "full", "review.record");
  if (c.status === "dismissed") fail(409, "This case is closed.");
  const [ev, rq] = await Promise.all([evidenceCount(caseId), requested(caseId)]);
  const bad = reviewProblem(i, { hasEvidence: ev > 0, responseRequested: rq > 0 });
  if (bad) fail(400, bad);
  const row = await prisma.a45IntHumanReview.create({
    data: { caseId, reviewerId: actor.id, ...i, note: i.note.trim() },
  });
  await prisma.integrityCaseEvent.create({
    data: {
      caseId,
      actorId: actor.id,
      action: "human_review",
      note: `${i.finding} → ${i.recommendation}`,
    },
  });
  await audit(actor.id, "int.review.record", "A45IntHumanReview", row.id, {
    caseId,
    finding: i.finding,
  });
  return row;
}
export async function list(actor: Actor, caseId: string) {
  await openCase(actor, caseId, "full", "review.list");
  return prisma.a45IntHumanReview.findMany({
    where: { caseId },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}
/** Called by the case decision path. Throws 409 when a consequential decision lacks human review. */
export async function enforce(caseId: string, to: string) {
  if (to !== "upheld") return;
  const c = await caseCtx(caseId);
  const [reviews, ev] = await Promise.all([
    prisma.a45IntHumanReview.findMany({
      where: { caseId },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    evidenceCount(caseId),
  ]);
  const p = decisionGate({ to, raisedBy: c.raisedBy, evidenceCount: ev, reviews });
  if (p) fail(409, p);
}
export async function readiness(actor: Actor, caseId: string) {
  const { c } = await openCase(actor, caseId, "full", "review.readiness");
  const [reviews, ev, rq] = await Promise.all([
    prisma.a45IntHumanReview.findMany({ where: { caseId }, orderBy: { createdAt: "asc" } }),
    evidenceCount(caseId),
    requested(caseId),
  ]);
  const p = decisionGate({ to: "upheld", raisedBy: c.raisedBy, evidenceCount: ev, reviews });
  return {
    canUphold: !p,
    blocker: p,
    reviews: reviews.length,
    evidence: ev,
    responseRequested: rq > 0,
    options: { findings: FINDINGS, recommendations: RECOMMENDATIONS },
  };
}
