// A40 APL006 — appeal evidence attachments. The appellant attaches up to five files (PDF, image, text, DOCX, 10 MB each) to their own open appeal; reviewers on the case and the examination office can list them; confidential appeals hide them from everyone else. Removal is allowed only before a decision.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { evidenceProblem } from "./a40-apl-rules.js";
import { canSee } from "./appeal-confidentiality-service.js";
type Actor = { id: string; role: string };
async function own(user: Actor, appealId: string) {
  const a = await prisma.appeal.findUnique({
    where: { id: appealId },
    select: { id: true, status: true, student: { select: { userId: true } } },
  });
  return a && a.student.userId === user.id ? a : null;
}
export async function attach(
  user: Actor,
  appealId: string,
  e: { fileName: string; url: string; mimeType?: string; size?: number },
) {
  const a = await own(user, appealId);
  if (!a) return fail(404, "Appeal not found.");
  if (a.status === "decided")
    return fail(409, "This appeal is decided: evidence can no longer be added.");
  const n = await prisma.appealEvidence.count({ where: { appealId } }),
    bad = evidenceProblem(e, n);
  if (bad) return fail(400, bad);
  const row = await prisma.appealEvidence.create({
    data: {
      appealId,
      fileName: e.fileName.trim(),
      url: e.url,
      mimeType: e.mimeType ?? null,
      uploadedById: user.id,
    },
  });
  await audit(user.id, "APPEAL_EVIDENCE_ADDED", "Appeal", appealId, { evidenceId: row.id });
  return row;
}
export async function remove(user: Actor, evidenceId: string) {
  const ev = await prisma.appealEvidence.findUnique({ where: { id: evidenceId } });
  if (!ev) return fail(404, "File not found.");
  const a = await own(user, ev.appealId);
  if (!a) return fail(404, "File not found.");
  if (a.status === "decided") return fail(409, "Decided: evidence is kept.");
  await prisma.appealEvidence.delete({ where: { id: evidenceId } });
  await audit(user.id, "APPEAL_EVIDENCE_REMOVED", "Appeal", ev.appealId, { evidenceId });
  return { removed: true };
}
export async function list(user: Actor, appealId: string) {
  if (!(await canSee(user, appealId))) return fail(404, "Appeal not found.");
  return prisma.appealEvidence.findMany({
    where: { appealId },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
}
