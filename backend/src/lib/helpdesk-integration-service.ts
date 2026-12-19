// A45 INTG026 — helpdesk integration: a learner or staff member raises a support request in the LMS; personal data (emails, phone numbers, ID numbers, card numbers) is redacted from the text before it leaves, a local reference is issued, the ticket is forwarded to the external helpdesk with retries, and its status is kept here so the person can follow it.
import { prisma } from "./prisma.js";
import {
  ticketProblems,
  ticketPriority,
  redact,
  localRefOf,
  nextAttemptAt,
  MAX_ATTEMPTS,
  HELPDESK_CATEGORIES,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  env,
  asUrl,
  realHttp,
  configured,
  mustAdminIntg,
  mustViewIntg,
  type Actor,
  type Http,
} from "./a45-intg-kit.js";

export const isConfigured = () => configured(["HELPDESK_URL", "HELPDESK_TOKEN"]);
export async function raise(
  actor: Actor,
  i: { category: string; subject: string; body: string },
  http?: Http,
  now = new Date(),
) {
  const p = ticketProblems(i);
  if (p.length) fail(400, p[0]);
  const open = await prisma.a45IntgHelpdeskTicket.count({
    where: { requesterId: actor.id, status: { in: ["queued", "open"] } },
  });
  if (open >= 10) fail(429, "You have 10 open requests. Wait for a reply before sending more.");
  const n = await prisma.a45IntgHelpdeskTicket.count();
  const row = await prisma.a45IntgHelpdeskTicket.create({
    data: {
      localRef: localRefOf(n + 1, now) + `-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      requesterId: actor.id,
      category: i.category,
      subject: redact(i.subject).slice(0, 150),
      bodyRedacted: redact(i.body).slice(0, 4000),
    },
  });
  await audit(actor.id, "intg.helpdesk.raise", "A45IntgHelpdeskTicket", row.id, {
    category: i.category,
  });
  if (isConfigured() || http) await forward(row.id, http ?? realHttp).catch(() => undefined);
  return {
    ...(await prisma.a45IntgHelpdeskTicket.findUnique({ where: { id: row.id } })),
    priority: ticketPriority(i.category, i.body),
    forwarded: isConfigured() || !!http,
  };
}
export async function forward(id: string, http: Http = realHttp, now = new Date()) {
  const t = await prisma.a45IntgHelpdeskTicket.findUnique({ where: { id } });
  if (!t || t.status !== "queued") return t;
  if (!isConfigured() && http === realHttp) return t;
  try {
    const r = await http(`${asUrl(env("HELPDESK_URL"))}/tickets`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env("HELPDESK_TOKEN")}`,
        "idempotency-key": t.localRef,
      },
      body: JSON.stringify({
        ref: t.localRef,
        category: t.category,
        subject: t.subject,
        description: t.bodyRedacted,
        priority: ticketPriority(t.category, t.bodyRedacted),
      }),
    });
    if (r.status < 200 || r.status >= 300) throw new Error(`Helpdesk answered ${r.status}`);
    let ext: { id?: string; url?: string } = {};
    try {
      ext = JSON.parse(r.body);
    } catch {
      /* optional */
    }
    await reportOutcome("helpdesk", true);
    return prisma.a45IntgHelpdeskTicket.update({
      where: { id },
      data: {
        status: "open",
        externalId: ext.id ? String(ext.id) : null,
        externalUrl: ext.url && /^https:\/\//.test(ext.url) ? ext.url : null,
        attempts: t.attempts + 1,
        lastError: null,
        updatedAt: now,
      },
    });
  } catch (e) {
    await reportOutcome("helpdesk", false, e);
    const a = t.attempts + 1;
    return prisma.a45IntgHelpdeskTicket.update({
      where: { id },
      data: {
        attempts: a,
        status: a >= MAX_ATTEMPTS ? "failed" : "queued",
        lastError: String((e as Error).message).slice(0, 300),
        updatedAt: nextAttemptAt(a, now),
      },
    });
  }
}
/** Retries tickets still waiting. Runs from a sweep or on demand. */
export async function retryQueued(actor: Actor | null, http: Http = realHttp, now = new Date()) {
  if (actor) mustAdminIntg(actor);
  const q = await prisma.a45IntgHelpdeskTicket.findMany({
    where: { status: "queued", attempts: { gt: 0 }, updatedAt: { lte: now } },
    take: 20,
  });
  let ok = 0;
  for (const t of q) {
    const r = await forward(t.id, http, now);
    if (r?.status === "open") ok++;
  }
  return { tried: q.length, forwarded: ok };
}
/** Webhook-style status update from the helpdesk (solved, closed). */
export async function updateStatus(secretOk: boolean, localRef: string, status: string) {
  if (!secretOk) return fail(401, "Not allowed.");
  if (!["open", "solved", "closed"].includes(status))
    return fail(400, "Status must be open, solved or closed.");
  const r = await prisma.a45IntgHelpdeskTicket.updateMany({
    where: { localRef },
    data: { status, updatedAt: new Date() },
  });
  return r.count ? { updated: true } : fail(404, "Ticket not found.");
}
export async function mine(actor: Actor) {
  return prisma.a45IntgHelpdeskTicket.findMany({
    where: { requesterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      localRef: true,
      category: true,
      subject: true,
      status: true,
      externalUrl: true,
      createdAt: true,
    },
  });
}
export async function queue(actor: Actor, status = "queued", limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgHelpdeskTicket.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export const categories = () => ({ categories: HELPDESK_CATEGORIES, configured: isConfigured() });
