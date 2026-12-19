// B3 ADS-011 / APP-009 — compose and send applicant messages. Every message goes to the portal inbox; e-mail and SMS copies go through the live notification providers and each delivery is recorded.
import { prisma } from "./prisma.js";
import {
  audit,
  applicantUserId,
  COLLEGE_NAME,
  fail,
  logEvent,
  myApplications,
  prefsFor,
  staffNames,
  userEmail,
  type Actor,
} from "./adm-common.js";
import {
  audienceProblem,
  canRetry,
  draftProblem,
  MAX_AUDIENCE,
  planFor,
  preview,
  renderTemplate,
  smsSegments,
  smsText,
  type Audience,
  type Draft,
  type Recipient,
} from "./adm-comms-rules.js";
import type { Topic } from "./comm-preference-rules.js";
import { dispatchNotification } from "./notify.js"; // B4: through the A35 pipeline (bounce gate + delivery log), not dispatchRaw

export async function templates() {
  const rows = await prisma.admCommTemplate.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    topic: t.topic,
    subject: t.subject,
    body: t.body,
  }));
}

export async function saveTemplate(actor: Actor, d: Draft & { id?: string }) {
  const bad = draftProblem(d);
  if (bad) fail(400, bad);
  if (d.name.trim().length < 3) fail(400, "Give the template a name.");
  const data = {
    name: d.name.trim(),
    topic: d.topic,
    subject: d.subject.trim(),
    body: d.body.trim(),
  };
  if (d.id) {
    const t = await prisma.admCommTemplate.findUnique({ where: { id: d.id } });
    if (!t || !t.active) fail(404, "Template not found.");
    return prisma.admCommTemplate.update({ where: { id: d.id }, data });
  }
  const key = `${data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40)}_${Date.now().toString(36)}`;
  const row = await prisma.admCommTemplate.create({
    data: { ...data, key, createdById: actor.id },
  });
  await audit(actor, "COMM_TEMPLATE_SAVED", row.id, { name: data.name });
  return row;
}

export async function retireTemplate(actor: Actor, id: string) {
  const t = await prisma.admCommTemplate.findUnique({ where: { id } });
  if (!t || !t.active) fail(404, "Template not found.");
  await prisma.admCommTemplate.update({ where: { id }, data: { active: false } });
  await audit(actor, "COMM_TEMPLATE_RETIRED", id, {});
  return { id, retired: true };
}

async function recipientsFor(a: Audience): Promise<Recipient[]> {
  const apps = await prisma.application.findMany({
    where: {
      status: { in: a.statuses as never[] },
      ...(a.programmeId ? { programmeId: a.programmeId } : {}),
    },
    include: { programme: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
    take: MAX_AUDIENCE + 1,
  });
  const closed = new Set(
    (
      await prisma.admClosure.findMany({
        where: { applicationId: { in: apps.map((x) => x.id) } },
        select: { applicationId: true },
      })
    ).map((c) => c.applicationId),
  );
  const open = apps.filter((x) => !closed.has(x.id));
  const out: Recipient[] = [];
  for (const x of open) {
    const uid = await applicantUserId(x.email);
    out.push({
      applicationId: x.id,
      email: x.email,
      phone: x.phone,
      prefs: await prefsFor(uid),
      person: { name: x.fullName, reference: x.refNumber, programme: x.programme.name },
    });
  }
  return out;
}

export async function previewAudience(audience: Audience, topic: string) {
  const bad = audienceProblem(audience);
  if (bad) fail(400, bad);
  const rs = await recipientsFor(audience);
  return {
    ...preview(rs.slice(0, MAX_AUDIENCE), topic as Topic),
    tooMany: rs.length > MAX_AUDIENCE,
    limit: MAX_AUDIENCE,
    sample: rs.slice(0, 3).map((r) => r.person.name),
  };
}

async function deliverOne(
  campaignId: string | null,
  r: Recipient,
  topic: Topic,
  subject: string,
  body: string,
  actor: Actor,
) {
  const plan = planFor(r, topic);
  const message = await prisma.admMessage.create({
    data: {
      applicationId: r.applicationId,
      direction: "outbound",
      channel: "portal",
      subject,
      body,
      sentById: actor.id,
      deliveredVia: plan.channels.join(","),
    },
  });
  const uid = await applicantUserId(r.email);
  if (uid)
    await prisma.notification
      .create({
        data: { userId: uid, channel: "in_app", title: subject, body, sentAt: new Date() },
      })
      .catch(() => null);
  await logEvent(r.applicationId, "message_sent", subject, { actor, visible: true });
  let ok = 0;
  let failed = 0;
  for (const channel of plan.channels.filter((c) => c === "email" || c === "sms")) {
    const to = channel === "email" ? r.email : r.phone;
    const text = channel === "sms" ? smsText(subject, body).slice(subject.length + 2) : body; // B8: sendSms already puts "subject: " in front, so pass only the rest
    let status: "sent" | "failed" = "failed";
    let reason: string | null = null;
    try {
      const res = await dispatchNotification({ channel, to, title: subject, body: text });
      status = res.sent ? "sent" : "failed";
      reason = res.sent ? null : (res.reason ?? "The provider did not accept the message.");
    } catch (e) {
      reason = (e as Error).message;
    }
    await prisma.admCommDelivery.create({
      data: {
        campaignId,
        applicationId: r.applicationId,
        messageId: message.id,
        channel,
        address: to,
        status,
        reason,
      },
    });
    if (status === "sent") ok += 1;
    else failed += 1;
  }
  if (plan.skipped)
    await prisma.admCommDelivery.create({
      data: {
        campaignId,
        applicationId: r.applicationId,
        messageId: message.id,
        channel: "email",
        address: r.email,
        status: "skipped",
        reason: plan.skipped,
      },
    });
  return { ok, failed, skipped: plan.skipped ? 1 : 0 };
}

export async function sendCampaign(
  actor: Actor,
  i: { name: string; topic: string; subject: string; body: string; audience: Audience },
) {
  const bad =
    draftProblem({ name: i.name, topic: i.topic, subject: i.subject, body: i.body }) ??
    audienceProblem(i.audience);
  if (bad) fail(400, bad);
  const rs = await recipientsFor(i.audience);
  if (rs.length === 0) fail(409, "Nobody matches this audience.");
  if (rs.length > MAX_AUDIENCE)
    fail(
      409,
      `This audience has more than ${MAX_AUDIENCE} people. Narrow it by programme or status.`,
    );
  const campaign = await prisma.admCommCampaign.create({
    data: {
      name: i.name.trim(),
      topic: i.topic,
      subject: i.subject.trim(),
      body: i.body.trim(),
      audience: i.audience,
      recipients: rs.length,
      status: "sending",
      createdById: actor.id,
    },
  });
  let delivered = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of rs) {
    const s = await deliverOne(
      campaign.id,
      r,
      i.topic as Topic,
      renderTemplate(i.subject, r.person, COLLEGE_NAME),
      renderTemplate(i.body, r.person, COLLEGE_NAME),
      actor,
    );
    delivered += s.ok;
    failed += s.failed;
    skipped += s.skipped;
  }
  await prisma.admCommCampaign.update({
    where: { id: campaign.id },
    data: { delivered, failed, skipped, status: "sent", sentAt: new Date() },
  });
  await audit(actor, "COMM_CAMPAIGN_SENT", campaign.id, {
    recipients: rs.length,
    delivered,
    failed,
  });
  return { id: campaign.id, recipients: rs.length, delivered, failed, skipped };
}

export async function messageOne(
  actor: Actor,
  applicationId: string,
  i: { topic: string; subject: string; body: string },
) {
  const bad = draftProblem({ name: "x", ...i });
  if (bad) fail(400, bad);
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { programme: { select: { name: true } } },
  });
  if (!app) fail(404, "Application not found.");
  const uid = await applicantUserId(app.email);
  const r: Recipient = {
    applicationId,
    email: app.email,
    phone: app.phone,
    prefs: await prefsFor(uid),
    person: { name: app.fullName, reference: app.refNumber, programme: app.programme.name },
  };
  const s = await deliverOne(
    null,
    r,
    i.topic as Topic,
    renderTemplate(i.subject, r.person, COLLEGE_NAME),
    renderTemplate(i.body, r.person, COLLEGE_NAME),
    actor,
  );
  return { ...s, smsSegments: smsSegments(smsText(i.subject, i.body)) };
}

export async function campaigns() {
  const rows = await prisma.admCommCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 60 });
  const names = await staffNames(rows.map((r) => r.createdById));
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    topic: c.topic,
    subject: c.subject,
    recipients: c.recipients,
    delivered: c.delivered,
    failed: c.failed,
    skipped: c.skipped,
    by: names.get(c.createdById) ?? "",
    at: c.createdAt.toISOString(),
  }));
}

export async function campaignDeliveries(id: string, status?: string) {
  const rows = await prisma.admCommDelivery.findMany({
    where: { campaignId: id, ...(status ? { status } : {}) },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const apps = new Map(
    (
      await prisma.application.findMany({
        where: { id: { in: rows.map((r) => r.applicationId) } },
        select: { id: true, fullName: true, refNumber: true },
      })
    ).map((a) => [a.id, a]),
  );
  return rows.map((d) => ({
    id: d.id,
    name: apps.get(d.applicationId)?.fullName ?? "Applicant",
    reference: apps.get(d.applicationId)?.refNumber ?? "",
    channel: d.channel,
    status: d.status,
    reason: d.reason,
    attempts: d.attempts,
    canRetry: canRetry(d),
  }));
}

export async function retryDelivery(actor: Actor, deliveryId: string) {
  const d = await prisma.admCommDelivery.findUnique({ where: { id: deliveryId } });
  if (!d) fail(404, "Delivery not found.");
  if (!canRetry(d))
    fail(
      409,
      d.status === "failed"
        ? "This delivery was retried too many times."
        : "Only failed deliveries can be retried.",
    );
  const msg = d.messageId
    ? await prisma.admMessage.findUnique({ where: { id: d.messageId } })
    : null;
  if (!msg) fail(409, "The original message is no longer available.");
  let status: "sent" | "failed" = "failed";
  let reason: string | null = null;
  try {
    const res = await dispatchNotification({
      channel: d.channel as "email" | "sms",
      to: d.address,
      title: msg.subject,
      body: d.channel === "sms" ? smsText(msg.subject, msg.body) : msg.body,
    });
    status = res.sent ? "sent" : "failed";
    reason = res.sent ? null : (res.reason ?? "The provider did not accept the message.");
  } catch (e) {
    reason = (e as Error).message;
  }
  await prisma.admCommDelivery.update({
    where: { id: deliveryId },
    data: { status, reason, attempts: { increment: 1 } },
  });
  await audit(actor, "COMM_DELIVERY_RETRIED", d.applicationId, { channel: d.channel, status });
  return { status, reason };
}

/** The applicant's own correspondence: every message with how each copy was delivered. */
export async function myCorrespondence(userId: string, applicationId: string) {
  const email = await userEmail(userId);
  const app = (await myApplications(userId)).find((a) => a.id === applicationId);
  if (!app || app.email.toLowerCase() !== email.toLowerCase()) fail(404, "Application not found.");
  const [messages, deliveries] = await Promise.all([
    prisma.admMessage.findMany({
      where: { applicationId },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.admCommDelivery.findMany({ where: { applicationId } }),
  ]);
  return messages.map((m) => ({
    id: m.id,
    direction: m.direction,
    subject: m.subject,
    body: m.body,
    at: m.createdAt.toISOString(),
    read: !!m.readAt,
    copies: deliveries
      .filter((d) => d.messageId === m.id)
      .map((d) => ({
        channel: d.channel,
        status: d.status,
        reason:
          d.status === "failed"
            ? "We could not deliver this copy. It is in your inbox here."
            : d.status === "skipped"
              ? "You chose to receive this only in the portal."
              : null,
      })),
  }));
}
