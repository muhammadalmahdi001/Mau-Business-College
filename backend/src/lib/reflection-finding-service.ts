// A35 FDB023 — trainer reflection records: A34 TRN044 already stores a trainer's private reflection journal; this adds the missing link — a reflection can be tied to the survey finding it responds to, so a reflection shows what feedback prompted it and a survey shows that its owner reflected on it. Only the trainer sees their reflection text; QA sees that a reflection exists, not its content.
import { prisma } from "./prisma.js";
import { summaryOf, surveyOf, type Actor } from "./survey-core.js";
import { audit, fail } from "./a35-kit.js";

export async function linkReflection(
  reflectionId: string,
  surveyId: string,
  input: { questionId?: string | null; finding: string },
  actor: Actor,
) {
  const r = await prisma.trainerReflection.findUnique({ where: { id: reflectionId } });
  if (!r || r.trainerUserId !== actor.id) return fail(404, "Reflection not found.");
  if (input.finding.trim().length < 10)
    fail(400, "Describe the finding this reflection responds to (at least 10 characters).");
  const s = await surveyOf(surveyId);
  const sum = await summaryOf(surveyId, actor);
  if (sum.visibility === "none")
    fail(403, sum.note ?? "You can't see this survey's results, so you can't reflect on them yet.");
  if (r.courseId && s.courseId && r.courseId !== s.courseId)
    fail(409, "The reflection is about a different course than this survey.");
  const row = await prisma.reflectionFinding.upsert({
    where: { reflectionId_surveyId: { reflectionId, surveyId } },
    create: {
      reflectionId,
      surveyId,
      questionId: input.questionId ?? null,
      finding: input.finding.trim(),
      createdById: actor.id,
    },
    update: { questionId: input.questionId ?? null, finding: input.finding.trim() },
  });
  await audit(actor.id, "REFLECTION_LINKED_TO_FINDING", "TrainerReflection", reflectionId, {
    surveyId,
  });
  return row;
}
export async function unlinkReflection(reflectionId: string, surveyId: string, actor: Actor) {
  const r = await prisma.trainerReflection.findUnique({ where: { id: reflectionId } });
  if (!r || r.trainerUserId !== actor.id) return fail(404, "Reflection not found.");
  const d = await prisma.reflectionFinding.deleteMany({ where: { reflectionId, surveyId } });
  return { removed: d.count };
}
/** The trainer's own reflections with the findings they answer. */
export async function myLinkedReflections(actor: Actor) {
  const refs = await prisma.trainerReflection.findMany({
    where: { trainerUserId: actor.id },
    select: { id: true, body: true, courseId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const links = await prisma.reflectionFinding.findMany({
    where: { reflectionId: { in: refs.map((r) => r.id) } },
  });
  const surveys = await prisma.survey.findMany({
    where: { id: { in: links.map((l) => l.surveyId) } },
    select: { id: true, title: true },
  });
  const t = new Map(surveys.map((s) => [s.id, s.title]));
  return refs
    .map((r) => ({
      ...r,
      findings: links
        .filter((l) => l.reflectionId === r.id)
        .map((l) => ({
          surveyId: l.surveyId,
          survey: t.get(l.surveyId) ?? "",
          finding: l.finding,
        })),
    }))
    .filter((r) => r.findings.length);
}
/** For quality staff: which surveys have been reflected on, with no reflection text. */
export async function reflectionCoverage(surveyId: string, actor: Actor) {
  if (!["QA_OFFICER", "DEPARTMENT_HEAD", "PRINCIPAL", "SUPER_ADMIN"].includes(actor.role))
    fail(403, "You can't see reflection coverage.");
  const s = await surveyOf(surveyId);
  const n = await prisma.reflectionFinding.count({ where: { surveyId } });
  return { surveyId, title: s.title, reflectionsLinked: n, reflectedOn: n > 0 };
}
