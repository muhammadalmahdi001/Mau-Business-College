// A37 REG002 — source citation for each mapped requirement. Every requirement can carry one or more citations (document, edition, clause/section/page or https link, optional short quote), added by the
// quality office and verified by a different person against the original text. The register shows each requirement as cited / unverified / uncited, and the gap report lists mapped requirements that have
// no verified citation — an inspector's first question.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  citationLabel,
  citationProblem,
  citationState,
  citationVerifyProblem,
} from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function add(
  actor: { id: string; role: string },
  requirementId: string,
  c: {
    kind: string;
    reference: string;
    document: string;
    version: string;
    quote?: string;
    url?: string;
  },
) {
  if (!mayWrite(actor.role))
    return fail(403, "Only the quality office, registrar or principal can add citations.");
  await requirementOrFail(requirementId);
  const bad = citationProblem(c);
  if (bad) return fail(400, bad);
  const row = await prisma.requirementCitation.create({
    data: {
      requirementId,
      kind: c.kind,
      reference: c.reference.trim(),
      document: c.document.trim(),
      version: c.version.trim(),
      quote: c.quote?.trim() || null,
      url: c.url ?? null,
      addedById: actor.id,
    },
  });
  await audit(actor.id, "REQUIREMENT_CITATION_ADDED", "ComplianceRequirement", requirementId, {
    label: citationLabel(row),
  });
  return row;
}
export async function verify(actor: { id: string; role: string }, id: string, now = new Date()) {
  const c =
    (await prisma.requirementCitation.findUnique({ where: { id } })) ??
    fail(404, "Citation not found.");
  const bad = citationVerifyProblem(actor.id, c.addedById, actor.role);
  if (bad) return fail(403, bad);
  if (c.verifiedAt) return fail(409, "Already verified.");
  await prisma.requirementCitation.update({
    where: { id },
    data: { verifiedById: actor.id, verifiedAt: now },
  });
  await audit(actor.id, "REQUIREMENT_CITATION_VERIFIED", "ComplianceRequirement", c.requirementId, {
    id,
  });
  return { verified: true };
}
export async function remove(actor: { id: string; role: string }, id: string) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const c =
    (await prisma.requirementCitation.findUnique({ where: { id } })) ??
    fail(404, "Citation not found.");
  await prisma.requirementCitation.delete({ where: { id } });
  await audit(actor.id, "REQUIREMENT_CITATION_REMOVED", "ComplianceRequirement", c.requirementId, {
    id,
  });
  return { removed: true };
}
export async function listFor(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const cs = await prisma.requirementCitation.findMany({
    where: { requirementId },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  return {
    state: citationState(cs),
    citations: cs.map((c) => ({ ...c, label: citationLabel(c) })),
  };
}
export async function gaps(actor: { role: string }) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const mapped = await prisma.complianceMapping.groupBy({
      by: ["requirementId"],
      _count: { _all: true },
    }),
    ids = mapped.map((m) => m.requirementId),
    cs = await prisma.requirementCitation.findMany({
      where: { requirementId: { in: ids } },
      select: { requirementId: true, verifiedAt: true },
      take: 20_000,
    });
  const reqs = await prisma.complianceRequirement.findMany({
    where: { id: { in: ids } },
    select: { id: true, regulator: true, requirement: true, mandatory: true },
    take: 2000,
  });
  const rows = reqs
    .map((r) => ({ ...r, state: citationState(cs.filter((c) => c.requirementId === r.id)) }))
    .filter((r) => r.state !== "verified");
  return {
    mappedRequirements: reqs.length,
    withoutVerifiedCitation: rows.length,
    rows: rows.slice(0, 200),
  };
}
