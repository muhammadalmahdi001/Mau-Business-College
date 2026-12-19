// A37 REG005 — requirement-to-feature mapping. A requirement is linked to the LMS feature codes that deliver it (e.g. ODPC data-protection → SEC019 field encryption, SEC044 retention). Codes must exist in the
// feature register (generated catalogue), so an inspector can be shown "this requirement is met by these capabilities". The coverage report lists requirements with no feature, and mandatory ones first.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { featureCoverage, featureMapProblem } from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
import { FEATURE_CATALOGUE as CAT } from "./feature-catalogue.js";
export async function map(
  actor: { id: string; role: string },
  requirementId: string,
  featureCode: string,
  note?: string,
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  await requirementOrFail(requirementId);
  const code = featureCode.trim().toUpperCase(),
    bad = featureMapProblem(
      code,
      CAT,
      (
        await prisma.requirementFeatureMapping.findMany({
          where: { requirementId },
          select: { featureCode: true },
        })
      ).map((m) => m.featureCode),
    );
  if (bad) return fail(400, bad);
  const row = await prisma.requirementFeatureMapping.create({
    data: { requirementId, featureCode: code, note: note?.trim() || null, createdById: actor.id },
  });
  await audit(actor.id, "REQUIREMENT_FEATURE_MAPPED", "ComplianceRequirement", requirementId, {
    featureCode: code,
  });
  return { ...row, feature: CAT[code] };
}
export async function unmap(actor: { id: string; role: string }, id: string) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const m =
    (await prisma.requirementFeatureMapping.findUnique({ where: { id } })) ??
    fail(404, "Mapping not found.");
  await prisma.requirementFeatureMapping.delete({ where: { id } });
  await audit(actor.id, "REQUIREMENT_FEATURE_UNMAPPED", "ComplianceRequirement", m.requirementId, {
    featureCode: m.featureCode,
  });
  return { removed: true };
}
export async function forRequirement(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.requirementFeatureMapping.findMany({
      where: { requirementId },
      orderBy: { featureCode: "asc" },
      take: 100,
    })
  ).map((m) => ({ ...m, feature: CAT[m.featureCode] ?? "(removed from register)" }));
}
export async function forFeature(actor: { role: string }, featureCode: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const ms = await prisma.requirementFeatureMapping.findMany({
    where: { featureCode: featureCode.toUpperCase() },
    take: 100,
  });
  const rs = await prisma.complianceRequirement.findMany({
    where: { id: { in: ms.map((m) => m.requirementId) } },
    select: { id: true, regulator: true, requirement: true },
    take: 100,
  });
  return { featureCode, feature: CAT[featureCode.toUpperCase()] ?? null, requirements: rs };
}
export async function coverage(actor: { role: string }) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const reqs = await prisma.complianceRequirement.findMany({
      select: { id: true, mandatory: true, regulator: true, requirement: true },
      take: 3000,
    }),
    maps = await prisma.requirementFeatureMapping.findMany({
      select: { requirementId: true },
      take: 20_000,
    });
  const c = featureCoverage(reqs, maps);
  return {
    ...c,
    unmappedMandatoryDetail: reqs.filter((r) => c.unmappedMandatory.includes(r.id)).slice(0, 100),
  };
}
export const searchCatalogue = (actor: { role: string }, q: string) =>
  mayRead(actor.role)
    ? Object.entries(CAT)
        .filter(([c, n]) => `${c} ${n}`.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 30)
        .map(([code, name]) => ({ code, name }))
    : fail(403, "Not allowed.");
