// A36 SEC046 — data-breach response support, on top of the incident register. For an incident that touches personal data the response team drafts a regulator notice (Data Protection Act s.43; pre-filled from the incident) and a notice to affected people; a SECOND person approves; sending the people's notice delivers it to each affected account, and recording the regulator notice stamps the incident. A countdown shows hours left to the 72-hour deadline. Submitting to the regulator's portal is done by a person; this records and evidences it.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { deliver } from "./delivery-core.js";
import {
  breachNoticeProblem,
  hoursToDeadline,
  noticeApproveProblem,
  noticeSendProblem,
  regulatorText,
  subjectText,
} from "./a36-sec-rules.js";
const TEAM = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"];
const need = (a: { role: string }) => {
  if (!TEAM.includes(a.role))
    fail(403, "Only the incident response team can handle breach notices.");
};
const COLLEGE = process.env.COLLEGE_NAME || "MAU Business College";
export async function proposeNotice(
  actor: { id: string; role: string },
  incidentId: string,
  audience: string,
  opts: { body?: string; recipients?: string[]; affected?: number } = {},
) {
  need(actor);
  const i =
    (await prisma.securityIncident.findUnique({ where: { id: incidentId } })) ??
    fail(404, "Incident not found.");
  const recipients = [...new Set(opts.recipients ?? [])];
  const body =
    opts.body?.trim() ||
    (audience === "regulator"
      ? regulatorText(i, opts.affected ?? recipients.length, COLLEGE)
      : subjectText(i.title));
  const bad = breachNoticeProblem(i, audience, body);
  if (bad) return fail(400, bad);
  if (audience === "data_subjects" && !recipients.length)
    return fail(400, "List the affected accounts.");
  if (
    recipients.length &&
    (await prisma.user.count({ where: { id: { in: recipients } } })) !== recipients.length
  )
    return fail(400, "Some listed accounts don't exist.");
  const n = await prisma.breachNotification.create({
    data: { incidentId, audience, body, recipients, draftedById: actor.id },
  });
  await audit(actor.id, "BREACH_NOTICE_DRAFTED", "BreachNotification", n.id, { audience });
  return { ...n, hoursToDeadline: hoursToDeadline(i.notifyRegulatorBy, new Date()) };
}
export async function approve(actor: { id: string; role: string }, id: string) {
  need(actor);
  const n =
    (await prisma.breachNotification.findUnique({ where: { id } })) ??
    fail(404, "Notice not found.");
  const bad = noticeApproveProblem(n, actor.id);
  if (bad) return fail(400, bad);
  await prisma.breachNotification.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id },
  });
  await audit(actor.id, "BREACH_NOTICE_APPROVED", "BreachNotification", id);
  return { approved: true };
}
export async function send(actor: { id: string; role: string }, id: string, now = new Date()) {
  need(actor);
  const n =
    (await prisma.breachNotification.findUnique({ where: { id } })) ??
    fail(404, "Notice not found.");
  const bad = noticeSendProblem(n, actor.id);
  if (bad) return fail(400, bad);
  const took = await prisma.breachNotification.updateMany({
    where: { id, status: "approved" },
    data: { status: "sent", sentAt: now },
  });
  if (!took.count) return fail(409, "Already sent.");
  let delivered = 0;
  if (n.audience === "data_subjects")
    for (const uid of n.recipients as string[]) {
      await deliver({
        userId: uid,
        title: "Important: a security incident affecting your information",
        body: n.body,
        category: "security",
        priority: "urgent",
        channels: ["email", "sms", "in_app"],
      })
        .then(() => delivered++)
        .catch(() => undefined);
    }
  else
    await prisma.securityIncident.update({
      where: { id: n.incidentId },
      data: { regulatorNotifiedAt: now },
    });
  await audit(actor.id, "BREACH_NOTICE_SENT", "BreachNotification", id, {
    audience: n.audience,
    delivered,
  });
  return { sent: true, delivered };
}
export async function board(actor: { role: string }, now = new Date()) {
  need(actor);
  const incs = await prisma.securityIncident.findMany({
    where: { affectsPersonalData: true, closedAt: null },
    orderBy: { detectedAt: "desc" },
    take: 50,
  });
  const notices = await prisma.breachNotification.findMany({
    where: { incidentId: { in: incs.map((i) => i.id) } },
    take: 200,
  });
  return incs.map((i) => ({
    id: i.id,
    ref: i.ref,
    title: i.title,
    severity: i.severity,
    status: i.status,
    hoursToRegulatorDeadline: i.regulatorNotifiedAt
      ? null
      : hoursToDeadline(i.notifyRegulatorBy, now),
    regulatorNotifiedAt: i.regulatorNotifiedAt,
    notices: notices
      .filter((n) => n.incidentId === i.id)
      .map((n) => ({ id: n.id, audience: n.audience, status: n.status, sentAt: n.sentAt })),
  }));
}
export async function deadlineSweep(now = new Date()) {
  const rows = await prisma.securityIncident.findMany({
    where: {
      affectsPersonalData: true,
      regulatorNotifiedAt: null,
      closedAt: null,
      notifyRegulatorBy: { lte: new Date(now.getTime() + 24 * 3_600_000) },
    },
    take: 50,
  });
  let alerted = 0;
  for (const i of rows)
    for (const u of await activeUsersWithRole("PRINCIPAL", 3)) {
      await notify(
        u,
        `Regulator deadline: ${i.ref}`,
        `${hoursToDeadline(i.notifyRegulatorBy, now)} hour(s) left to notify the Data Protection Commissioner.`,
      );
      alerted++;
    }
  return { alerted };
}
