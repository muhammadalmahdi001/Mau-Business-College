// AI010 — study plans. Deterministic plan built from REAL deadlines; used as
// the answer when no AI model is configured and as the fact sheet the model
// must stay inside. Pure: no prisma.

export interface DeadlineItem {
  unit: string;
  title: string;
  kind: string;
  dueAt: Date;
}
export interface PlanDay {
  date: string;
  sessions: string[];
}

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Sessions to schedule for an item: more for assessments, fewer when due very soon. */
export function sessionsFor(item: DeadlineItem, now: Date): number {
  const daysLeft = Math.max(0, Math.ceil((item.dueAt.getTime() - now.getTime()) / DAY));
  const base = item.kind === "assessment" ? 3 : 2;
  return Math.max(1, Math.min(base, daysLeft));
}

/**
 * Spreads each item's sessions over the days before its due date (latest
 * first), never earlier than `now`, at most `maxPerDay` sessions per day.
 */
export function buildStudyPlan(
  items: DeadlineItem[],
  now: Date,
  horizonDays = 7,
  maxPerDay = 2,
): PlanDay[] {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const days: PlanDay[] = Array.from({ length: horizonDays }, (_, i) => ({
    date: iso(new Date(start.getTime() + i * DAY)),
    sessions: [],
  }));
  const sorted = [...items]
    .filter((i) => i.dueAt > now)
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  for (const item of sorted) {
    let n = sessionsFor(item, now);
    const dueIdx = Math.min(
      horizonDays - 1,
      Math.floor((item.dueAt.getTime() - start.getTime()) / DAY),
    );
    for (let idx = dueIdx; idx >= 0 && n > 0; idx -= 1) {
      if (days[idx].sessions.length < maxPerDay) {
        days[idx].sessions.push(
          `${item.unit}: prepare for ${item.kind} "${item.title}" (due ${iso(item.dueAt)})`,
        );
        n -= 1;
      }
    }
  }
  return days.filter((d) => d.sessions.length > 0);
}

export function renderStudyPlan(plan: PlanDay[]): string {
  if (plan.length === 0) return "";
  return plan
    .map((d) => `${d.date}\n${d.sessions.map((s, i) => `  ${i + 1}. ${s}`).join("\n")}`)
    .join("\n\n");
}
