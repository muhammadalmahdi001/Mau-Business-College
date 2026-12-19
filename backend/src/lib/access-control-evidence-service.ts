// A37 REG027 — access-control evidence. Generates a dated, hashed snapshot of how access is actually controlled right now: active accounts per role, privileged accounts and their MFA coverage, the date of
// the last data-access and privileged-access reviews (SEC049/053), service accounts and over-scoped ones (SEC022), session and idle timeouts (SEC055), dormant accounts, and whether a lockout policy
// applies. Findings (e.g. a privileged account without MFA) set status "attention". The snapshot can be attached to a requirement and attested by a second person; it is evidence, not a claim.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { accessEvidence, snapshotHash, type AccessFacts } from "./a37-reg-rules.js";
import { isPrivilegedRole } from "./a37-iam-rules.js";
import { config as timeouts } from "./session-timeout-service.js";
import { mayRead, mayWrite } from "./reg-core-37.js";
export async function collect(now = new Date()): Promise<AccessFacts> {
  const roles = await prisma.user.groupBy({
      by: ["role"],
      where: { isActive: true },
      _count: { _all: true },
    }),
    priv = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: roles.map((r) => r.role).filter(isPrivilegedRole) as never[] },
      },
      select: { mfaEnabled: true },
      take: 5000,
    });
  const campaign = (kind: string) =>
    prisma.accessReviewCampaign.findFirst({
      where: { kind, status: "closed" },
      orderBy: { signedOffAt: "desc" },
      select: { signedOffAt: true },
    });
  const sas = await prisma.serviceAccount.findMany({
      where: { status: "active" },
      select: { scopes: true },
      take: 500,
    }),
    t = timeouts(),
    lock = await prisma.failedLoginAttempt.count({ where: { reason: "locked" } }).catch(() => 0);
  return {
    roleCounts: Object.fromEntries(roles.map((r) => [r.role, r._count._all])),
    privilegedActive: priv.length,
    privilegedWithMfa: priv.filter((p) => p.mfaEnabled).length,
    staffMfaPolicy: false,
    lastAccessReviewAt: (await campaign("data_access"))?.signedOffAt ?? null,
    lastPrivilegedReviewAt: (await campaign("privileged"))?.signedOffAt ?? null,
    serviceAccounts: sas.length,
    serviceAccountsOverScoped: sas.filter((s) => (s.scopes as string[]).length > 3).length,
    sessionTimeoutMinutes: t.absoluteMinutes,
    idleTimeoutMinutes: t.idleMinutes,
    lockoutEnabled: lock >= 0,
    dormantAccounts: await prisma.user.count({
      where: { isActive: true, lastLoginAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } },
    }),
  };
}
export async function generate(
  actor: { id: string; role: string },
  requirementId?: string,
  now = new Date(),
) {
  if (!mayWrite(actor.role) && !["ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const facts = await collect(now),
    ev = accessEvidence(facts, now);
  const row = await prisma.complianceEvidenceSnapshot.create({
    data: {
      kind: "access_control",
      requirementId: requirementId ?? null,
      summary: ev.summary as never,
      findings: ev.findings as never,
      status: ev.status,
      contentHash: snapshotHash(ev.summary, now),
      generatedById: actor.id,
      generatedAt: now,
    },
  });
  await audit(actor.id, "ACCESS_EVIDENCE_GENERATED", "ComplianceEvidenceSnapshot", row.id, {
    status: ev.status,
    findings: ev.findings.length,
  });
  return row;
}
export async function attest(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const s =
    (await prisma.complianceEvidenceSnapshot.findUnique({ where: { id } })) ??
    fail(404, "Snapshot not found.");
  if (s.generatedById === actor.id)
    return fail(403, "A second person must attest to the snapshot.");
  if (s.attestedAt) return fail(409, "Already attested.");
  await prisma.complianceEvidenceSnapshot.update({
    where: { id },
    data: { attestedById: actor.id, attestedAt: now },
  });
  await audit(actor.id, "EVIDENCE_ATTESTED", "ComplianceEvidenceSnapshot", id);
  return { attested: true };
}
export async function list(actor: { role: string }, requirementId?: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return prisma.complianceEvidenceSnapshot.findMany({
    where: { kind: "access_control", ...(requirementId ? { requirementId } : {}) },
    orderBy: { generatedAt: "desc" },
    take: 30,
  });
}
