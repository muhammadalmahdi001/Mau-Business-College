// A35 EXT008 — grade sample review: puts the grade spread of the examiner's sample next to the whole cohort's (bands, mean, pass rate) and says plainly whether the sample is representative, so a skewed sample is noticed before the examiner reports on it. No student identities.
import { gradeDistribution, sampleRepresentative } from "./a35-ext-rules.js";
import { requireGrant } from "./examiner-service.js";
import { cohortOf } from "./examiner-sample-service.js";
import { prisma } from "./prisma.js";

type Actor = { id: string; role: string };
export async function gradeSampleReview(actor: Actor, assessmentId: string) {
  await requireGrant(actor, assessmentId);
  const c = await cohortOf(assessmentId);
  const row = await prisma.examinerSample.findUnique({
    where: { assessmentId_examinerUserId: { assessmentId, examinerUserId: actor.id } },
  });
  const ids = new Set((row?.submissionIds as unknown as string[] | undefined) ?? []);
  const sample = c.subs.filter((s) => ids.has(s.id)).map((s) => s.percent);
  const cohort = c.subs.map((s) => s.percent);
  const rep = sampleRepresentative(sample, cohort);
  return {
    assessmentId,
    hasSample: !!row,
    cohort: gradeDistribution(cohort),
    sample: gradeDistribution(sample),
    passMarkPercent: c.pass,
    representative: rep.ok,
    note: row ? rep.note : "Open the sample first.",
  };
}
