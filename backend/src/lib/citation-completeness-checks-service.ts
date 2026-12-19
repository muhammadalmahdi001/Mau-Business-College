// A45 INT008 — citation completeness checks: a submission's in-text citations are matched to its reference list; cited-but-unlisted sources, listed-but-uncited sources and long quotations with no citation are reported with a score, for the learner to fix before handing in or for the trainer when marking.
import { prisma } from "./prisma.js";
import { checkCitations, citationVerdict } from "./a45-int-rules.js";
import { fail, audit, mustTeachCourse, type Actor } from "./a45-int-kit.js";

async function load(actor: Actor, submissionId: string) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      studentUserId: true,
      textAnswer: true,
      assessment: { select: { courseId: true } },
    },
  });
  if (!s) return fail(404, "Submission not found.");
  if (s.studentUserId !== actor.id) {
    if (!s.assessment) return fail(403, "You cannot check this submission.");
    await mustTeachCourse(actor, s.assessment.courseId);
  }
  return s;
}
export async function check(actor: Actor, submissionId: string) {
  const s = await load(actor, submissionId);
  if (!s.textAnswer || s.textAnswer.trim().length < 50)
    return fail(400, "There is no written text to check (at least 50 characters).");
  const c = checkCitations(s.textAnswer.slice(0, 200_000));
  const row = await prisma.a45IntCitationCheck.create({
    data: {
      submissionId,
      userId: actor.id,
      score: c.score,
      missingReferences: c.missingReferences as never,
      unusedReferences: c.unusedReferences as never,
      uncitedQuotes: c.uncitedQuotes,
    },
  });
  await audit(actor.id, "int.citations.check", "A45IntCitationCheck", row.id, { score: c.score });
  return { id: row.id, ...c, verdict: citationVerdict(c) };
}
/** Checks pasted text without saving it; used by the learner's draft page. */
export function checkText(text: string) {
  if (text.length > 200_000) return fail(400, "Text is too long to check.");
  const c = checkCitations(text);
  return { ...c, verdict: citationVerdict(c) };
}
export async function history(actor: Actor, submissionId: string) {
  await load(actor, submissionId);
  return prisma.a45IntCitationCheck.findMany({
    where: { submissionId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}
