// A42 PATH017 — certificates for completing a learning path. Issued only when every mandatory step is complete and the path awards one; each has a code that anyone can verify, and can be revoked with a reason.
import { createHmac } from "node:crypto";
import { prisma } from "./prisma.js";
import {
  loadPath,
  stepFacts,
  myFacts,
  titles,
  learnerFacts,
  byStep,
  studentById,
} from "./a42-path-core.js";
import { pathState, certificateEligibility, certCode } from "./a42-path-rules.js";
import { fail, audit, notify, mustManagePath, type Actor } from "./a42-kit.js";
const secret = () => process.env.CERT_SIGNING_SECRET || process.env.JWT_SECRET || "dev-only-secret";
const sign = (pathId: string, studentId: string, code: string) =>
  createHmac("sha256", secret()).update(`${pathId}|${studentId}|${code}`).digest("hex");
export async function setAwarded(actor: Actor, pathId: string, on: boolean) {
  mustManagePath(actor);
  await loadPath(pathId);
  return prisma.pathMeta.upsert({
    where: { pathId },
    create: { pathId, certificateOnCompletion: on, accessOptions: {}, updatedById: actor.id },
    update: { certificateOnCompletion: on, updatedById: actor.id, updatedAt: new Date() },
  });
}
async function issueFor(
  pathId: string,
  studentId: string,
  userId: string,
  programmeId: string,
  now: Date,
) {
  const p = await loadPath(pathId);
  const f = byStep(
    p,
    await learnerFacts(
      studentId,
      userId,
      programmeId,
      p.steps.map((s) => s.unitId),
      now,
    ),
  );
  const s = pathState(stepFacts(p), f, titles(p));
  const existing = await prisma.pathCertificateIssue.findUnique({
    where: { pathId_studentId: { pathId, studentId } },
  });
  const e = certificateEligibility({
    complete: s.complete,
    mandatoryDone: s.mandatoryDone,
    mandatoryTotal: s.mandatoryTotal,
    certificateOnCompletion: !!p.meta?.certificateOnCompletion,
    alreadyIssued: !!existing && !existing.revokedAt,
  });
  if (!e.eligible) return { issued: false as const, reason: e.reason, existing };
  const n = await prisma.pathCertificateIssue.count({ where: { pathId } });
  const code = certCode(pathId, studentId, n + 1);
  const row = existing
    ? await prisma.pathCertificateIssue.update({
        where: { id: existing.id },
        data: { revokedAt: null, code, hash: sign(pathId, studentId, code), issuedAt: now },
      })
    : await prisma.pathCertificateIssue.create({
        data: { pathId, studentId, code, hash: sign(pathId, studentId, code), issuedAt: now },
      });
  await notify(userId, "Path certificate", `You completed ${p.title}. Certificate code ${code}.`);
  return { issued: true as const, certificate: row };
}
export async function claim(actor: Actor, pathId: string) {
  const { student } = await myFacts(actor, await loadPath(pathId));
  const full = await studentById(student.id);
  const r = await issueFor(pathId, student.id, student.userId, full.programmeId, new Date());
  if (r.issued)
    await audit(actor.id, "path.certificate.issue", "LearningPath", pathId, {
      code: r.certificate.code,
    });
  return r;
}
export async function verify(code: string) {
  const c = await prisma.pathCertificateIssue.findUnique({
    where: { code: code.trim().toUpperCase() },
  });
  if (!c) return { valid: false, reason: "No certificate has that code." };
  if (c.revokedAt) return { valid: false, reason: "This certificate was revoked." };
  if (sign(c.pathId, c.studentId, c.code) !== c.hash)
    return { valid: false, reason: "The certificate record does not match its signature." };
  const [p, s] = await Promise.all([
    prisma.learningPath.findUnique({ where: { id: c.pathId }, select: { title: true } }),
    prisma.student.findUnique({ where: { id: c.studentId }, select: { fullName: true } }),
  ]);
  return { valid: true, path: p?.title ?? "", holder: s?.fullName ?? "", issuedAt: c.issuedAt };
}
export async function revoke(actor: Actor, code: string, reason: string) {
  mustManagePath(actor);
  if (reason.trim().length < 10) return fail(400, "Give a reason (10+ characters).");
  const c = await prisma.pathCertificateIssue.findUnique({ where: { code } });
  if (!c) return fail(404, "Certificate not found.");
  await prisma.pathCertificateIssue.update({
    where: { id: c.id },
    data: { revokedAt: new Date() },
  });
  await audit(actor.id, "path.certificate.revoke", "LearningPath", c.pathId, { code, reason });
  return { revoked: true };
}
export async function mine(actor: Actor) {
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  return st
    ? prisma.pathCertificateIssue.findMany({
        where: { studentId: st.id, revokedAt: null },
        orderBy: { issuedAt: "desc" },
        take: 50,
      })
    : [];
}
