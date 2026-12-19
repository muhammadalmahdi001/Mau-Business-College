// Daily challenge. Every learner gets the same small goal each calendar day: a feature, and one of
// three kinds of task. Completion is judged from the run log and journal, never self-reported.
//   run   – run the feature successfully
//   vary  – run it successfully twice with different inputs (what changes when you change one thing?)
//   note  – run it successfully and write a journal note about it
// The day's challenge is a pure function of the date, so it can be recomputed for any past day.
import { createHash } from "node:crypto";
import { addDays, dayKey } from "./util.mjs";

export const KINDS = ["run", "vary", "note"];
export const CHALLENGE_XP = 10;

const hashInt = (text) => createHash("sha256").update(text).digest().readUInt32BE(0);

/** Features a challenge may use: learner-visible and stateless, sorted so the pick is stable. */
export function eligible(registry) {
  return [...registry.values()]
    .filter((s) => s.actor === "student" && !s.stateful)
    .map((s) => s.id)
    .sort();
}

export function challengeFor(day, ids) {
  if (!ids.length) return null;
  const h = hashInt(`vtl-challenge|${day}`);
  return {
    day,
    featureId: ids[h % ids.length],
    kind: KINDS[Math.floor(h / ids.length) % KINDS.length],
  };
}

export const GOAL_TEXT = {
  run: (title) => `Run “${title}” successfully.`,
  vary: (title) => `Run “${title}” twice with different inputs and see what changes.`,
  note: (title) => `Run “${title}”, then write a journal note about what you found.`,
};

const stable = (o) => JSON.stringify(o, Object.keys(o || {}).sort());

/**
 * @param def        { featureId, kind }
 * @param okRuns     successful runs of that feature on that local day
 * @param notes      journal notes about that feature created on that day
 */
export function evaluate(def, okRuns, notes) {
  const mine = okRuns.filter((r) => r.featureId === def.featureId);
  if (def.kind === "run")
    return { done: mine.length >= 1, have: Math.min(mine.length, 1), need: 1 };
  if (def.kind === "vary") {
    const distinct = new Set(mine.map((r) => stable(r.input))).size;
    return { done: distinct >= 2, have: Math.min(distinct, 2), need: 2 };
  }
  const hasNote = notes.some((n) => n.featureId === def.featureId);
  const have = (mine.length >= 1 ? 1 : 0) + (hasNote ? 1 : 0);
  return { done: have === 2, have, need: 2 };
}

/** Days (YYYY-MM-DD) on which the learner completed that day's challenge. */
export function completedDays(runs, notes, ids, tzOffsetMin = 0) {
  const byDay = new Map();
  for (const r of runs) {
    if (!r.ok) continue;
    const d = dayKey(r.at, tzOffsetMin);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(r);
  }
  const notesByDay = new Map();
  for (const n of notes) {
    const d = dayKey(n.createdAt, tzOffsetMin);
    if (!notesByDay.has(d)) notesByDay.set(d, []);
    notesByDay.get(d).push(n);
  }
  const done = new Set();
  for (const [day, list] of byDay) {
    const def = challengeFor(day, ids);
    if (def && evaluate(def, list, notesByDay.get(day) || []).done) done.add(day);
  }
  return done;
}

/** Consecutive completed days ending today (or yesterday if today is not done yet). */
export function challengeStreak(done, today) {
  let day = done.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (done.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of [...done].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  return { current: n, longest };
}
