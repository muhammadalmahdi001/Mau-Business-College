import { effectiveDueAt } from "../../platform/settings/consumers";
import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { DAY_MS, queueNotification, type PortfolioDoc } from "../../runtime/domain";

export interface ReminderPlan {
  portfolioId: string;
  offsetDays: number;
  kind: "upcoming" | "due_today" | "overdue";
  sendAfter: string;
  recipients: string[];
}
const DONE = new Set(["submitted", "under_review", "verified", "archived", "withdrawn"]);

/** Next occurrence of local `hour:00` at or after `fromMs`, so night-time reminders wait for the morning (UTC offset = Kenya +180 by default). */
export function nextSendWindow(
  fromMs: number,
  quietFrom = 21,
  quietTo = 7,
  offMin = 180,
  sendHour = 8,
): number {
  const local = new Date(fromMs + offMin * 60000);
  const h = local.getUTCHours() + local.getUTCMinutes() / 60;
  const quiet = quietFrom > quietTo ? h >= quietFrom || h < quietTo : h >= quietFrom && h < quietTo;
  if (!quiet) return fromMs;
  const day =
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + (h >= quietFrom ? 1 : 0),
      sendHour,
    ) -
    offMin * 60000;
  return day;
}

/** Decides which reminders a portfolio needs today. Pure; exported so the planner UI can preview it. */
export function planReminders(
  p: { id: string; learnerId: string; trainerId?: string; state: string; dueAt?: string },
  nowMs: number,
  offsets = [7, 3, 1],
  overdueRepeatDays = [1, 3, 7],
): ReminderPlan[] {
  if (!p.dueAt || DONE.has(p.state)) return [];
  const due = Date.parse(p.dueAt);
  if (!Number.isFinite(due)) return [];
  const daysLeft = Math.floor((due - nowMs) / DAY_MS);
  const out: ReminderPlan[] = [];
  const send = new Date(nextSendWindow(nowMs)).toISOString();
  if (daysLeft >= 0 && offsets.includes(daysLeft))
    out.push({
      portfolioId: p.id,
      offsetDays: daysLeft,
      kind: daysLeft === 0 ? "due_today" : "upcoming",
      sendAfter: send,
      recipients: [p.learnerId],
    });
  if (daysLeft === 0 && !out.length)
    out.push({
      portfolioId: p.id,
      offsetDays: 0,
      kind: "due_today",
      sendAfter: send,
      recipients: [p.learnerId],
    });
  const late = Math.floor((nowMs - due) / DAY_MS);
  if (nowMs > due && overdueRepeatDays.includes(late))
    out.push({
      portfolioId: p.id,
      offsetDays: -late,
      kind: "overdue",
      sendAfter: send,
      recipients: [p.learnerId, ...(p.trainerId ? [p.trainerId] : [])],
    });
  return out;
}

export default defineService<
  { mode?: "sweep"; offsets?: number[]; overdueRepeatDays?: number[] },
  { examined: number; queued: number; duplicates: number; plans: ReminderPlan[] }
>(
  {
    code: "POE-AUTO-005",
    name: "Queue deadline reminders with quiet-hours handling",
    roles: ["system_admin", "institution_admin", "programme_coordinator"],
  },
  ({ offsets, overdueRepeatDays }, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    ensure(
      !offsets || offsets.every((d) => Number.isInteger(d) && d >= 0),
      "offsets must be whole days >= 0",
    );
    let queued = 0,
      dup = 0,
      examined = 0;
    const plans: ReminderPlan[] = [];
    for (const { doc: p } of rt.store.list<PortfolioDoc>(C.portfolio)) {
      examined++;
      // Approved extra time moves the deadline, so a learner with an accommodation is not nagged or marked overdue by the original date.
      const grants = rt.store
        .list<{
          portfolioId: string;
          kind: "extra_time";
          extraTimePct?: number;
          revokedAt?: string;
        }>("accommodation.grants", (g) => g.portfolioId === p.id)
        .map((g) => g.doc);
      const effective =
        p.dueAt && grants.length ? effectiveDueAt(p.createdAt, p.dueAt, grants).dueAt : p.dueAt;
      for (const plan of planReminders(
        { ...p, dueAt: effective },
        now.getTime(),
        offsets,
        overdueRepeatDays,
      )) {
        plans.push(plan);
        for (const to of plan.recipients) {
          const r = queueNotification(
            rt.store,
            {
              to,
              channel: "email",
              template: `deadline.${plan.kind}`,
              vars: { portfolioId: p.id, dueAt: effective!, daysLeft: String(plan.offsetDays) },
              dedupeKey: `deadline:${p.id}:${plan.kind}:${plan.offsetDays}:${to}`,
              sendAfter: plan.sendAfter,
            },
            now.toISOString(),
          );
          r.queued ? queued++ : dup++;
        }
      }
    }
    return { examined, queued, duplicates: dup, plans };
  },
);
