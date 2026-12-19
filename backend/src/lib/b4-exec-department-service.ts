// B4 DIR-007 — budget use by department, and tagging of spending with a department.
// Finance still owns Budget and Expense. This service reads both and writes one thing only: Expense.department.
import { prisma } from "./prisma.js";
import { assertExec, audit, fail, isExec, type Actor } from "./exec-common.js";
import { DEFAULTS, elapsedShare, periodRange, type Thresholds } from "./exec-budget-rules.js";
import {
  byDepartment,
  deptKey,
  suggestDepartment,
  tagProblem,
} from "./b4-exec-department-rules.js";

export const TAGGERS = ["FINANCE_OFFICER", "ACCOUNTANT"];
const mayTag = (role: string) => isExec(role) || TAGGERS.includes(role);

async function thresholds(): Promise<Thresholds> {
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
  if (!mayTag(actor.role)) assertExec(actor);
  const rows = await prisma.budget.findMany({
    where: { status: "approved" },
    select: { fiscalPeriod: true },
    distinct: ["fiscalPeriod"],
    orderBy: { fiscalPeriod: "desc" },
    take: 12,
  });
  return rows.map((r) => r.fiscalPeriod).filter((p) => !!periodRange(p));
}

export async function departments(actor: Actor) {
  if (!mayTag(actor.role)) assertExec(actor);
  const rows = await prisma.budget.findMany({
    where: { status: "approved" },
    select: { department: true },
    distinct: ["department"],
    orderBy: { department: "asc" },
  });
  const seen = new Map<string, string>();
  for (const r of rows)
    if (!seen.has(deptKey(r.department))) seen.set(deptKey(r.department), r.department.trim());
  return [...seen.values()];
}

export async function board(actor: Actor, period: string) {
  if (!mayTag(actor.role)) assertExec(actor); // finance owns these figures, so they may read the board too
  const range = periodRange(period);
  if (!range) fail(400, "Choose a budget period such as 2026-S1.");
  const now = new Date();
  const [t, budgets, expenses] = await Promise.all([
    thresholds(),
    prisma.budget.findMany({
      where: { fiscalPeriod: period, status: "approved" },
      select: { department: true, category: true, allocatedAmount: true },
    }),
    prisma.expense.findMany({
      where: { incurredAt: { gte: range.from, lt: range.to } },
      select: { department: true, category: true, amount: true },
    }),
  ]);
  const r = byDepartment(
    budgets.map((b) => ({
      department: b.department,
      category: b.category,
      amount: Number(b.allocatedAmount),
    })),
    expenses.map((e) => ({
      department: e.department,
      category: e.category,
      amount: Number(e.amount),
    })),
    t,
    elapsedShare(range, now),
  );
  await audit(actor, "BUDGET_BY_DEPARTMENT_VIEWED", "GovBudget", period);
  const tagged = expenses.length - r.untaggedCount;
  return {
    period,
    elapsedPct: Math.round(elapsedShare(range, now) * 100),
    thresholds: t,
    departments: r.rows,
    untagged: { count: r.untaggedCount, amount: r.untaggedAmount },
    taggedShare: expenses.length ? Math.round((tagged / expenses.length) * 100) : 100,
    hasBudgets: budgets.length > 0,
  };
}

export async function untagged(actor: Actor, period: string) {
  if (!mayTag(actor.role)) fail(403, "This desk is for the executive and the finance office.");
  const range = periodRange(period);
  if (!range) fail(400, "Choose a budget period such as 2026-S1.");
  const [budgets, rows] = await Promise.all([
    prisma.budget.findMany({
      where: { fiscalPeriod: period, status: "approved" },
      select: { department: true, category: true, allocatedAmount: true },
    }),
    prisma.expense.findMany({
      where: { department: null, incurredAt: { gte: range.from, lt: range.to } },
      orderBy: { incurredAt: "desc" },
      take: 300,
      select: { id: true, category: true, description: true, amount: true, incurredAt: true },
    }),
  ]);
  const lines = budgets.map((b) => ({
    department: b.department,
    category: b.category,
    amount: Number(b.allocatedAmount),
  }));
  return rows.map((e) => ({
    id: e.id,
    category: e.category,
    description: e.description,
    amount: Number(e.amount),
    incurredAt: e.incurredAt.toISOString(),
    suggestion: suggestDepartment(e.category, lines),
  }));
}

export async function tag(actor: Actor, ids: string[], department: string) {
  if (!mayTag(actor.role)) fail(403, "This desk is for the executive and the finance office.");
  const known = await departments(actor);
  const bad = tagProblem(ids, department, known);
  if (bad) fail(400, bad);
  const label = known.find((k) => deptKey(k) === deptKey(department)) as string;
  const res = await prisma.expense.updateMany({
    where: { id: { in: ids }, department: null },
    data: { department: label },
  });
  await audit(actor, "EXPENSES_TAGGED", "Expense", ids[0], {
    department: label,
    requested: ids.length,
    tagged: res.count,
  });
  return { tagged: res.count, skipped: ids.length - res.count, department: label };
}

/** Accept every suggestion that is unambiguous for the period. */
export async function tagBySuggestion(actor: Actor, period: string) {
  const rows = await untagged(actor, period);
  const groups = new Map<string, string[]>();
  for (const r of rows)
    if (r.suggestion) groups.set(r.suggestion, [...(groups.get(r.suggestion) ?? []), r.id]);
  let tagged = 0;
  for (const [dept, ids] of groups) tagged += (await tag(actor, ids, dept)).tagged;
  return { tagged, left: rows.length - tagged };
}
