// A37 REG004 — regulatory applicability status. For each requirement the institution records whether it applies (applicable / not applicable / conditional / under review), the reason, and what a
// conditional requirement applies to (programmes, study modes, facilities). "Not applicable" and "conditional" need a written reason; a mandatory requirement can only be declared not applicable by
// the principal. Decisions are dated, show their history, and go stale after 12 months. Requirements still "under review" are listed so nothing is silently assumed.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { applicabilityProblem, applicabilityStale } from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function decide(
  actor: { id: string; role: string },
  requirementId: string,
  d: { status: string; reason?: string; appliesTo?: string[] },
  now = new Date(),
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const r = await requirementOrFail(requirementId),
    bad = applicabilityProblem(
      { status: d.status, reason: d.reason ?? "", appliesTo: d.appliesTo ?? [] },
      { mandatory: r.mandatory, role: actor.role },
    );
  if (bad) return fail(400, bad);
  const prev = await prisma.requirementApplicability.findUnique({ where: { requirementId } }),
    data = {
      status: d.status,
      reason: d.reason?.trim() || null,
      appliesTo: (d.appliesTo ?? []) as never,
      decidedById: actor.id,
      decidedAt: now,
      reviewDue: new Date(now.getTime() + 365 * 86_400_000),
    };
  const row = await prisma.requirementApplicability.upsert({
    where: { requirementId },
    create: { requirementId, ...data },
    update: data,
  });
  await audit(actor.id, "REQUIREMENT_APPLICABILITY_SET", "ComplianceRequirement", requirementId, {
    from: prev?.status ?? null,
    to: d.status,
    reason: d.reason ?? null,
  });
  return row;
}
export async function get(actor: { role: string }, requirementId: string, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.requirementApplicability.findUnique({ where: { requirementId } });
  return a
    ? { ...a, stale: applicabilityStale(a.decidedAt, 365, now) }
    : { status: "under_review", reason: null, appliesTo: [], stale: false, decided: false };
}
export async function overview(actor: { role: string }, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const reqs = await prisma.complianceRequirement.findMany({
      select: { id: true, regulator: true, requirement: true, mandatory: true },
      take: 3000,
    }),
    as = await prisma.requirementApplicability.findMany({ take: 3000 }),
    by = new Map(as.map((a) => [a.requirementId, a]));
  const tally: Record<string, number> = {
    applicable: 0,
    not_applicable: 0,
    conditional: 0,
    under_review: 0,
  };
  const stale: string[] = [],
    undecided: { id: string; regulator: string; requirement: string; mandatory: boolean }[] = [];
  for (const r of reqs) {
    const a = by.get(r.id);
    if (!a) {
      tally.under_review++;
      undecided.push(r);
      continue;
    }
    tally[a.status]++;
    if (applicabilityStale(a.decidedAt, 365, now)) stale.push(r.id);
  }
  return {
    total: reqs.length,
    ...tally,
    staleDecisions: stale.length,
    undecidedMandatory: undecided.filter((u) => u.mandatory).length,
    undecided: undecided.slice(0, 100),
  };
}
