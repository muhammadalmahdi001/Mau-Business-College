import { ensure } from "../../core/service";
import { addDays, clampInt, countByWeek, lastWeeks, weekStart, type Ctx } from "../dash-kit";
import { buildEvents, evidenceCountsByDay, loadWorld, type LearnerWorld } from "./events";

/* ------------------------------------------------------------------------------------------------
 * Weekly evidence goal. The learner chooses how many pieces of evidence they want to add each week;
 * progress is counted from the evidence they really added. A goal is a personal plan, never a result
 * and never shown to staff as a performance mark.
 * ---------------------------------------------------------------------------------------------- */

export const GOALS = "bff.goals";
export const MIN_GOAL = 1;
export const MAX_GOAL = 14;
export const DEFAULT_GOAL = 3;

interface GoalDoc {
  id: string;
  perWeek: number;
  setAt: string;
  /** Earlier values, newest first, so a past week is judged against the goal that applied then. */
  history: Array<{ perWeek: number; from: string }>;
}

function readGoal(c: Ctx): GoalDoc | null {
  return c.app.store.get<GoalDoc>(GOALS, c.actor.id) ?? null;
}

/** The goal that applied during the week starting `week`. */
function goalForWeek(g: GoalDoc | null, week: string): number | null {
  if (!g) return null;
  const sorted = [{ perWeek: g.perWeek, from: g.setAt }, ...g.history];
  for (const h of sorted) {
    if (weekStart(h.from) <= week) return h.perWeek;
  }
  return null;
}

export function goalSummary(w: LearnerWorld) {
  const events = buildEvents(w);
  const added = events.filter((e) => e.kind === "evidence_added").map((e) => e.at);
  const weeks = lastWeeks(w.today, 8);
  const counts = countByWeek(added, weeks);
  const g = readGoal(w.c);
  const thisWeek = weeks[weeks.length - 1];
  const target = g?.perWeek ?? null;
  const done = counts[thisWeek] ?? 0;
  const daysLeft = 6 - ((new Date(`${w.today}T00:00:00Z`).getUTCDay() + 6) % 7);
  const history = weeks.map((wk) => {
    const t = goalForWeek(g, wk);
    return {
      weekStart: wk,
      count: counts[wk] ?? 0,
      target: t,
      hit: t !== null ? (counts[wk] ?? 0) >= t : null,
      current: wk === thisWeek,
    };
  });
  let streakWeeks = 0;
  for (let i = history.length - 2; i >= 0; i--) {
    if (history[i].hit === true) streakWeeks++;
    else break;
  }
  if (history[history.length - 1].hit === true) streakWeeks++;
  return {
    goal: g ? { perWeek: g.perWeek, setAt: g.setAt } : null,
    suggested: suggestGoal(Object.values(counts)),
    bounds: { min: MIN_GOAL, max: MAX_GOAL },
    thisWeek: {
      weekStart: thisWeek,
      weekEnd: addDays(thisWeek, 6),
      count: done,
      target,
      pct: target ? Math.min(100, Math.round((done / target) * 100)) : null,
      remaining: target ? Math.max(0, target - done) : null,
      daysLeft,
      onTrack: target ? done >= target || done >= Math.floor((target * (7 - daysLeft)) / 7) : null,
    },
    history,
    streakWeeks,
    perDay: evidenceCountsByDay(events),
  };
}

/** A goal the learner could reasonably hit: their recent average, rounded up, never below 1 or above the cap. */
export function suggestGoal(weeklyCounts: number[]): number {
  const recent = weeklyCounts.slice(-4).filter((n) => n > 0);
  if (!recent.length) return DEFAULT_GOAL;
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  return Math.max(MIN_GOAL, Math.min(MAX_GOAL, Math.ceil(avg)));
}

export function getGoals(c: Ctx) {
  return goalSummary(loadWorld(c));
}

export async function setGoal(c: Ctx, body: { perWeek?: unknown }) {
  const w = loadWorld(c);
  const n = clampInt(String(body.perWeek ?? ""), -1, -1, 1000);
  ensure(
    n >= MIN_GOAL && n <= MAX_GOAL,
    `choose a goal between ${MIN_GOAL} and ${MAX_GOAL} pieces of evidence a week`,
  );
  const prev = readGoal(c);
  const doc: GoalDoc = {
    id: c.actor.id,
    perWeek: n,
    setAt: w.nowIso,
    history: prev
      ? [{ perWeek: prev.perWeek, from: prev.setAt }, ...prev.history].slice(0, 20)
      : [],
  };
  c.app.store.put(GOALS, doc.id, doc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "goal.set",
    entity: "learner",
    entityId: c.actor.id,
    data: { perWeek: n, previous: prev?.perWeek ?? null },
  });
  return goalSummary(loadWorld(c));
}
