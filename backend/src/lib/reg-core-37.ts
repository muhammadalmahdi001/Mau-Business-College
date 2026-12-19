// A37 REG — shared lookups for the compliance-register services.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { REG_READ, REG_ROLES, type Snapshot } from "./a37-reg-rules.js";
export const mayWrite = (role: string) => REG_ROLES.includes(role);
export const mayRead = (role: string) => REG_READ.includes(role);
export const requirementOrFail = async (id: string) =>
  (await prisma.complianceRequirement.findUnique({ where: { id } })) ??
  fail(404, "Requirement not found.");
export const snapshotOf = (r: {
  requirement: string;
  regulator: string;
  category: string;
  mandatory: boolean;
  sourceDocument: string | null;
  sourceVersion: string | null;
  effectiveFrom: Date | null;
}): Snapshot => ({
  requirement: r.requirement,
  regulator: r.regulator,
  category: r.category,
  mandatory: r.mandatory,
  sourceDocument: r.sourceDocument,
  sourceVersion: r.sourceVersion,
  effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().slice(0, 10) : null,
});
export const evidenceCountOf = async (requirementId: string, evidenceDocUrl: string | null) =>
  (await prisma.evidenceVersion.count({ where: { requirementId } })) + (evidenceDocUrl ? 1 : 0);
export const ownerIdsOf = async (requirementId: string) =>
  await prisma.requirementOwner.findMany({
    where: { requirementId, endedAt: null },
    select: { userId: true, kind: true },
  });
