// A33 EXM027 — blind marking: each candidate gets a random code; the marking list hides names until the marks are reviewed and the codes are revealed.
import { prisma } from "./prisma.js";
import { blindMasks, newBlindCode } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function assignBlindCodes(assessmentId: string, actorId: string) {
  const subs = await prisma.submission.findMany({
    where: { assessmentId },
    select: { studentUserId: true },
  });
  const have = new Map(
    (await prisma.examBlindCode.findMany({ where: { assessmentId } })).map((c) => [
      c.studentId,
      c.code,
    ]),
  );
  const used = new Set(have.values());
  let added = 0;
  for (const s of subs) {
    if (have.has(s.studentUserId)) continue;
    let code = newBlindCode();
    while (used.has(code)) code = newBlindCode();
    used.add(code);
    await prisma.examBlindCode.create({ data: { assessmentId, studentId: s.studentUserId, code } });
    added++; // studentId = the candidate's USER id, matching Submission.studentUserId
  }
  await audit(actorId, "EXAM_BLIND_CODES_ASSIGNED", "Assessment", assessmentId, { added });
  return { added, total: have.size + added };
}
export async function isBlind(assessmentId: string) {
  return (await prisma.examBlindCode.count({ where: { assessmentId, revealedAt: null } })) > 0;
}
/** Marking-list masker: used by listSubmissions' route. Returns the rows unchanged when marking is not blind. */
export async function maskForMarking<
  T extends { id: string; studentUserId: string; studentName?: string | null },
>(assessmentId: string, rows: T[]): Promise<unknown[]> {
  if (!(await isBlind(assessmentId))) return rows;
  const codes = new Map(
    (await prisma.examBlindCode.findMany({ where: { assessmentId, revealedAt: null } })).map(
      (c) => [c.studentId, c.code],
    ),
  );
  return rows.map((r) => {
    const m = blindMasks([{ id: r.id, studentId: r.studentUserId }], codes)[0];
    return { ...r, studentUserId: undefined, studentName: undefined, candidate: m.candidate };
  });
}
export async function revealBlindCodes(assessmentId: string, actorId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const ungraded = await prisma.submission.count({ where: { assessmentId, gradedAt: null } });
  if (ungraded > 0)
    fail(409, `${ungraded} script(s) are still unmarked; finish marking before revealing names.`);
  const r = await prisma.examBlindCode.updateMany({
    where: { assessmentId, revealedAt: null },
    data: { revealedAt: new Date() },
  });
  await audit(actorId, "EXAM_BLIND_CODES_REVEALED", "Assessment", assessmentId, {
    revealed: r.count,
  });
  return { revealed: r.count };
}
