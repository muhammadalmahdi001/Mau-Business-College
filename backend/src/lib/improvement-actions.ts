// A14 (FDB017) — course improvement action plans: what QA decided to change after reading a course's evaluation, who owns
// it, when it is due and what came of it. Nothing of this existed (no model, route or screen). Pure rules, no database imports.
export const ACTION_STATUSES = ["OPEN", "IN_PROGRESS", "DONE", "DROPPED"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export type NewAction = {
  title: string;
  detail?: string | null;
  source?: string | null;
  ownerName?: string | null;
  dueDate?: Date | null;
};
export type Problem = { status: 400 | 409; message: string };

export function checkNewAction(a: NewAction, now = new Date()): Problem | null {
  const title = a.title.trim();
  if (title.length < 3 || title.length > 120)
    return { status: 400, message: "Give the action a title of 3 to 120 characters." };
  if ((a.detail ?? "").length > 2000)
    return { status: 400, message: "Details can be at most 2000 characters." };
  if ((a.source ?? "").length > 300)
    return { status: 400, message: "The source note can be at most 300 characters." };
  if ((a.ownerName ?? "").trim().length > 80)
    return { status: 400, message: "The owner's name can be at most 80 characters." };
  if (a.dueDate) {
    const day = 86_400_000;
    if (a.dueDate.getTime() < now.getTime() - day)
      return { status: 400, message: "The due date has already passed." };
    if (a.dueDate.getTime() > now.getTime() + 3 * 366 * day)
      return { status: 400, message: "The due date is more than three years away." };
  }
  return null;
}

const ALLOWED: Record<ActionStatus, ActionStatus[]> = {
  OPEN: ["IN_PROGRESS", "DONE", "DROPPED"],
  IN_PROGRESS: ["OPEN", "DONE", "DROPPED"],
  DONE: ["OPEN"],
  DROPPED: ["OPEN"],
};

/** Closing an action (done or dropped) must say what happened, so the plan is evidence and not just a tick. */
export function transitionProblem(
  from: ActionStatus,
  to: ActionStatus,
  outcomeNote?: string | null,
): Problem | null {
  if (from === to)
    return {
      status: 409,
      message: `This action is already ${to.toLowerCase().replace("_", " ")}.`,
    };
  if (!ALLOWED[from].includes(to))
    return {
      status: 409,
      message: `An action that is ${from.toLowerCase().replace("_", " ")} can't move to ${to.toLowerCase().replace("_", " ")}.`,
    };
  if ((to === "DONE" || to === "DROPPED") && (outcomeNote ?? "").trim().length < 3)
    return { status: 400, message: "Say briefly what was done, or why it was dropped." };
  if ((outcomeNote ?? "").length > 2000)
    return { status: 400, message: "The outcome note can be at most 2000 characters." };
  return null;
}

export function isOpen(s: string): boolean {
  return s === "OPEN" || s === "IN_PROGRESS";
}

type ActionRow = { id: string; status: string; dueDate: Date | null; createdAt: Date };
/** Overdue first, then by due date, then undated; closed ones last, newest first. */
export function orderActions<T extends ActionRow>(
  rows: T[],
  now = new Date(),
): (T & { overdue: boolean })[] {
  const withFlag = rows.map((r) => ({
    ...r,
    overdue: isOpen(r.status) && !!r.dueDate && r.dueDate.getTime() < now.getTime(),
  }));
  const rank = (r: (typeof withFlag)[number]) =>
    !isOpen(r.status) ? 3 : r.overdue ? 0 : r.dueDate ? 1 : 2;
  return withFlag.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    // closed actions: newest first (a missing due date must not float them to the top)
    if (rank(a) === 3) return b.createdAt.getTime() - a.createdAt.getTime();
    return (
      (a.dueDate?.getTime() ?? 0) - (b.dueDate?.getTime() ?? 0) ||
      b.createdAt.getTime() - a.createdAt.getTime()
    );
  });
}

export function actionSummary(rows: ActionRow[], now = new Date()) {
  const counts: Record<ActionStatus, number> = { OPEN: 0, IN_PROGRESS: 0, DONE: 0, DROPPED: 0 };
  for (const r of rows)
    if ((ACTION_STATUSES as readonly string[]).includes(r.status))
      counts[r.status as ActionStatus]++;
  const overdue = rows.filter(
    (r) => isOpen(r.status) && r.dueDate && r.dueDate.getTime() < now.getTime(),
  ).length;
  // Share of the actions still counted (dropped ones are not held against the plan) that are done.
  const counted = counts.OPEN + counts.IN_PROGRESS + counts.DONE;
  return {
    ...counts,
    overdue,
    total: rows.length,
    completionPercent: counted === 0 ? null : Math.round((counts.DONE / counted) * 100),
  };
}
