// A45 INTG018 — payment-status integration: the payment provider calls a webhook; the body's signature is checked against the shared secret before anything is read, each event is processed once, a successful payment is posted to the right invoice (partial and full), a reversal takes it back, and unmatched or over-paid events are held for the finance office instead of guessed at.
import { prisma } from "./prisma.js";
import {
  paymentEventProblems,
  paymentSignatureOk,
  paymentOutcome,
  sha256,
  type PayEvent,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  notify,
  bounded,
  env,
  activeUsersWithRole,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

export const isConfigured = () => env("PAYMENT_WEBHOOK_SECRET").length >= 16;
/** Entry point for the webhook route. `raw` is the exact request body. */
export async function receive(raw: string, signature: string | undefined) {
  const secret = env("PAYMENT_WEBHOOK_SECRET");
  if (secret.length < 16)
    return fail(
      503,
      "Payment status updates are not configured on this server (PAYMENT_WEBHOOK_SECRET).",
    );
  if (!paymentSignatureOk(secret, raw, signature)) {
    await reportOutcome("payments", false, "bad webhook signature");
    return fail(401, "Signature check failed.");
  }
  let e: PayEvent;
  try {
    e = JSON.parse(raw);
  } catch {
    return fail(400, "The body is not valid JSON.");
  }
  return process(e, sha256(raw));
}
export async function process(e: PayEvent, rawHash: string) {
  const probs = paymentEventProblems(e);
  if (probs.length) return fail(400, probs[0]);
  const seen = await prisma.a45IntgPaymentEvent.findFirst({
    where: { provider: e.provider, eventId: e.eventId },
  });
  if (seen) return { duplicate: true, outcome: seen.outcome };
  const inv = e.invoiceRef
    ? await prisma.invoice.findUnique({
        where: { id: e.invoiceRef },
        include: { student: { select: { userId: true } } },
      })
    : null;
  const existing = await prisma.payment.findUnique({ where: { reference: e.reference } });
  const posted = !!existing && !existing.reversedAt;
  const facts = inv
    ? { amountDue: Number(inv.amountDue), amountPaid: Number(inv.amountPaid), status: inv.status }
    : null;
  const o = paymentOutcome(facts, e, e.status === "reversed" ? posted : posted);
  await prisma.$transaction(async (tx) => {
    if (o.action === "post" && inv) {
      await tx.payment.create({
        data: {
          invoiceId: inv.id,
          amount: e.amount,
          method: e.provider === "mpesa" ? "mpesa" : "card",
          reference: e.reference,
          paidAt: e.paidAt ? new Date(e.paidAt) : new Date(),
        },
      });
      await tx.invoice.update({
        where: { id: inv.id },
        data: { amountPaid: o.newPaid, status: o.newStatus },
      });
    }
    if (o.action === "reverse" && inv && existing) {
      await tx.payment.update({
        where: { id: existing.id },
        data: { reversedAt: new Date(), reversalReason: `Provider reversal ${e.eventId}` },
      });
      await tx.invoice.update({
        where: { id: inv.id },
        data: { amountPaid: o.newPaid, status: o.newStatus },
      });
    }
    await tx.a45IntgPaymentEvent.create({
      data: {
        provider: e.provider,
        eventId: e.eventId,
        reference: e.reference,
        invoiceId: inv?.id ?? null,
        amount: e.amount,
        currency: e.currency ?? "KES",
        status: e.status,
        signatureOk: true,
        outcome: o.action,
        note: o.note,
        rawHash,
      },
    });
  });
  if (o.action === "hold") {
    for (const u of await activeUsersWithRole("FINANCE_OFFICER").catch(() => [] as string[]))
      await notify(u, "Payment held for review", `${o.note} Reference ${e.reference}.`).catch(
        () => undefined,
      );
  }
  if (o.action === "post" && inv?.student.userId)
    await notify(
      inv.student.userId,
      "Payment received",
      `We received KES ${e.amount.toFixed(2)}.`,
    ).catch(() => undefined);
  await reportOutcome("payments", true);
  return { duplicate: false, outcome: o.action, note: o.note };
}
export async function held(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgPaymentEvent.findMany({
    where: { outcome: "hold" },
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function events(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgPaymentEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function stats(actor: Actor, days = 30, now = new Date()) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgPaymentEvent.groupBy({
    by: ["outcome"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) } },
    _count: { _all: true },
    _sum: { amount: true },
  });
  await audit(actor.id, "intg.payments.stats", "A45IntgPaymentEvent", "stats", {});
  return {
    configured: isConfigured(),
    outcomes: g.map((x) => ({
      outcome: x.outcome,
      events: x._count._all,
      amount: x._sum.amount ?? 0,
    })),
  };
}
