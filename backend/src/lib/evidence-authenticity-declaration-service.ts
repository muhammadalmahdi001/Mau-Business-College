// A33 CBA010 — evidence authenticity declarations: the candidate signs a fixed statement against each evidence item; acceptance later requires it.
import { prisma } from "./prisma.js";
import { DECLARATION_TEXT, declarationProblem } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail } from "./a33-kit.js";

export const declarationText = () => DECLARATION_TEXT;
export async function signDeclaration(evidenceId: string, statement: string, userId: string) {
  const e = await evidenceOf(evidenceId);
  if (e.student.userId !== userId) fail(403, "This is not your evidence.");
  if (e.status === "accepted") fail(409, "Accepted evidence cannot be re-declared.");
  const bad = declarationProblem(statement);
  if (bad) fail(400, bad);
  const row = await prisma.evidenceAuthenticityDeclaration.upsert({
    where: { evidenceId },
    create: { evidenceId, studentId: e.studentId, statement: statement.trim() },
    update: { statement: statement.trim(), declaredAt: new Date() },
  });
  await audit(userId, "EVIDENCE_DECLARATION_SIGNED", "CompetencyEvidence", evidenceId);
  return row;
}
export const declarationFor = (evidenceId: string) =>
  prisma.evidenceAuthenticityDeclaration.findUnique({ where: { evidenceId } });
export const unsignedEvidence = async (studentUserId: string) => {
  const st = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!st) return [];
  const ev = await prisma.competencyEvidence.findMany({
    where: { studentId: st.id, status: "pending" },
    select: { id: true, description: true },
  });
  const signed = new Set(
    (
      await prisma.evidenceAuthenticityDeclaration.findMany({
        where: { evidenceId: { in: ev.map((x) => x.id) } },
        select: { evidenceId: true },
      })
    ).map((s) => s.evidenceId),
  );
  return ev.filter((x) => !signed.has(x.id));
};
