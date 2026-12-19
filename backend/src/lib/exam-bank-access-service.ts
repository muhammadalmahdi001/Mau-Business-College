// A32 EXM043 — question-bank access grants per unit (view or edit, optionally time-limited). Only enforced when exam policy turns grants on.
import { prisma } from "./prisma.js";
import { bankAccess, bankGrantProblem } from "./exam-ops-rules.js";
import { getExamPolicy } from "./exam-policy-service.js";
import { logExamAccess } from "./exam-access-log-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function grantBankAccess(
  input: { userId: string; unitId: string; permission: string; expiresAt?: Date | null },
  actorId: string,
) {
  const bad = bankGrantProblem(input);
  if (bad) fail(400, bad);
  const row = await prisma.examBankGrant.create({
    data: { ...input, expiresAt: input.expiresAt ?? null, grantedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_BANK_ACCESS_GRANTED",
      entityType: "ExamBankGrant",
      entityId: row.id,
      metadata: { unitId: input.unitId, permission: input.permission },
    },
  });
  return row;
}
export async function revokeBankAccess(id: string, actorId: string) {
  const g = await prisma.examBankGrant.findUnique({ where: { id } });
  if (!g || g.revokedAt) return fail(404, "Grant not found.");
  const row = await prisma.examBankGrant.update({ where: { id }, data: { revokedAt: new Date() } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_BANK_ACCESS_REVOKED",
      entityType: "ExamBankGrant",
      entityId: id,
    },
  });
  return row;
}
export async function bankAccessProblem(
  user: { id: string; role: string },
  unitId: string,
  need: "view" | "edit",
): Promise<string | null> {
  const policy = await getExamPolicy();
  if (!policy.bankGrantsRequired) return null;
  const grants = await prisma.examBankGrant.findMany({
    where: { userId: user.id, unitId },
    select: { unitId: true, permission: true, expiresAt: true, revokedAt: true },
    take: 20,
  });
  const ok = bankAccess({ grants, unitId, need, policy, role: user.role, now: new Date() });
  await logExamAccess({
    userId: user.id,
    kind: ok ? "bank_view" : "bank_denied",
    detail: unitId,
    allowed: ok,
  });
  return ok
    ? null
    : "You have not been given access to this unit's question bank. Ask the examinations office.";
}
export async function listBankGrants() {
  return prisma.examBankGrant.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
}
