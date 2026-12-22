// B3 DIR-007 — read-only view of approved budgets against expenses. Finance owns both tables; nothing here writes to them.
// Expenses carry no department, so utilisation is by category for the whole institution.
import { prisma } from "./prisma.js";
import { assertBudgetAccess, audit, fail, type Actor } from "./exec-common.js";
import {
  DEFAULTS,
  elapsedShare,
  periodRange,
  thresholdProblem,
  utilisation,
  type Thresholds,
} from "./exec-budget-rules.js";

async function thresholdsFor(): Promise<Thresholds> {
  const row = await prisma.govBudgetThreshold.findUnique({ where: { department: "ALL" } });
  return row
    ? {
        warnPercent: row.warnPercent,
        criticalPercent: row.criticalPercent,
        underPercent: row.underPercent,
      }
    : DEFAULTS;
}

export async function periods(actor: Actor) {
  assertBudgetAccess(actor);
  const rows = await prisma.budget.findMany({
    where: { status: "approved" },
    select: { fiscalPeriod: true },
    distinct: ["fiscalPeriod"],
    orderBy: { fiscalPeriod: "desc" },
    take: 12,
  });
  return rows.map((r) => r.fiscalPeriod).filter((p) => !!periodRange(p));
}

export async function board(actor: Actor, period: string) {
  assertBudgetAccess(actor);
  const range = periodRange(period);
  if (!range) fail(400, "Choose a budget period such as 2026-S1.");
  const now = new Date();
  const t = await thresholdsFor();
  const budgets = await prisma.budget.findMany({
    where: { fiscalPeriod: period, status: "approved" },
    select: { category: true, allocatedAmount: true },
  });
  const expenses = await prisma.expense.findMany({
    where: { incurredAt: { gte: range.from, lt: range.to } },
    select: { category: true, amount: true },
  });
  const lines = utilisation(
    budgets.map((b) => ({ category: b.category, amount: Number(b.allocatedAmount) })),
    expenses.map((e) => ({ category: e.category, amount: Number(e.amount) })),
    t,
    elapsedShare(range, now),
  );
  const allocated = lines.reduce((a, l) => a + l.allocated, 0);
  const spent = lines.reduce((a, l) => a + l.spent, 0);
  await audit(actor, "BUDGET_UTILISATION_VIEWED", "GovBudget", period);
  return {
    period,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    elapsedPct: Math.round(elapsedShare(range, now) * 100),
    thresholds: t,
    totals: { allocated, spent, remaining: allocated - spent },
    lines,
    hasBudgets: budgets.length > 0,
    note: "Spending is matched to budgets by category. Expenses are not tagged by department.",
  };
}

export async function setThresholds(actor: Actor, t: Thresholds) {
  assertBudgetAccess(actor);
  const bad = thresholdProblem(t);
  if (bad) fail(400, bad);
  await prisma.govBudgetThreshold.upsert({
    where: { department: "ALL" },
    update: { ...t, setById: actor.id },
    create: { department: "ALL", ...t, setById: actor.id },
  });
  await audit(actor, "BUDGET_THRESHOLDS_SET", "GovBudgetThreshold", "ALL", t);
  return { ok: true };
}

export async function thresholds(actor: Actor) {
  assertBudgetAccess(actor);
  return thresholdsFor();
}
