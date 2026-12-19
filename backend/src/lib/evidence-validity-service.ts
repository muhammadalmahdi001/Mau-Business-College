// A33 CBA021 — evidence validity decisions: valid / authentic / sufficient / current. Accepting needs a signed declaration, an "authentic" review and a "current" currency review; any failed test rejects with a reason the candidate can act on.
import { prisma } from "./prisma.js";
import { validityOutcome, validityProblem } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail, notify } from "./a33-kit.js";
import { latestAuthenticity } from "./evidence-authenticity-review-service.js";
import { latestCurrency } from "./evidence-currency-service.js";
import { isAuthorised } from "./assessor-authorization-service.js";

export async function decideValidity(
  evidenceId: string,
  input: {
    valid: boolean;
    authentic: boolean;
    sufficient: boolean;
    current: boolean;
    note?: string | null;
  },
  actor: { id: string; role: string },
) {
  const e = await evidenceOf(evidenceId);
  if (
    !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role) &&
    (await prisma.assessorAuthorization.count({ where: { competencyId: e.competencyId } })) &&
    !(await isAuthorised(actor.id, e.competencyId))
  )
    fail(403, "Your assessor authorisation for this competency is missing or has expired.");
  const [decl, auth, cur] = await Promise.all([
    prisma.evidenceAuthenticityDeclaration.findUnique({
      where: { evidenceId },
      select: { id: true },
    }),
    latestAuthenticity(evidenceId),
    latestCurrency(evidenceId),
  ]);
  const bad = validityProblem({
    status: e.status,
    hasDeclaration: !!decl,
    authenticityOutcome: auth?.outcome ?? null,
    currencyStatus: cur?.status ?? null,
    v: input,
    note: input.note ?? null,
  });
  if (bad) fail(409, bad);
  const o = validityOutcome(input);
  const [row] = await prisma.$transaction([
    prisma.evidenceValidityDecision.create({
      data: {
        evidenceId,
        ...input,
        note: input.note?.trim() || null,
        decision: o.decision,
        decidedById: actor.id,
      },
    }),
    prisma.competencyEvidence.update({
      where: { id: evidenceId },
      data: {
        status: o.decision,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote:
          input.note?.trim() ||
          (o.decision === "accepted" ? "Valid, authentic, sufficient and current." : null),
      },
    }),
  ]);
  await notify(
    e.student.userId,
    o.decision === "accepted" ? "Evidence accepted" : "Evidence not accepted",
    o.decision === "accepted"
      ? "Your evidence met all four tests."
      : `Not ${o.failed.join(" / ")}: ${input.note?.trim()}`,
  );
  await audit(actor.id, "EVIDENCE_VALIDITY_DECIDED", "CompetencyEvidence", evidenceId, {
    decision: o.decision,
  });
  return row;
}
export const validityHistory = (evidenceId: string) =>
  prisma.evidenceValidityDecision.findMany({
    where: { evidenceId },
    orderBy: { createdAt: "desc" },
  });
