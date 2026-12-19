// A28 ANA010/ANA021/ANA020/ANA027 — pure builders for resource-effectiveness, trainer-support and intervention analytics.
// Aggregates only. Trainer rows describe workload and support needs; they are not a ranking or an appraisal.
const round1 = (n: number) => Math.round(n * 10) / 10;
const DAY = 86_400_000;

export type ResourceIn = {
  course: string;
  lesson: string;
  views: number;
  viewers: number;
  completions: number;
  enrolled: number;
};
export function resourceEffectivenessRows(items: ResourceIn[]) {
  return items
    .map((i) => {
      const completionRate = i.enrolled > 0 ? round1((i.completions / i.enrolled) * 100) : null;
      const reach = i.enrolled > 0 ? round1((i.viewers / i.enrolled) * 100) : null;
      const signal =
        i.enrolled === 0
          ? "No enrolled students"
          : i.viewers === 0
            ? "Not opened by anyone"
            : (reach ?? 0) >= 50 && (completionRate ?? 0) < 25
              ? "Opened but rarely completed: review content"
              : (reach ?? 0) < 25
                ? "Low reach: promote or reposition"
                : "Healthy";
      return {
        Course: i.course,
        Lesson: i.lesson,
        Views: i.views,
        "Distinct viewers": i.viewers,
        "Reach % of enrolled": reach ?? "n/a",
        Completions: i.completions,
        "Completion % of enrolled": completionRate ?? "n/a",
        Signal: signal,
      };
    })
    .sort(
      (a, b) =>
        Number(a.Signal === "Healthy") - Number(b.Signal === "Healthy") || b.Views - a.Views,
    );
}

export type TrainerIn = {
  trainer: string;
  courses: number;
  pendingMarking: { submittedAt: Date }[];
  gradedDays: number[];
  openInterventions: number;
  closedInterventions: number;
};
export function trainerSupportRows(items: TrainerIn[], now = new Date()) {
  return items
    .map((t) => {
      const waiting = t.pendingMarking.filter(
        (p) => now.getTime() - p.submittedAt.getTime() > 3 * DAY,
      ).length;
      const avg = t.gradedDays.length
        ? round1(t.gradedDays.reduce((a, b) => a + b, 0) / t.gradedDays.length)
        : null;
      const need =
        waiting >= 10 || (avg !== null && avg > 14)
          ? "Offer marking support"
          : waiting > 0
            ? "Watch workload"
            : "No action";
      return {
        Trainer: t.trainer,
        Courses: t.courses,
        "Waiting to be marked": t.pendingMarking.length,
        "Waiting over 3 days": waiting,
        "Avg days to mark": avg ?? "No marked work",
        "Open interventions": t.openInterventions,
        "Closed interventions": t.closedInterventions,
        "Support suggestion": need,
      };
    })
    .sort((a, b) => b["Waiting over 3 days"] - a["Waiting over 3 days"]);
}

export type InterventionIn = {
  course: string;
  status: string;
  outcome: string | null;
  createdAt: Date;
  closedAt: Date | null;
};
export function interventionRows(items: InterventionIn[], bookings: { status: string }[] = []) {
  const closed = items.filter((i) => i.closedAt);
  const avg = closed.length
    ? round1(
        closed.reduce((a, i) => a + (i.closedAt!.getTime() - i.createdAt.getTime()) / DAY, 0) /
          closed.length,
      )
    : null;
  const byOutcome = new Map<string, number>();
  for (const c of closed)
    byOutcome.set(
      c.outcome?.trim() || "No outcome recorded",
      (byOutcome.get(c.outcome?.trim() || "No outcome recorded") ?? 0) + 1,
    );
  return [
    ...["OPEN", "IN_PROGRESS", "CLOSED"].map((s) => ({
      Measure: `Interventions ${s.replace("_", " ").toLowerCase()}`,
      Value: items.filter((i) => i.status === s).length,
    })),
    { Measure: "Average days to close", Value: avg ?? "No closed interventions" },
    ...[...byOutcome.entries()].map(([o, n]) => ({
      Measure: `Closed: ${o.slice(0, 60)}`,
      Value: n,
    })),
    {
      Measure: "Office-hour bookings completed",
      Value: bookings.filter((b) => b.status === "completed").length,
    },
    {
      Measure: "Office-hour no-shows",
      Value: bookings.filter((b) => b.status === "no_show").length,
    },
    ...[...new Set(items.map((i) => i.course))].map((c) => ({
      Measure: `Course: ${c}`,
      Value: items.filter((i) => i.course === c).length,
    })),
  ];
}
