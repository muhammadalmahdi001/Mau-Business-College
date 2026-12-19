import { suppress } from "./b12-rules.js";
// A37 SUP035 — support analytics. For a chosen period: ticket volume per day and category, median first-response and resolution times, share of tickets past their SLA target, backlog age
// buckets, satisfaction by channel, and deflection (chat conversations and troubleshooting runs that ended without a ticket). Learners never see this; staff see it unfiltered except for
// confidential tickets, which count in the totals but never appear by subject.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { deflectionRate, feedbackSummary, supportMetrics, type AT } from "./a37-sup-rules.js";
import { targetHours } from "./support-rules.js";
const SLA_HOURS = Object.fromEntries(
  ["urgent", "high", "normal", "low"].map((p) => [p, targetHours(p)]),
);
const READ = [
  "SUPER_ADMIN",
  "COUNSELLOR",
  "REGISTRAR",
  "QA_OFFICER",
  "PRINCIPAL",
  "ICT_ADMIN",
  "AUDITOR",
];
export async function overview(actor: { role: string }, days = 30, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const since = new Date(now.getTime() - Math.min(Math.max(days, 1), 365) * 86_400_000);
  const ts = await prisma.helpdeskTicket.findMany({
    where: { createdAt: { gt: since } },
    select: {
      createdAt: true,
      firstResponseAt: true,
      resolvedAt: true,
      status: true,
      priority: true,
      category: true,
      handledByAi: true,
    },
    take: 20_000,
  });
  const fb = await prisma.supportFeedback.findMany({
    where: { createdAt: { gt: since } },
    select: { channel: true, score: true },
    take: 20_000,
  });
  const chats = await prisma.supportChatSession.groupBy({
      by: ["status"],
      where: { createdAt: { gt: since } },
      _count: { _all: true },
    }),
    runs = await prisma.troubleshootRun.groupBy({
      by: ["outcome"],
      where: { createdAt: { gt: since } },
      _count: { _all: true },
    });
  const c = (g: { status?: string; outcome?: string; _count: { _all: number } }[], k: string) =>
      g.filter((x) => (x.status ?? x.outcome) === k).reduce((s, x) => s + x._count._all, 0),
    chatTotal = chats.reduce((s, x) => s + x._count._all, 0),
    runTotal = runs.reduce((s, x) => s + x._count._all, 0);
  const m = supportMetrics(ts as AT[], SLA_HOURS as Record<string, number>, now),
    cat = suppress(m.byCategory);
  return {
    periodDays: days,
    ...m,
    byCategory: cat.shown,
    hiddenSmallGroups: cat.hiddenGroups,
    satisfaction: feedbackSummary(fb),
    chat: { sessions: chatTotal, escalated: c(chats as never, "escalated") },
    troubleshooting: {
      runs: runTotal,
      resolved: c(runs as never, "resolved"),
      escalated: c(runs as never, "escalated"),
    },
    deflectionPct: deflectionRate(
      { escalated: c(chats as never, "escalated"), total: chatTotal },
      { resolved: c(runs as never, "resolved"), total: runTotal },
    ),
    duplicatesFlagged: await prisma.ticketDuplicateLink.count({
      where: { createdAt: { gt: since } },
    }),
    appointments: Object.fromEntries(
      (
        await prisma.appointmentRequest.groupBy({
          by: ["status"],
          where: { createdAt: { gt: since } },
          _count: { _all: true },
        })
      ).map((g) => [g.status, g._count._all]),
    ),
  };
}
export async function csv(actor: { role: string }, days = 30) {
  const o = (await overview(actor, days)) as Record<string, unknown>;
  const rows = [
    ["metric", "value"],
    ["tickets", o.total],
    ["open", o.open],
    ["median first response (h)", o.medianFirstResponseHours],
    ["median resolution (h)", o.medianResolutionHours],
    ["sla breach %", o.slaBreachPct],
    ["deflection %", o.deflectionPct],
    ...Object.entries(o.byCategory as Record<string, number>).map(([k, v]) => [`category:${k}`, v]),
  ];
  return rows.map((r) => r.join(",")).join("\n") + "\n";
}
