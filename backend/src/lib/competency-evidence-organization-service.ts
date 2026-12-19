// A46 AI033 — AI-assisted competency-evidence organisation: groups a student's evidence by the competency's elements, counts accepted, current evidence and the kinds of evidence, lists what is missing, out of date or unreviewed, and gives an assessor a ready/gaps/empty verdict. The grouping is rule-based and repeatable; the bundle is saved so an assessor can see what they were shown.
import * as K from "./a46-ai-kit.js";
import { organiseEvidence } from "./a46-ai2-rules.js";

const ASSESSORS = [
  "TRAINER",
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
] as const;
export async function organise(
  actor: K.Actor,
  studentId: string,
  competencyId: string,
  now = new Date(),
) {
  if (!(ASSESSORS as readonly string[]).includes(actor.role))
    return K.fail(403, "Only assessors organise competency evidence.");
  const comp = await K.prisma.competency.findUnique({
    where: { id: competencyId },
    select: { id: true, name: true },
  });
  if (!comp) return K.fail(404, "Competency not found.");
  const [elements, evidence] = await Promise.all([
    K.prisma.competencyElement.findMany({
      where: { competencyId },
      select: { id: true, text: true },
      orderBy: { position: "asc" },
      take: 100,
    }),
    K.prisma.competencyEvidence.findMany({
      where: { studentId, competencyId },
      select: { id: true, description: true, status: true, submittedAt: true, evidenceUrl: true },
      take: 500,
    }),
  ]);
  const items = evidence.map((e) => ({
    id: e.id,
    type: e.evidenceUrl
      ? /\.(mp4|mov|webm)$/i.test(e.evidenceUrl)
        ? "video"
        : /\.(jpe?g|png|gif)$/i.test(e.evidenceUrl)
          ? "photo"
          : "document"
      : "statement",
    elementId: elementOf(
      e.description,
      elements.map((x) => ({ id: x.id, title: x.text })),
    ),
    status: e.status,
    submittedAt: e.submittedAt,
    description: e.description,
  }));
  const bundle = organiseEvidence(
    elements.map((e) => ({ id: e.id, label: e.text })),
    items,
    now,
  );
  const row = await K.prisma.a46EvidenceBundle.create({
    data: {
      studentId,
      competencyId,
      bundle: K.j(bundle),
      verdict: bundle.verdict,
      createdById: actor.id,
    },
  });
  return { bundleId: row.id, competency: comp.name, ...bundle };
}
/** Evidence is linked to an element when its description names the element's title (case-insensitive); otherwise it stays unassigned for the assessor. */
const elementOf = (desc: string, els: { id: string; title: string }[]) =>
  els.find((e) => desc.toLowerCase().includes(e.title.toLowerCase()))?.id ?? null;
export async function history(actor: K.Actor, studentId: string, competencyId: string) {
  if (!(ASSESSORS as readonly string[]).includes(actor.role))
    return K.fail(403, "Only assessors see evidence bundles.");
  return K.prisma.a46EvidenceBundle.findMany({
    where: { studentId, competencyId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, verdict: true, createdAt: true, createdById: true },
  });
}
