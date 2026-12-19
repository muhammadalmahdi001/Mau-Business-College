// A36 FIL034 — restricted examination-file storage. Files marked restricted_exam (or in the exam category) can be opened only by the exam office, or by an external examiner whose appointment is live for that course and who passes the A35 examiner gate. Everyone else is refused, and every refusal is logged.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { examFileAccess, EXAM_OFFICE, isRestricted } from "./a36-fil-rules.js";
import { gateFor } from "./examiner-access-gate.js";
import { assetOf, metaOf, touch, type Actor } from "./file-core.js";
export async function examinerMayOpen(
  userId: string,
  courseId: string | null,
  now = new Date(),
): Promise<{ ok: boolean; reason: string | null }> {
  const grants = await prisma.examinerAssignment.findMany({
    where: {
      examinerUserId: userId,
      status: "active",
      validFrom: { lte: now },
      validTo: { gte: now },
      ...(courseId ? { OR: [{ courseId }, { courseId: null }] } : {}),
    },
    take: 5,
  });
  if (!grants.length)
    return { ok: false, reason: "No live examiner appointment covers this file." };
  let last: string | null = null;
  for (const g of grants) {
    const d = await gateFor(g, userId, courseId, now);
    if (d.allowed) return { ok: true, reason: null };
    last = d.reason ?? last;
  }
  return { ok: false, reason: last };
}
export async function examDecision(actor: Actor, a: { courseId: string | null }) {
  const grant =
    actor.role === "EXTERNAL_EXAMINER" ? (await examinerMayOpen(actor.id, a.courseId)).ok : false;
  return examFileAccess(actor.role, grant);
}
export async function restrictAsExamFile(actor: Actor, assetId: string, restrict = true) {
  if (!["SUPER_ADMIN", "EXAMINATION_OFFICER"].includes(actor.role))
    return fail(403, "Only the exam office can restrict or release examination files.");
  const a = await assetOf(assetId);
  const m = await metaOf(assetId);
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: restrict
      ? { sensitivity: "restricted_exam", category: "exam", ...touch() }
      : {
          sensitivity: "normal",
          category: m.category === "exam" ? "other" : m.category,
          ...touch(),
        },
  });
  await audit(
    actor.id,
    restrict ? "FILE_EXAM_RESTRICTED" : "FILE_EXAM_RELEASED",
    "MediaAsset",
    a.id,
  );
  return r;
}
export async function listExamFiles(actor: Actor) {
  if (!EXAM_OFFICE.includes(actor.role))
    return fail(403, "Examination files are restricted to the exam office.");
  const metas = await prisma.fileMeta.findMany({
    where: { deletedAt: null, OR: [{ sensitivity: "restricted_exam" }, { category: "exam" }] },
    take: 300,
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: metas.map((m) => m.assetId) } },
    select: { id: true, originalName: true, courseId: true, sizeBytes: true, createdAt: true },
  });
  return assets;
}
export { isRestricted };
