import { daysBetween, streak, type Ctx } from "../dash-kit";
import {
  buildEvents,
  learnerActiveDays,
  loadWorld,
  type LearnerEvent,
  type LearnerWorld,
} from "./events";
import { goalSummary } from "./goals";

/* ------------------------------------------------------------------------------------------------
 * Achievements. Every badge is a plain rule over facts the learner already has: no points, no
 * rankings, nothing a learner can earn by clicking. A badge says what it needs (`rule`), how far
 * the learner is (`current` of `target`) and, once earned, the day it was earned.
 * ---------------------------------------------------------------------------------------------- */

export type BadgeGroup = "start" | "habit" | "coverage" | "feedback" | "finish";

export interface Badge {
  id: string;
  group: BadgeGroup;
  /** i18n key stem; the client adds .title and .rule */
  rule: string;
  current: number;
  target: number;
  earned: boolean;
  earnedOn: string | null;
  params: Record<string, unknown>;
}

interface Ctx2 {
  w: LearnerWorld;
  events: LearnerEvent[];
  added: LearnerEvent[];
  days: string[];
}

const badge = (
  id: string,
  group: BadgeGroup,
  current: number,
  target: number,
  earnedOn: string | null,
  params: Record<string, unknown> = {},
): Badge => ({
  id,
  group,
  rule: `ach.${id}`,
  current: Math.min(current, target),
  target,
  earned: current >= target,
  earnedOn: current >= target ? earnedOn : null,
  params,
});

/** The day the nth event of a list happened (oldest first), or null. */
function nthDay(list: LearnerEvent[], n: number): string | null {
  const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
  return sorted[n - 1]?.day ?? null;
}

/** First day on which a run of `len` consecutive active days was completed. */
function streakReachedOn(days: string[], len: number): string | null {
  const sorted = [...new Set(days)].sort();
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && daysBetween(sorted[i - 1], sorted[i]) === 1 ? run + 1 : 1;
    if (run >= len) return sorted[i];
  }
  return null;
}

export function computeBadges(w: LearnerWorld, events = buildEvents(w)): Badge[] {
  const added = events.filter((e) => e.kind === "evidence_added");
  const days = learnerActiveDays(events);
  const x: Ctx2 = { w, events, added, days };
  const acceptedCount = w.facts.evidence.filter((e) => e.status === "accepted").length;
  const acceptedDay = (() => {
    const list = w.facts.evidence
      .filter((e) => e.status === "accepted")
      .map((e) => e.submittedAt ?? e.collectedAt)
      .sort();
    return list[0] ? list[0].slice(0, 10) : null;
  })();
  const longest = streak(x.days, w.today).longest;
  const kinds = new Set(
    w.facts.evidence.filter((e) => e.status !== "withdrawn").map((e) => e.mime.split("/")[0]),
  );
  const fullUnits = w.units.filter((u) => u.total > 0 && u.covered === u.total);
  const total = w.units.reduce((n, u) => n + u.total, 0);
  const covered = w.units.reduce((n, u) => n + u.covered, 0);
  const acked = events.filter((e) => e.kind === "feedback_acknowledged");
  const quickAcks = ackWithin48h(x);
  const goal = goalSummary(w);
  const goalWeeksHit = goal.history.filter((h) => h.hit === true).length;
  const submitted = events.find((e) => e.kind === "portfolio_state" && e.params.to === "submitted");
  const verified = events.find((e) => e.kind === "portfolio_state" && e.params.to === "verified");
  const noReturnsRecently = !w.facts.evidence.some((e) => e.status === "returned");

  return [
    badge("first_evidence", "start", added.length, 1, nthDay(added, 1)),
    badge("five_evidence", "start", added.length, 5, nthDay(added, 5)),
    badge("ten_evidence", "start", added.length, 10, nthDay(added, 10)),
    badge("first_accepted", "start", acceptedCount, 1, acceptedDay),
    badge("mixed_media", "start", kinds.size, 2, null, { kinds: [...kinds] }),
    badge("streak_3", "habit", longest, 3, streakReachedOn(days, 3)),
    badge("streak_7", "habit", longest, 7, streakReachedOn(days, 7)),
    badge(
      "goal_week",
      "habit",
      goalWeeksHit,
      1,
      goal.history.find((h) => h.hit)?.weekStart ?? null,
    ),
    badge("goal_month", "habit", goal.streakWeeks, 4, null),
    badge("unit_complete", "coverage", fullUnits.length, 1, null, {
      units: fullUnits.map((u) => u.code),
    }),
    badge("half_covered", "coverage", covered, Math.max(1, Math.ceil(total / 2)), null, { total }),
    badge("all_covered", "coverage", covered, Math.max(1, total), null, { total }),
    badge(
      "read_feedback",
      "feedback",
      acked.length,
      1,
      acked.length ? acked[acked.length - 1].day : null,
    ),
    badge("quick_reply", "feedback", quickAcks, 3, null),
    badge("clean_slate", "feedback", noReturnsRecently && added.length > 0 ? 1 : 0, 1, null),
    badge("submitted", "finish", submitted ? 1 : 0, 1, submitted?.day ?? null),
    badge("verified", "finish", verified ? 1 : 0, 1, verified?.day ?? null),
  ];
}

/** Feedback the learner opened within two days of receiving it. */
function ackWithin48h({ events }: Ctx2): number {
  const given = new Map(
    events
      .filter((e) => e.kind === "feedback_given")
      .map((e) => [String(e.params.feedbackId), e.at]),
  );
  let n = 0;
  for (const a of events.filter((e) => e.kind === "feedback_acknowledged")) {
    const g = given.get(String(a.params.feedbackId));
    if (g && Date.parse(a.at) - Date.parse(g) <= 2 * 86_400_000) n++;
  }
  return n;
}

export function achievements(c: Ctx) {
  const w = loadWorld(c);
  const badges = computeBadges(w);
  const earned = badges.filter((b) => b.earned);
  const groups: BadgeGroup[] = ["start", "habit", "coverage", "feedback", "finish"];
  return {
    earned: earned.length,
    total: badges.length,
    badges,
    groups: groups.map((g) => ({
      id: g,
      earned: badges.filter((b) => b.group === g && b.earned).length,
      total: badges.filter((b) => b.group === g).length,
    })),
    nearest: badges
      .filter((b) => !b.earned && b.current > 0)
      .sort((a, b) => b.current / b.target - a.current / a.target)
      .slice(0, 3),
    latest: [...earned]
      .filter((b) => b.earnedOn)
      .sort((a, b) => String(b.earnedOn).localeCompare(String(a.earnedOn)))
      .slice(0, 3),
  };
}
