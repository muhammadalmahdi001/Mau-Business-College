// A38 CMP027 — curriculum document attachments. Syllabi, schemes of work, assessment guides and occupational standards are uploaded once through the normal media endpoint and attached to a programme, unit
// or competency here; type (PDF, Office, text) and size (25 MB) are checked; a new file with the same title becomes the next version and the older ones stay listed. Learners see documents for their own programme.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { docProblem } from "./a38-cmp-rules.js";
const CURR = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "TRAINER",
];
async function scopeProgrammeId(scope: string, id: string): Promise<string | null> {
  if (scope === "programme")
    return (await prisma.programme.findUnique({ where: { id }, select: { id: true } }))?.id ?? null;
  if (scope === "unit")
    return (
      (await prisma.unit.findUnique({ where: { id }, select: { programmeId: true } }))
        ?.programmeId ?? null
    );
  return (
    (await prisma.competency.findUnique({ where: { id }, select: { programmeId: true } }))
      ?.programmeId ?? null
  );
}
export async function attach(
  actor: { id: string; role: string },
  o: { scopeType: string; scopeId: string; assetId: string; title: string; kind: string },
) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.mediaAsset.findUnique({ where: { id: o.assetId } });
  if (!a) return fail(404, "That uploaded file was not found.");
  if (a.ownerUserId !== actor.id && !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "You can only attach files you uploaded.");
  const bad = docProblem(o.scopeType, o.kind, o.title, a.mimeType, a.sizeBytes);
  if (bad) return fail(400, bad);
  if (!(await scopeProgrammeId(o.scopeType, o.scopeId)))
    return fail(404, `That ${o.scopeType} was not found.`);
  const last = await prisma.curriculumDocument.findFirst({
    where: { scopeType: o.scopeType, scopeId: o.scopeId, title: o.title.trim() },
    orderBy: { version: "desc" },
  });
  const row = await prisma.curriculumDocument.create({
    data: {
      scopeType: o.scopeType,
      scopeId: o.scopeId,
      assetId: o.assetId,
      title: o.title.trim(),
      kind: o.kind,
      version: (last?.version ?? 0) + 1,
      uploadedById: actor.id,
    },
  });
  await audit(actor.id, "CURRICULUM_DOCUMENT_ATTACHED", "CurriculumDocument", row.id, {
    scope: o.scopeType,
    version: row.version,
  });
  return row;
}
export const forScope = async (scopeType: string, scopeId: string) => {
  const rows = await prisma.curriculumDocument.findMany({
    where: { scopeType, scopeId },
    orderBy: [{ title: "asc" }, { version: "desc" }],
    take: 200,
  });
  const seen = new Set<string>();
  return rows.map((r) => {
    const latest = !seen.has(r.title);
    seen.add(r.title);
    return { ...r, latest };
  });
};
export async function remove(actor: { id: string; role: string }, id: string) {
  if (!CURR.includes(actor.role)) return fail(403, "Not allowed.");
  const d = await prisma.curriculumDocument.findUnique({ where: { id } });
  if (!d) return fail(404, "No such document.");
  if (
    d.uploadedById !== actor.id &&
    !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role)
  )
    return fail(403, "Only the uploader or the registry can remove it.");
  await prisma.curriculumDocument.delete({ where: { id } });
  await audit(actor.id, "CURRICULUM_DOCUMENT_REMOVED", "CurriculumDocument", id);
  return { removed: id };
}
export async function forLearner(userId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { programmeId: true } });
  if (!st) return fail(403, "This is for enrolled learners.");
  const [units, comps] = await Promise.all([
    prisma.unit.findMany({
      where: { programmeId: st.programmeId },
      select: { id: true },
      take: 300,
    }),
    prisma.competency.findMany({
      where: { programmeId: st.programmeId },
      select: { id: true },
      take: 300,
    }),
  ]);
  const rows = await prisma.curriculumDocument.findMany({
    where: {
      OR: [
        { scopeType: "programme", scopeId: st.programmeId },
        { scopeType: "unit", scopeId: { in: units.map((u) => u.id) } },
        { scopeType: "competency", scopeId: { in: comps.map((c) => c.id) } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      const k = `${r.scopeId}:${r.title}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((r) => ({
      id: r.id,
      title: r.title,
      kind: r.kind,
      scope: r.scopeType,
      version: r.version,
      assetId: r.assetId,
    }));
}
