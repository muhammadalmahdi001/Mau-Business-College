// A38 PRV020 — data breach escalation. Escalating a privacy incident works out the tier from severity, number affected and sensitivity; opens a security incident flagged as touching personal data
// (which starts the A36 regulator countdown); drafts the regulator notice for the response team to approve (a second person); and notifies the right people. The Data Protection Act gives 72 hours from
// discovery. The overdue list shows incidents whose clock has run out without a regulator notice.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { escalationTier, hoursLeft, regulatorDeadline } from "./a38-prv-rules.js";
import { reportIncident } from "./security-incident-report-service.js";
import { proposeNotice } from "./breach-response-service.js";
const TEAM = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR"];
export async function escalate(
  actor: { id: string; role: string },
  incidentId: string,
  o: { specialCategory?: boolean } = {},
  now = new Date(),
) {
  if (!TEAM.includes(actor.role)) return fail(403, "Only the response team can escalate.");
  const inc = await prisma.privacyIncident.findUnique({ where: { id: incidentId } });
  if (!inc) return fail(404, "No such incident.");
  if (inc.escalatedAt) return fail(409, "Already escalated.");
  const tier = escalationTier(inc.severity, inc.affectedCount, !!o.specialCategory),
    deadline = regulatorDeadline(inc.discoveredAt);
  const roles =
    tier === "log"
      ? []
      : tier === "officer"
        ? ["REGISTRAR", "QA_OFFICER"]
        : ["REGISTRAR", "PRINCIPAL", "SUPER_ADMIN", "ICT_ADMIN"];
  let notificationId: string | null = null,
    securityIncidentId: string | null = null;
  if (tier !== "log") {
    const sec = await reportIncident(actor, {
      title: `Privacy: ${inc.title}`.slice(0, 120),
      description: inc.description.length >= 20 ? inc.description : inc.description.padEnd(20, "."),
      category: "data_exposure",
      severity: inc.severity,
      detectedAt: inc.discoveredAt,
      affectsPersonalData: true,
    });
    securityIncidentId = sec.id;
    if (tier === "regulator") {
      const n = await proposeNotice(actor, sec.id, "regulator", { affected: inc.affectedCount });
      notificationId = (n as { id?: string }).id ?? null;
    }
  }
  for (const r of roles)
    for (const u of await activeUsersWithRole(r, 5))
      await notify(
        u,
        `Privacy incident escalated (${tier})`,
        `${inc.title}. ${tier === "regulator" ? `Regulator deadline ${deadline.toISOString().slice(0, 16).replace("T", " ")} UTC.` : ""}`,
      );
  const tl = [
    ...(inc.timeline as unknown[]),
    {
      at: now.toISOString(),
      by: actor.id,
      kind: "escalated",
      note: `Tier ${tier}${securityIncidentId ? `; security incident ${securityIncidentId}` : ""}`,
    },
  ];
  await prisma.privacyIncident.update({
    where: { id: incidentId },
    data: {
      escalatedAt: now,
      regulatorDeadline: tier === "regulator" ? deadline : null,
      notificationId,
      timeline: tl as never,
    },
  });
  await audit(actor.id, "PRIVACY_INCIDENT_ESCALATED", "PrivacyIncident", incidentId, {
    tier,
    securityIncidentId,
  });
  return {
    tier,
    regulatorDeadline: tier === "regulator" ? deadline : null,
    hoursLeft: tier === "regulator" ? hoursLeft(deadline, now) : null,
    securityIncidentId,
    noticeDraftId: notificationId,
  };
}
export async function overdue(actor: { role: string }, now = new Date()) {
  if (!TEAM.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const rows = await prisma.privacyIncident.findMany({
    where: { regulatorDeadline: { not: null }, closedAt: null },
    take: 200,
  });
  const out = [];
  for (const r of rows) {
    const n = r.notificationId
      ? await prisma.breachNotification.findUnique({ where: { id: r.notificationId } })
      : null;
    const sent = n?.status === "sent";
    out.push({
      id: r.id,
      title: r.title,
      deadline: r.regulatorDeadline,
      hoursLeft: hoursLeft(r.regulatorDeadline!, now),
      noticeStatus: n?.status ?? "none",
      late: !sent && r.regulatorDeadline! < now,
    });
  }
  return out.sort((a, b) => a.hoursLeft - b.hoursLeft);
}
