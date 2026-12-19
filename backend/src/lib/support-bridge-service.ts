// A30 SUP001 — bridge to the shared institutional support service. Inbound is signed and idempotent on externalRef;
// outbound is best-effort and never blocks ticket creation.
import { prisma } from "./prisma.js";
import { bridgeConfig, checkInbound, signBody, verifySignature } from "./support-bridge-rules.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export async function receive(
  rawBody: string,
  headers: { timestamp?: string; signature?: string },
) {
  const secret = process.env.SUPPORT_BRIDGE_SECRET;
  if (!secret) fail(503, "The shared support service bridge is not configured on this server.");
  const bad = verifySignature(secret, headers.timestamp, headers.signature, rawBody);
  if (bad) fail(401, bad);
  let p: any;
  try {
    p = JSON.parse(rawBody);
  } catch {
    fail(400, "Body is not valid JSON.");
  }
  const invalid = checkInbound(p);
  if (invalid) fail(400, invalid);
  const user = await prisma.user.findFirst({
    where: { email: String(p.requesterEmail).toLowerCase() },
    select: { id: true },
  });
  if (!user) fail(422, "No user has that requester email.");
  const existing = await prisma.helpdeskTicket.findUnique({
    where: { externalRef: p.externalRef },
    select: { id: true, status: true },
  });
  if (existing) {
    if (p.status && p.status !== existing.status) {
      await prisma.helpdeskTicket.update({
        where: { id: existing.id },
        data: {
          status: p.status,
          resolvedAt: p.status === "resolved" ? new Date() : null,
          events: {
            create: {
              actorId: user.id,
              type: "status",
              fromValue: existing.status,
              toValue: p.status,
            },
          },
        },
      });
    }
    return { id: existing.id, created: false };
  }
  const t = await prisma.helpdeskTicket.create({
    data: {
      raisedById: user.id,
      subject: String(p.subject).slice(0, 200),
      body: String(p.body).slice(0, 5000),
      status: p.status ?? "open",
      externalRef: p.externalRef,
      category: "other",
      events: { create: { actorId: user.id, type: "created", toValue: "shared-support-service" } },
    },
    select: { id: true },
  });
  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "SUPPORT_BRIDGE_TICKET_RECEIVED",
      entityType: "HelpdeskTicket",
      entityId: t.id,
    },
  });
  return { id: t.id, created: true };
}

// Push a new ticket to the shared service. Returns "skipped" when not configured, "sent" on 2xx, "failed" otherwise.
export async function pushTicket(ticketId: string): Promise<"skipped" | "sent" | "failed"> {
  const cfg = bridgeConfig();
  const secret = process.env.SUPPORT_BRIDGE_SECRET;
  if (!cfg.outbound || !secret || !process.env.SUPPORT_BRIDGE_URL) return "skipped";
  try {
    const t = await prisma.helpdeskTicket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        subject: true,
        body: true,
        status: true,
        category: true,
        priority: true,
        raisedBy: { select: { email: true } },
      },
    });
    if (!t) return "failed";
    const raw = JSON.stringify({
      ref: t.id,
      subject: t.subject,
      body: t.body,
      status: t.status,
      category: t.category,
      priority: t.priority,
      requesterEmail: t.raisedBy.email,
    });
    const ts = String(Date.now());
    const r = await fetch(process.env.SUPPORT_BRIDGE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-bridge-timestamp": ts,
        "x-bridge-signature": signBody(secret, ts, raw),
      },
      body: raw,
      signal: AbortSignal.timeout(5000),
    });
    return r.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
