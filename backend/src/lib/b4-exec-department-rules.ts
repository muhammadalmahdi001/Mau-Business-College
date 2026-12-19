// B4 DIR-007 — budget use by department. Pure: the service reads Budget and Expense rows and hands them here.
import { pct } from "./exec-math.js";
import { flagFor, type Flag, type Thresholds } from "./exec-budget-rules.js";

export type BudgetLine = { department: string; category: string; amount: number };
export type SpendLine = { department: string | null; category: string; amount: number };

export type DeptCategory = {
  category: string;
  allocated: number;
  spent: number;
  used: number;
  remaining: number;
  flag: Flag;
};
export type DeptRow = {
  department: string;
  allocated: number;
  spent: number;
  used: number;
  remaining: number;
  flag: Flag;
  categories: DeptCategory[];
};

/** Departments are matched case-insensitively and with trimmed spaces, so "ICT " and "ict" are one department. */
export const deptKey = (d: string) => d.trim().toLowerCase();
export const deptLabel = (names: string[]) =>
  names.map((n) => n.trim()).sort((a, b) => b.length - a.length)[0] ?? "";

export function byDepartment(
  budgets: BudgetLine[],
  spend: SpendLine[],
  t: Thresholds,
  elapsed: number,
): { rows: DeptRow[]; untaggedAmount: number; untaggedCount: number } {
  const keys = new Map<string, string[]>();
  for (const b of budgets)
    keys.set(deptKey(b.department), [...(keys.get(deptKey(b.department)) ?? []), b.department]);
  for (const s of spend)
    if (s.department)
      keys.set(deptKey(s.department), [...(keys.get(deptKey(s.department)) ?? []), s.department]);
  const rows: DeptRow[] = [];
  for (const [k, names] of keys) {
    const bs = budgets.filter((b) => deptKey(b.department) === k);
    const ss = spend.filter((s) => s.department && deptKey(s.department) === k);
    const cats = [...new Set([...bs.map((b) => b.category), ...ss.map((s) => s.category)])].sort();
    const categories = cats.map((category) => {
      const allocated = bs.filter((b) => b.category === category).reduce((a, b) => a + b.amount, 0);
      const spent = ss.filter((s) => s.category === category).reduce((a, s) => a + s.amount, 0);
      return {
        category,
        allocated,
        spent,
        used: pct(spent, allocated),
        remaining: allocated - spent,
        flag: flagFor(allocated, spent, t, elapsed),
      };
    });
    const allocated = categories.reduce((a, c) => a + c.allocated, 0);
    const spent = categories.reduce((a, c) => a + c.spent, 0);
    rows.push({
      department: deptLabel(names),
      allocated,
      spent,
      used: pct(spent, allocated),
      remaining: allocated - spent,
      flag: flagFor(allocated, spent, t, elapsed),
      categories,
    });
  }
  rows.sort((a, b) => b.used - a.used || a.department.localeCompare(b.department));
  const untagged = spend.filter((s) => !s.department || !s.department.trim());
  return {
    rows,
    untaggedAmount: untagged.reduce((a, s) => a + s.amount, 0),
    untaggedCount: untagged.length,
  };
}

/** A suggestion is only made when exactly one department has a budget for that category in the period. */
export function suggestDepartment(category: string, budgets: BudgetLine[]): string | null {
  const owners = [
    ...new Set(budgets.filter((b) => b.category === category).map((b) => deptKey(b.department))),
  ];
  if (owners.length !== 1) return null;
  return deptLabel(
    budgets.filter((b) => deptKey(b.department) === owners[0]).map((b) => b.department),
  );
}

export function tagProblem(ids: string[], department: string, known: string[]): string | null {
  if (!ids.length) return "Choose at least one expense.";
  if (ids.length > 200) return "Tag at most 200 expenses at a time.";
  if (!department.trim()) return "Choose a department.";
  if (!known.some((k) => deptKey(k) === deptKey(department)))
    return "That department has no budget in any period. Pick one from the list.";
  return null;
}
