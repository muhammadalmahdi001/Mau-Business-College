// A37 REG026 — retention-policy mapping. A requirement that governs how long records are kept (e.g. the Data Protection Act's storage limitation, TVETA record-keeping) is linked to the record classes
// it covers, with the minimum (and optionally maximum) period it demands. The check compares each link with the live retention rule (SEC044): missing rule, period too short or too long, or rule
// switched off — each shown as a finding against the requirement, so the register is evidence of an actual configuration rather than a statement of intent.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { retentionCompliance, retentionLinkProblem } from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function link(
  actor: { id: string; role: string },
  requirementId: string,
  l: { recordClass: string; minDays?: number; maxDays?: number; note?: string },
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  await requirementOrFail(requirementId);
  const bad =
    retentionLinkProblem({ recordClass: l.recordClass, minDays: l.minDays ?? null }) ??
    (l.maxDays !== undefined && l.minDays !== undefined && l.maxDays < l.minDays
      ? "The maximum cannot be below the minimum."
      : null);
  if (bad) return fail(400, bad);
  const row = await prisma.requirementRetentionLink.upsert({
    where: { requirementId_recordClass: { requirementId, recordClass: l.recordClass } },
    create: {
      requirementId,
      recordClass: l.recordClass,
      minDays: l.minDays ?? null,
      maxDays: l.maxDays ?? null,
      note: l.note?.trim() || null,
      createdById: actor.id,
    },
    update: {
      minDays: l.minDays ?? null,
      maxDays: l.maxDays ?? null,
      note: l.note?.trim() || null,
    },
  });
  await audit(actor.id, "REQUIREMENT_RETENTION_LINKED", "ComplianceRequirement", requirementId, {
    recordClass: l.recordClass,
  });
  return row;
}
export async function unlink(actor: { id: string; role: string }, id: string) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const l =
    (await prisma.requirementRetentionLink.findUnique({ where: { id } })) ??
    fail(404, "Link not found.");
  await prisma.requirementRetentionLink.delete({ where: { id } });
  await audit(
    actor.id,
    "REQUIREMENT_RETENTION_UNLINKED",
    "ComplianceRequirement",
    l.requirementId,
    { recordClass: l.recordClass },
  );
  return { removed: true };
}
export async function check(actor: { role: string }, requirementId?: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const links = await prisma.requirementRetentionLink.findMany({
      where: requirementId ? { requirementId } : {},
      take: 1000,
    }),
    rules = await prisma.retentionRule.findMany({ take: 200 });
  const results = retentionCompliance(
    links.map((l) => ({
      requirementId: l.requirementId,
      recordClass: l.recordClass,
      minDays: l.minDays,
      maxDays: l.maxDays,
    })),
    rules.map((r) => ({
      recordClass: r.recordClass,
      retainDays: r.retainDays,
      enabled: r.enabled,
      action: r.action,
    })),
  );
  return {
    links: results.length,
    ok: results.filter((r) => r.ok).length,
    findings: results.filter((r) => !r.ok),
  };
}
