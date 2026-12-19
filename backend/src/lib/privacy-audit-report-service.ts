// A38 PRV030 — privacy compliance audit reports. One run gathers the evidence the privacy team and auditors need: inventory review coverage, deletion requests answered inside 30 days, training
// completion, processors with a valid agreement, overdue breach notices, processing records reviewed; scores it, stores the report and lists past ones so trends are visible. CSV export included.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { DAY, pct, privacyScore, reviewOverdue, scoreBand } from "./a38-prv-rules.js";
import { compliance } from "./privacy-training-service.js";
import { overdue as breachOverdue } from "./breach-escalation-service.js";
const ALLOWED = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR"];
export async function generate(
  actor: { id: string; role: string },
  periodDays = 365,
  now = new Date(),
) {
  if (!ALLOWED.includes(actor.role)) return fail(403, "Not allowed.");
  if (periodDays < 30 || periodDays > 1095) return fail(400, "Report on 30 to 1095 days.");
  const since = new Date(now.getTime() - periodDays * DAY);
  const [inv, dels, procs, acts, tr, od, incidents] = await Promise.all([
    prisma.fieldInventoryEntry.findMany({ select: { reviewedAt: true }, take: 5000 }),
    prisma.deletionRequest.findMany({ where: { createdAt: { gte: since } }, take: 2000 }),
    prisma.processorRecord.findMany({ where: { status: "active" }, take: 500 }),
    prisma.processingActivity.findMany({ select: { reviewedAt: true }, take: 500 }),
    compliance({ role: "SUPER_ADMIN" }, now),
    breachOverdue({ role: "SUPER_ADMIN" }, now),
    prisma.privacyIncident.findMany({ where: { discoveredAt: { gte: since } }, take: 1000 }),
  ]);
  const answered = dels.filter(
      (d) => d.decidedAt && d.decidedAt.getTime() - d.createdAt.getTime() <= 30 * DAY,
    ).length,
    decidedOrFresh = dels.filter(
      (d) => d.decidedAt || now.getTime() - d.createdAt.getTime() <= 30 * DAY,
    ).length;
  const m = {
    inventoryReviewedPct: pct(
      inv.filter((e) => e.reviewedAt && now.getTime() - e.reviewedAt.getTime() <= 365 * DAY).length,
      inv.length,
    ),
    deletionOnTimePct: pct(
      answered + (decidedOrFresh - dels.filter((d) => d.decidedAt).length),
      dels.length || 0,
    ),
    trainingCompletePct: (tr as { completionPercent: number }).completionPercent,
    processorsDpaOkPct: pct(
      procs.filter((p) => p.dpaSignedOn && (!p.dpaExpiresOn || p.dpaExpiresOn > now)).length,
      procs.length,
    ),
    openIncidentsOverdue: (od as { late: boolean }[]).filter((x) => x.late).length,
    recordsReviewedPct: pct(
      acts.filter((a) => !reviewOverdue(a.reviewedAt, now)).length,
      acts.length,
    ),
  };
  const score = privacyScore(m),
    summary = {
      ...m,
      band: scoreBand(score),
      deletionRequests: dels.length,
      incidents: incidents.length,
      incidentsOpen: incidents.filter((i) => !i.closedAt).length,
      processorsActive: procs.length,
      processingActivities: acts.length,
      findings: findings(m),
    };
  const row = await prisma.privacyAuditReport.create({
    data: { periodDays, summary: summary as never, score, generatedById: actor.id },
  });
  await audit(actor.id, "PRIVACY_AUDIT_REPORT", "PrivacyAuditReport", row.id, { score });
  return { id: row.id, score, ...summary };
}
const findings = (m: Record<string, number>) =>
  [
    m.inventoryReviewedPct < 80 &&
      "Review the data inventory: over a fifth of entries are unreviewed.",
    m.deletionOnTimePct < 90 && "Some deletion requests were not answered within 30 days.",
    m.trainingCompletePct < 90 && "Privacy training completion is below 90%.",
    m.processorsDpaOkPct < 100 && "At least one processor lacks a valid data-processing agreement.",
    m.openIncidentsOverdue > 0 && "A breach notice to the regulator is overdue.",
    m.recordsReviewedPct < 80 && "Processing records need their yearly review.",
  ].filter(Boolean) as string[];
export const history = async (actor: { role: string }) =>
  ALLOWED.includes(actor.role)
    ? (await prisma.privacyAuditReport.findMany({ orderBy: { createdAt: "desc" }, take: 24 })).map(
        (r) => ({ id: r.id, score: r.score, periodDays: r.periodDays, createdAt: r.createdAt }),
      )
    : fail(403, "Not allowed.");
export async function get(actor: { role: string }, id: string) {
  if (!ALLOWED.includes(actor.role)) return fail(403, "Not allowed.");
  return (
    (await prisma.privacyAuditReport.findUnique({ where: { id } })) ?? fail(404, "No such report.")
  );
}
export async function csv(actor: { role: string }, id: string) {
  const r = await get(actor, id);
  const s = (r as { summary: Record<string, unknown> }).summary;
  return [
    "measure,value",
    ...Object.entries(s)
      .filter(([, v]) => typeof v !== "object")
      .map(([k, v]) => `${k},${v}`),
    `score,${(r as { score: number }).score}`,
  ].join("\n");
}
