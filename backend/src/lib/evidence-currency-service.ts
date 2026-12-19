// A33 CBA023 — evidence currency review: is the evidence recent enough (default 24 months) for the competency being claimed?
import { prisma } from "./prisma.js";
import { currencyProblem, currencyStatus, DEFAULT_CURRENCY_MONTHS } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail } from "./a33-kit.js";

export async function reviewCurrency(
  evidenceId: string,
  input: { evidenceDate: Date; maxAgeMonths?: number },
  actor: { id: string; role: string },
) {
  await evidenceOf(evidenceId);
  const max = input.maxAgeMonths ?? DEFAULT_CURRENCY_MONTHS,
    now = new Date();
  const bad = currencyProblem({ evidenceDate: input.evidenceDate, maxAgeMonths: max }, now);
  if (bad) fail(400, bad);
  const status = currencyStatus(input.evidenceDate, max, now);
  const row = await prisma.evidenceCurrencyReview.create({
    data: {
      evidenceId,
      evidenceDate: input.evidenceDate,
      maxAgeMonths: max,
      status,
      reviewerId: actor.id,
    },
  });
  await audit(actor.id, "EVIDENCE_CURRENCY_REVIEWED", "CompetencyEvidence", evidenceId, { status });
  return row;
}
export const latestCurrency = (evidenceId: string) =>
  prisma.evidenceCurrencyReview.findFirst({
    where: { evidenceId },
    orderBy: { createdAt: "desc" },
  });
export const staleEvidence = async (competencyId?: string) => {
  const rows = await prisma.evidenceCurrencyReview.findMany({
    where: { status: "stale" },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return competencyId
    ? (
        await Promise.all(
          rows.map(async (r) =>
            (
              await prisma.competencyEvidence.findUnique({
                where: { id: r.evidenceId },
                select: { competencyId: true },
              })
            )?.competencyId === competencyId
              ? r
              : null,
          ),
        )
      ).filter(Boolean)
    : rows;
};
