// B7 TVC-028 ODeL delivery monitoring: thresholds, measures and traffic-light rating. Pure (no database).
// Only three numbers come from TVETS 05:2023 itself; every other threshold is the institution's own and is labelled so.

export type Threshold = {
  key: string;
  label: string;
  value: number;
  unit: string;
  source: "standard" | "institution";
  clauseRef: string | null;
};
export const DEFAULTS: Threshold[] = [
  {
    key: "max_sittings",
    label: "Most sittings allowed in a unit",
    value: 3,
    unit: "sittings",
    source: "standard",
    clauseRef: "4.7.4",
  },
  {
    key: "blended_min",
    label: "Blended learning: least share online",
    value: 30,
    unit: "%",
    source: "standard",
    clauseRef: "3.2",
  },
  {
    key: "blended_max",
    label: "Blended learning: most share online",
    value: 79,
    unit: "%",
    source: "standard",
    clauseRef: "3.2",
  },
  {
    key: "inactive_days",
    label: "Days without logging in before a learner is flagged",
    value: 14,
    unit: "days",
    source: "institution",
    clauseRef: "4.8.3",
  },
  {
    key: "live_held_min",
    label: "Live sessions held, of those planned",
    value: 90,
    unit: "%",
    source: "institution",
    clauseRef: "4.7.1",
  },
  {
    key: "marking_days_max",
    label: "Days to mark submitted work",
    value: 14,
    unit: "days",
    source: "institution",
    clauseRef: "4.7.5",
  },
  {
    key: "feedback_rate_min",
    label: "Learners giving course feedback",
    value: 30,
    unit: "%",
    source: "institution",
    clauseRef: "4.9.3",
  },
  {
    key: "active_learners_min",
    label: "Learners active in the period",
    value: 80,
    unit: "%",
    source: "institution",
    clauseRef: "4.8.3",
  },
];
export type Rag = "green" | "amber" | "red" | "none";
/** Higher is better: green at or above target, amber within 10 points, red below. */
export function ragHigher(value: number | null, target: number): Rag {
  if (value === null) return "none";
  if (value >= target) return "green";
  return value >= target - 10 ? "amber" : "red";
}
/** Lower is better: green at or under target, amber within 50% over, red beyond. */
export function ragLower(value: number | null, target: number): Rag {
  if (value === null) return "none";
  if (value <= target) return "green";
  return value <= target * 1.5 ? "amber" : "red";
}
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10;
}
export type Metrics = {
  learners: number;
  activeLearners: number;
  inactiveLearners: number;
  liveScheduled: number;
  liveHeld: number;
  liveCancelled: number;
  markingMedianDays: number | null;
  markingOverdue: number;
  feedbackResponses: number;
  maxSittingsSeen: number;
  overSittings: number;
};
export function rate(m: Metrics, t: Record<string, number>) {
  const active = pct(m.activeLearners, m.learners);
  const live =
    m.liveScheduled - m.liveCancelled > 0
      ? pct(m.liveHeld, m.liveScheduled - m.liveCancelled)
      : null;
  const fb = pct(m.feedbackResponses, m.learners);
  return {
    activeLearners: {
      value: active,
      target: t.active_learners_min,
      rag: ragHigher(active, t.active_learners_min),
    },
    liveHeld: { value: live, target: t.live_held_min, rag: ragHigher(live, t.live_held_min) },
    marking: {
      value: m.markingMedianDays,
      target: t.marking_days_max,
      rag: ragLower(m.markingMedianDays, t.marking_days_max),
    },
    feedback: { value: fb, target: t.feedback_rate_min, rag: ragHigher(fb, t.feedback_rate_min) },
    sittings: {
      value: m.maxSittingsSeen,
      target: t.max_sittings,
      rag: m.overSittings > 0 ? ("red" as Rag) : ("green" as Rag),
    },
  };
}
export const overall = (r: Record<string, { rag: Rag }>): Rag => {
  const v = Object.values(r).map((x) => x.rag);
  return v.includes("red")
    ? "red"
    : v.includes("amber")
      ? "amber"
      : v.every((x) => x === "none")
        ? "none"
        : "green";
};
export function thresholdProblem(key: string, value: number): string | null {
  const d = DEFAULTS.find((x) => x.key === key);
  if (!d) return "Unknown measure.";
  if (d.source === "standard")
    return "This number comes from the standard and cannot be changed here.";
  if (!Number.isFinite(value) || value <= 0) return "Enter a number above zero.";
  if (d.unit === "%" && value > 100) return "A percentage cannot exceed 100.";
  if (d.unit === "days" && value > 90) return "Keep day limits to 90 or fewer.";
  return null;
}
