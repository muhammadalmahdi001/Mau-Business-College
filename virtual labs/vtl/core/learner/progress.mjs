// Derives a learner's statistics, streaks, XP and level from data the platform already records:
// the run log (new) and the platform's own `attempt:<ID>` records (older history). Nothing here is
// stored: it is recomputed on demand so it can never drift from the underlying evidence.
import { addDays, clamp, dayKey, daysBetween, weekStart } from "./util.mjs";

export const XP = Object.freeze({
  firstRun: 20,
  repeatDay: 5,
  repeatDayCap: 15,
  trackComplete: 50,
  taskAccepted: 100,
  taskOnTimeBonus: 20,
  review: 3,
  reviewDayCap: 15,
  quizPass: 30,
  quizPerfect: 10,
});

/** XP needed to *reach* level n (level 1 needs 0): 50·n·(n−1). */
export const xpForLevel = (n) => 50 * n * (n - 1);

export function levelFromXp(xp) {
  let n = 1;
  while (xpForLevel(n + 1) <= xp) n++;
  const base = xpForLevel(n);
  const next = xpForLevel(n + 1);
  return {
    level: n,
    xp,
    base,
    next,
    intoLevel: xp - base,
    span: next - base,
    pct: Math.round(((xp - base) / (next - base)) * 100),
  };
}

/**
 * One list of timestamped activity combining the run log with legacy attempt history.
 * Attempt history entries older than the first logged run are added; newer ones are already
 * in the run log, so counting both would double count.
 */
export function activityEvents(runs, attempts) {
  const events = runs.map((r) => ({ featureId: r.featureId, at: r.at, ok: r.ok, lab: r.lab }));
  const firstLogged = runs.length ? runs.reduce((m, r) => (r.at < m ? r.at : m), runs[0].at) : null;
  for (const [id, a] of attempts) {
    const lab = a.lab || null;
    for (const h of a.history || []) {
      if (!firstLogged || h.at < firstLogged)
        events.push({ featureId: id, at: h.at, ok: h.ok !== false, lab, legacy: true });
    }
  }
  return events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/**
 * Streaks over a set of active days. `rest` days are declared days off: they neither extend nor
 * break a streak (a rest day with real activity just counts as an active day).
 */
export function streaks(days, today, rest = []) {
  const act = new Set(days);
  const off = new Set(rest.filter((d) => !act.has(d)));
  const sorted = [...act].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    let joined = false;
    if (prev) {
      joined = true;
      for (let x = addDays(prev, 1); x < d; x = addDays(x, 1))
        if (!off.has(x)) {
          joined = false;
          break;
        }
    }
    run = joined ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  // current streak: today may still be empty, and rest days are skipped
  let day = today;
  if (!act.has(day)) day = addDays(day, -1);
  while (off.has(day) && day > "1970-01-02") day = addDays(day, -1);
  let current = 0;
  while (act.has(day)) {
    current++;
    day = addDays(day, -1);
    while (off.has(day) && day > "1970-01-02") day = addDays(day, -1);
  }
  return { current, longest, activeToday: act.has(today) };
}

/**
 * @param {object} p
 * @param {Array}  p.runs         run-log records
 * @param {Map}    p.attempts     featureId -> platform attempt record
 * @param {Map}    p.registry     the service registry (for lab totals)
 * @param {number} p.tzOffsetMin  browser timezone offset
 * @param {Date}   p.now
 * @param {object} p.extra        { tasksAccepted, tasksOnTime, tracksComplete, reviews:[{at}], notes }
 */
export function computeStats({
  runs,
  attempts,
  registry,
  tzOffsetMin = 0,
  now = new Date(),
  extra = {},
}) {
  const today = dayKey(now.toISOString(), tzOffsetMin);
  const events = activityEvents(runs, attempts);

  // runs per feature: whichever source saw more, because stateful services leave no attempt record
  const logged = new Map();
  const okRuns = new Map();
  for (const r of runs) {
    logged.set(r.featureId, (logged.get(r.featureId) || 0) + 1);
    if (r.ok) okRuns.set(r.featureId, (okRuns.get(r.featureId) || 0) + 1);
  }
  const perFeature = new Map();
  for (const id of new Set([...logged.keys(), ...attempts.keys()])) {
    const a = attempts.get(id);
    const count = Math.max(logged.get(id) || 0, a ? a.count || 0 : 0);
    perFeature.set(id, count);
    if (!okRuns.has(id) && count > 0 && a) okRuns.set(id, a.count || 0);
  }

  const tried = new Set([...perFeature.entries()].filter(([, c]) => c > 0).map(([id]) => id));
  const totalRuns = [...perFeature.values()].reduce((x, y) => x + y, 0);

  const activeDays = new Set(events.map((e) => dayKey(e.at, tzOffsetMin)));
  const st = streaks([...activeDays], today, extra.rest || []);

  const labs = {};
  for (const s of registry.values()) {
    if (s.actor !== "student") continue;
    const L = (labs[s.lab] ||= { lab: s.lab, total: 0, tried: 0, runs: 0 });
    L.total++;
    if (tried.has(s.id)) L.tried++;
    L.runs += perFeature.get(s.id) || 0;
  }
  for (const L of Object.values(labs)) L.pct = L.total ? Math.round((L.tried / L.total) * 100) : 0;

  // XP: first run of each feature, small credit for returning on a different day, plus extras.
  const firstDayPerFeature = new Map();
  const repeatByDay = new Map();
  for (const e of events) {
    if (!e.ok) continue;
    const d = dayKey(e.at, tzOffsetMin);
    const seen = firstDayPerFeature.get(e.featureId);
    if (!seen) firstDayPerFeature.set(e.featureId, new Set([d]));
    else if (!seen.has(d)) {
      seen.add(d);
      repeatByDay.set(d, (repeatByDay.get(d) || 0) + 1);
    }
  }
  let repeatXp = 0;
  for (const n of repeatByDay.values()) repeatXp += Math.min(XP.repeatDayCap, n * XP.repeatDay);
  const reviewByDay = new Map();
  for (const r of extra.reviews || []) {
    const d = dayKey(r.at, tzOffsetMin);
    reviewByDay.set(d, (reviewByDay.get(d) || 0) + 1);
  }
  let reviewXp = 0;
  for (const n of reviewByDay.values()) reviewXp += Math.min(XP.reviewDayCap, n * XP.review);

  const xpParts = {
    firstRuns: firstDayPerFeature.size * XP.firstRun,
    repeats: repeatXp,
    tracks: (extra.tracksComplete || 0) * XP.trackComplete,
    tasks:
      (extra.tasksAccepted || 0) * XP.taskAccepted + (extra.tasksOnTime || 0) * XP.taskOnTimeBonus,
    reviews: reviewXp,
    challenges: (extra.challengeDays || 0) * 10,
    quizzes:
      (extra.quizzesPassed || 0) * XP.quizPass + (extra.quizzesPerfect || 0) * XP.quizPerfect,
  };
  const baseXp = Object.values(xpParts).reduce((x, y) => x + y, 0);

  // this-week vs last-week activity
  const thisWeek = weekStart(today);
  const lastWeek = addDays(thisWeek, -7);
  let runsThisWeek = 0;
  let runsLastWeek = 0;
  for (const e of events) {
    const d = dayKey(e.at, tzOffsetMin);
    const w = weekStart(d);
    if (w === thisWeek) runsThisWeek++;
    else if (w === lastWeek) runsLastWeek++;
  }

  const hours = new Array(24).fill(0);
  for (const e of events)
    hours[
      Math.floor(
        ((((Date.parse(e.at) - tzOffsetMin * 60000) % 86400000) + 86400000) % 86400000) / 3600000,
      )
    ]++;

  return {
    today,
    featuresTried: tried.size,
    featuresTotal: Object.values(labs).reduce((n, l) => n + l.total, 0),
    labsTouched: Object.values(labs).filter((l) => l.tried > 0).length,
    totalRuns,
    failedRuns: runs.filter((r) => !r.ok).length,
    activeDays: activeDays.size,
    streak: st,
    runsThisWeek,
    runsLastWeek,
    labs: Object.values(labs).sort((a, b) => b.pct - a.pct || a.lab.localeCompare(b.lab)),
    perFeature,
    okRuns,
    hours,
    xpParts,
    baseXp,
    notes: extra.notes || 0,
    tasksAccepted: extra.tasksAccepted || 0,
    tracksComplete: extra.tracksComplete || 0,
    reviewsDone: (extra.reviews || []).length,
    challengeDays: extra.challengeDays || 0,
    challengeStreak: extra.challengeStreak || 0,
    quizzesPassed: extra.quizzesPassed || 0,
    quizzesPerfect: extra.quizzesPerfect || 0,
    favourites: extra.favourites || 0,
    level: levelFromXp(baseXp).level,
    longestRunMs: runs.reduce((m, r) => Math.max(m, r.ms || 0), 0),
  };
}

/** Activity grid for the heat-map: last `days` days ending today, oldest first. */
export function activityGrid(events, tzOffsetMin, today, days = 140) {
  const counts = new Map();
  for (const e of events)
    counts.set(dayKey(e.at, tzOffsetMin), (counts.get(dayKey(e.at, tzOffsetMin)) || 0) + 1);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    out.push({ day: d, count: counts.get(d) || 0 });
  }
  const max = Math.max(1, ...out.map((c) => c.count));
  return out.map((c) => ({
    ...c,
    level: c.count === 0 ? 0 : clamp(Math.ceil((c.count / max) * 4), 1, 4),
  }));
}
