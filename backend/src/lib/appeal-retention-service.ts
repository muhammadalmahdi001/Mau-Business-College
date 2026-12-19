// A40 APL019 — appeal retention policies. Decided appeals older than the policy (`appeal.retentionYears`, default 6) have their free text, decision text and evidence removed while type, dates and outcome stay for statistics. `plan` is a dry run; `enforce` needs `confirm: true`, skips anything still under an open case or a confidentiality hold, and writes an audit record.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { policy } from "./learning-policy-service.js";
import { REMOVED, retentionCutoff, retentionEligible } from "./a40-apl-rules.js";
const ADMINS = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
type Actor = { id: string; role: string };
async function candidates(now: Date) {
  const years = Number(await policy<number>("appeal.retentionYears")) || 6,
    cutoff = retentionCutoff(years, now),
    rows = await prisma.appeal.findMany({
      where: { status: "decided", decidedAt: { lt: cutoff } },
      select: { id: true, status: true, decidedAt: true, reason: true },
      take: 2000,
    });
  const held = new Set(
    (
      await prisma.appealCase.findMany({
        where: { appealId: { in: rows.map((r) => r.id) }, status: "open" },
        select: { appealId: true },
      })
    ).map((c) => c.appealId),
  );
  return {
    years,
    cutoff,
    rows: rows.filter((r) => retentionEligible(r, cutoff) && !held.has(r.id)),
    held: held.size,
  };
}
export async function plan(actor: Actor, now = new Date()) {
  if (!ADMINS.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const c = await candidates(now);
  return {
    retentionYears: c.years,
    cutoff: c.cutoff,
    eligible: c.rows.length,
    skippedOpenCase: c.held,
    sample: c.rows.slice(0, 10).map((r) => r.id),
  };
}
export async function enforce(actor: Actor, confirm: boolean, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!confirm) return fail(400, "Run the plan first, then confirm.");
  const c = await candidates(now),
    ids = c.rows.map((r) => r.id);
  if (!ids.length) return { anonymised: 0, evidenceDeleted: 0 };
  const [ev] = await prisma.$transaction([
    prisma.appealEvidence.deleteMany({ where: { appealId: { in: ids } } }),
    prisma.appeal.updateMany({
      where: { id: { in: ids } },
      data: { reason: REMOVED, decision: REMOVED, evidenceUrl: null },
    }),
  ]);
  await audit(actor.id, "APPEAL_RETENTION_ENFORCED", "Appeal", "batch", {
    count: ids.length,
    years: c.years,
  });
  return { anonymised: ids.length, evidenceDeleted: ev.count };
}
