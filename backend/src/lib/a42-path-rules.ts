// A42 PATH — pure rules for learning paths: one unlockState() drives prerequisite, sequential, completion, score, release-date and competency unlocking; plus remedial/enrichment triggers, diagnostics, recommendations, revisions, analytics, RPL credit, referrals and certificate eligibility. No database imports.
export type StepRule = {
  mode: "free" | "sequential";
  prerequisiteUnitIds: string[];
  requirePreviousComplete: boolean;
  minScore: number | null;
  scoreUnitId: string | null;
  releaseAt: Date | null;
  releaseAfterStepId: string | null;
  releaseAfterDays: number | null;
  minAttendancePct: number | null;
  competencyIds: string[];
  minCompetencyLevel: string;
  mandatory: boolean;
};
export const DEFAULT_RULE: StepRule = {
  mode: "free",
  prerequisiteUnitIds: [],
  requirePreviousComplete: false,
  minScore: null,
  scoreUnitId: null,
  releaseAt: null,
  releaseAfterStepId: null,
  releaseAfterDays: null,
  minAttendancePct: null,
  competencyIds: [],
  minCompetencyLevel: "competent",
  mandatory: true,
};
export type StepFact = {
  id: string;
  unitId: string;
  order: number;
  isOptional: boolean;
  rule?: Partial<StepRule> | null;
};
export type LearnerFacts = {
  now: Date;
  completedUnitIds: string[];
  creditedUnitIds?: string[];
  bestScoreByUnit: Record<string, number>;
  attendancePct?: number | null;
  competencyLevels?: Record<string, string>;
  stepCompletedAt?: Record<string, Date>;
};
export const COMPETENCY_RANK: Record<string, number> = {
  not_yet: 0,
  developing: 1,
  competent: 2,
  proficient: 3,
  advanced: 3,
};
export type Reason = {
  code:
    | "prerequisite"
    | "sequence"
    | "completion"
    | "score"
    | "release"
    | "attendance"
    | "competency";
  met: boolean;
  detail: string;
};
export type Unlock = {
  stepId: string;
  unitId: string;
  mandatory: boolean;
  completed: boolean;
  credited: boolean;
  unlocked: boolean;
  status: "completed" | "available" | "locked";
  reasons: Reason[];
  blockedBy: Reason[];
  releasesAt: Date | null;
};
const ruleOf = (s: StepFact): StepRule => ({
  ...DEFAULT_RULE,
  ...(s.rule ?? {}),
  mandatory: s.rule?.mandatory ?? !s.isOptional,
});
const completedUnits = (f: LearnerFacts) =>
  new Set([...f.completedUnitIds, ...(f.creditedUnitIds ?? [])]);
/** PATH002-PATH009: one step against one learner's facts. `steps` is the whole path (ordered) so "previous step" and "after step N" can be resolved. */
export function unlockState(
  step: StepFact,
  steps: StepFact[],
  f: LearnerFacts,
  unitTitle: (id: string) => string = (x) => x,
): Unlock {
  const r = ruleOf(step),
    done = completedUnits(f),
    credited =
      (f.creditedUnitIds ?? []).includes(step.unitId) && !f.completedUnitIds.includes(step.unitId);
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  const idx = ordered.findIndex((s) => s.id === step.id);
  const reasons: Reason[] = [];
  for (const u of r.prerequisiteUnitIds)
    reasons.push({
      code: "prerequisite",
      met: done.has(u),
      detail: `Complete ${unitTitle(u)} first`,
    });
  if (r.mode === "sequential" || r.requirePreviousComplete) {
    const prev = ordered.slice(0, idx).filter((s) => ruleOf(s).mandatory);
    for (const p of prev)
      reasons.push({
        code: r.mode === "sequential" ? "sequence" : "completion",
        met: done.has(p.unitId),
        detail: `Finish ${unitTitle(p.unitId)} before this step`,
      });
  }
  if (r.minScore != null) {
    const uid = r.scoreUnitId ?? ordered[idx - 1]?.unitId;
    const got = uid ? f.bestScoreByUnit[uid] : undefined;
    reasons.push({
      code: "score",
      met: got != null && got >= r.minScore,
      detail: `Score at least ${r.minScore}% in ${uid ? unitTitle(uid) : "the previous unit"}${got != null ? ` (you have ${Math.round(got)}%)` : ""}`,
    });
  }
  let releasesAt: Date | null = null;
  if (r.releaseAt) {
    releasesAt = r.releaseAt;
    reasons.push({
      code: "release",
      met: f.now >= r.releaseAt,
      detail: `Opens on ${r.releaseAt.toISOString().slice(0, 10)}`,
    });
  }
  if (r.releaseAfterStepId && r.releaseAfterDays != null) {
    const t = f.stepCompletedAt?.[r.releaseAfterStepId];
    const at = t ? new Date(t.getTime() + r.releaseAfterDays * 86_400_000) : null;
    if (at && (!releasesAt || at > releasesAt)) releasesAt = at;
    reasons.push({
      code: "release",
      met: !!at && f.now >= at,
      detail: t
        ? `Opens ${r.releaseAfterDays} day(s) after the earlier step (${at!.toISOString().slice(0, 10)})`
        : `Opens ${r.releaseAfterDays} day(s) after the earlier step is completed`,
    });
  }
  if (r.minAttendancePct != null)
    reasons.push({
      code: "attendance",
      met: (f.attendancePct ?? 0) >= r.minAttendancePct,
      detail: `Attendance of at least ${r.minAttendancePct}%`,
    });
  for (const c of r.competencyIds)
    reasons.push({
      code: "competency",
      met:
        (COMPETENCY_RANK[f.competencyLevels?.[c] ?? "not_yet"] ?? 0) >=
        (COMPETENCY_RANK[r.minCompetencyLevel] ?? 2),
      detail: `Reach "${r.minCompetencyLevel}" in competency ${c}`,
    });
  const completed = done.has(step.unitId),
    blockedBy = reasons.filter((x) => !x.met),
    unlocked = completed || !blockedBy.length;
  return {
    stepId: step.id,
    unitId: step.unitId,
    mandatory: r.mandatory,
    completed,
    credited,
    unlocked,
    status: completed ? "completed" : unlocked ? "available" : "locked",
    reasons,
    blockedBy,
    releasesAt:
      blockedBy.length && blockedBy.every((b) => b.code === "release") ? releasesAt : null,
  };
}
export function pathState(steps: StepFact[], f: LearnerFacts, unitTitle?: (id: string) => string) {
  const out = [...steps]
    .sort((a, b) => a.order - b.order)
    .map((s) => unlockState(s, steps, f, unitTitle));
  const mand = out.filter((s) => s.mandatory);
  const done = mand.filter((s) => s.completed).length;
  const optional = out.filter((s) => !s.mandatory);
  const next =
    out.find((s) => s.status === "available" && s.mandatory) ??
    out.find((s) => s.status === "available");
  return {
    steps: out,
    mandatoryTotal: mand.length,
    mandatoryDone: done,
    optionalTotal: optional.length,
    optionalDone: optional.filter((s) => s.completed).length,
    progressPct: mand.length ? Math.round((done / mand.length) * 100) : 0,
    complete: mand.length > 0 && done === mand.length,
    nextStepId: next?.stepId ?? null,
    lockedCount: out.filter((s) => s.status === "locked").length,
  };
}
export function ruleProblem(
  r: Partial<StepRule> & { mode?: string },
  stepUnitIds: string[] = [],
  selfUnitId?: string,
): string | null {
  if (r.mode && !["free", "sequential"].includes(r.mode)) return "Mode is free or sequential.";
  if (r.minScore != null && !(r.minScore >= 1 && r.minScore <= 100))
    return "Minimum score is 1 to 100.";
  if (r.minAttendancePct != null && !(r.minAttendancePct >= 1 && r.minAttendancePct <= 100))
    return "Minimum attendance is 1 to 100.";
  if (
    r.releaseAfterDays != null &&
    (!Number.isInteger(r.releaseAfterDays) || r.releaseAfterDays < 0 || r.releaseAfterDays > 365)
  )
    return "Release delay is 0 to 365 days.";
  if (r.releaseAfterDays != null && !r.releaseAfterStepId)
    return "Choose the step the delay counts from.";
  if (r.prerequisiteUnitIds?.includes(selfUnitId ?? "\u0000"))
    return "A step cannot require its own unit.";
  if (
    r.prerequisiteUnitIds &&
    stepUnitIds.length &&
    r.prerequisiteUnitIds.some((u) => !stepUnitIds.includes(u))
  )
    return "Prerequisites must be units on this path.";
  if (r.minCompetencyLevel && !(r.minCompetencyLevel in COMPETENCY_RANK))
    return `Competency levels: ${Object.keys(COMPETENCY_RANK).join(", ")}.`;
  return null;
}
/** A prerequisite chain that loops would lock every step in it forever. */
export function prerequisiteCycle(
  steps: { unitId: string; prerequisiteUnitIds: string[] }[],
): string[] | null {
  const g = new Map(steps.map((s) => [s.unitId, s.prerequisiteUnitIds]));
  const state = new Map<string, number>();
  let hit: string[] | null = null;
  const go = (u: string, path: string[]) => {
    if (hit) return;
    if (state.get(u) === 1) {
      hit = [...path.slice(path.indexOf(u)), u];
      return;
    }
    if (state.get(u) === 2) return;
    state.set(u, 1);
    for (const p of g.get(u) ?? []) go(p, [...path, u]);
    state.set(u, 2);
  };
  for (const u of g.keys()) go(u, []);
  return hit;
}

/* PATH010/011/023 */
export type PathMetaFact = {
  pathId: string;
  kind: string;
  triggerUnitId: string | null;
  belowPct: number | null;
  atOrAbovePct: number | null;
};
export const PATH_KINDS = ["standard", "remedial", "enrichment"] as const;
export function metaProblem(m: {
  kind: string;
  triggerUnitId?: string | null;
  belowPct?: number | null;
  atOrAbovePct?: number | null;
}): string | null {
  if (!(PATH_KINDS as readonly string[]).includes(m.kind))
    return `Kinds: ${PATH_KINDS.join(", ")}.`;
  if (m.kind === "remedial" && !(m.belowPct != null && m.belowPct > 0 && m.belowPct <= 100))
    return "A remedial path needs a score it triggers below (1 to 100).";
  if (
    m.kind === "enrichment" &&
    !(m.atOrAbovePct != null && m.atOrAbovePct >= 50 && m.atOrAbovePct <= 100)
  )
    return "An enrichment path needs a score it triggers at or above (50 to 100).";
  if (m.kind !== "standard" && !m.triggerUnitId)
    return "Choose the unit whose score triggers this path.";
  return null;
}
export function triggeredPaths(metas: PathMetaFact[], scoreByUnit: Record<string, number>) {
  return metas.flatMap((m) => {
    const s = m.triggerUnitId ? scoreByUnit[m.triggerUnitId] : undefined;
    if (s == null) return [];
    if (m.kind === "remedial" && m.belowPct != null && s < m.belowPct)
      return [
        {
          pathId: m.pathId,
          kind: "remedial",
          reason: `Scored ${Math.round(s)}% in the trigger unit, below ${m.belowPct}%`,
        },
      ];
    if (m.kind === "enrichment" && m.atOrAbovePct != null && s >= m.atOrAbovePct)
      return [
        {
          pathId: m.pathId,
          kind: "enrichment",
          reason: `Scored ${Math.round(s)}% in the trigger unit, at or above ${m.atOrAbovePct}%`,
        },
      ];
    return [];
  });
}
export type ReferralFact = {
  studentId: string;
  lowScoreStreak: number;
  daysSinceActivity: number | null;
  failedPrereqAttempts: number;
  attendancePct: number | null;
  lockedMandatory: number;
};
export function referralTriggers(f: ReferralFact) {
  const o: { trigger: string; supportKind: string; detail: string }[] = [];
  if (f.lowScoreStreak >= 2)
    o.push({
      trigger: "low_scores",
      supportKind: "tutoring",
      detail: `${f.lowScoreStreak} graded results in a row below the pass mark`,
    });
  if (f.daysSinceActivity != null && f.daysSinceActivity >= 14)
    o.push({
      trigger: "stalled",
      supportKind: "learning_support",
      detail: `No path activity for ${f.daysSinceActivity} days`,
    });
  if (f.failedPrereqAttempts >= 2)
    o.push({
      trigger: "prerequisite_failed",
      supportKind: "tutoring",
      detail: `Prerequisite unit failed ${f.failedPrereqAttempts} times`,
    });
  if (f.attendancePct != null && f.attendancePct < 60)
    o.push({
      trigger: "attendance",
      supportKind: "counselling",
      detail: `Attendance at ${Math.round(f.attendancePct)}%`,
    });
  return o;
}

/* PATH021 diagnostics */
export type DiagQuestion = {
  id: string;
  unitId: string;
  prompt: string;
  options: string[];
  answer: number;
};
export const diagnosticProblem = (qs: DiagQuestion[]) => {
  if (!qs.length || qs.length > 60) return "A diagnostic has 1 to 60 questions.";
  for (const q of qs) {
    if (q.options.length < 2 || q.options.length > 6)
      return `Question "${q.id}" needs 2 to 6 options.`;
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length)
      return `Question "${q.id}" has no valid correct option.`;
  }
  return null;
};
export function placement(
  qs: DiagQuestion[],
  answers: Record<string, number>,
  skipAtPct = 80,
  fastTrackAtPct = 50,
) {
  const byUnit = new Map<string, { right: number; n: number }>();
  for (const q of qs) {
    const u = byUnit.get(q.unitId) ?? { right: 0, n: 0 };
    u.n++;
    if (answers[q.id] === q.answer) u.right++;
    byUnit.set(q.unitId, u);
  }
  const units = [...byUnit].map(([unitId, v]) => ({
    unitId,
    pct: Math.round((v.right / v.n) * 100),
    n: v.n,
  }));
  const total = qs.length
    ? Math.round((qs.filter((q) => answers[q.id] === q.answer).length / qs.length) * 100)
    : 0;
  const skip = units.filter((u) => u.n >= 2 && u.pct >= skipAtPct).map((u) => u.unitId);
  const fast = units
    .filter((u) => u.pct >= fastTrackAtPct && u.pct < skipAtPct)
    .map((u) => u.unitId);
  return {
    scorePct: total,
    units,
    skippedUnitIds: skip,
    fastTrackUnitIds: fast,
    placement:
      total >= skipAtPct ? "advanced" : total >= fastTrackAtPct ? "intermediate" : "foundation",
  };
}

/* PATH012-014 */
export type UnitPerf = {
  unitId: string;
  title: string;
  avgPct: number;
  results: number;
  outcomes: { outcome: string; pct: number }[];
  lastActivityDays?: number | null;
};
export function revisionPlan(units: UnitPerf[], pass = 50, limit = 8) {
  const items = units.flatMap((u) => {
    const weak = u.outcomes.filter((o) => o.pct < pass + 10).sort((a, b) => a.pct - b.pct);
    if (!weak.length && u.avgPct >= pass + 10) return [];
    const gap = Math.max(0, pass + 10 - u.avgPct);
    const reason = weak.length
      ? `Your results on "${weak[0].outcome}" average ${Math.round(weak[0].pct)}%, below the ${pass + 10}% comfort line.`
      : `Your average in ${u.title} is ${Math.round(u.avgPct)}%, below the ${pass + 10}% comfort line.`;
    return [
      {
        unitId: u.unitId,
        title: u.title,
        outcome: weak[0]?.outcome ?? null,
        priority: Math.round(gap * 10 + ((u.lastActivityDays ?? 0) / 7) * 2) / 10,
        reason,
        weakOutcomes: weak.slice(0, 3).map((o) => o.outcome),
      },
    ];
  });
  return items
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit)
    .map((x, i) => ({ ...x, rank: i + 1 }));
}
export const DIFFICULTY = ["easy", "medium", "hard"] as const;
export function nextDifficulty(recentPct: number[], current: string) {
  const i = Math.max(0, (DIFFICULTY as readonly string[]).indexOf(current));
  const last = recentPct.slice(-3);
  if (last.length < 2)
    return {
      difficulty: DIFFICULTY[i],
      change: "hold",
      reason: "Not enough practice yet to adjust.",
    };
  const a = last.reduce((s, x) => s + x, 0) / last.length;
  if (a >= 85 && i < 2)
    return {
      difficulty: DIFFICULTY[i + 1],
      change: "up",
      reason: `Average ${Math.round(a)}% over your last ${last.length} practices: stepping up.`,
    };
  if (a < 50 && i > 0)
    return {
      difficulty: DIFFICULTY[i - 1],
      change: "down",
      reason: `Average ${Math.round(a)}% over your last ${last.length} practices: stepping back to build confidence.`,
    };
  return {
    difficulty: DIFFICULTY[i],
    change: "hold",
    reason: `Average ${Math.round(a)}%: staying at ${DIFFICULTY[i]}.`,
  };
}
export type ResourceFact = {
  ref: string;
  title: string;
  format: "video" | "reading" | "interactive" | "audio" | "practice";
  unitId: string;
};
export function alternativeResources(
  res: ResourceFact[],
  tried: { ref: string; format: string; scorePct: number }[],
  unitId: string,
  prefers?: string | null,
) {
  const struggled = new Set(tried.filter((t) => t.scorePct < 50).map((t) => t.format));
  const seen = new Set(tried.map((t) => t.ref));
  const pool = res.filter((r) => r.unitId === unitId && !seen.has(r.ref));
  return pool
    .map((r) => ({
      ...r,
      score: (struggled.has(r.format) ? -2 : 2) + (prefers && r.format === prefers ? 1 : 0),
      reason: struggled.has(r.format)
        ? `A ${r.format} resource did not work well last time, so this is ranked lower.`
        : `A different format (${r.format}) from the ${[...struggled].join("/") || "earlier"} material you struggled with.`,
    }))
    .sort((a, b) => b.score - a.score);
}

/* PATH018 revisions, PATH020 analytics, PATH022 RPL, PATH017 certificate, PATH025 export */
export type PathSnapshot = {
  title: string;
  description: string | null;
  isPublished: boolean;
  steps: {
    unitId: string;
    order: number;
    isOptional: boolean;
    rule?: Record<string, unknown> | null;
  }[];
};
export function diffPath(a: PathSnapshot, b: PathSnapshot) {
  const o: string[] = [];
  if (a.title !== b.title) o.push(`Title: "${a.title}" → "${b.title}"`);
  if ((a.description ?? "") !== (b.description ?? "")) o.push("Description changed");
  if (a.isPublished !== b.isPublished) o.push(b.isPublished ? "Published" : "Unpublished");
  const am = new Map(a.steps.map((s) => [s.unitId, s])),
    bm = new Map(b.steps.map((s) => [s.unitId, s]));
  for (const [u, s] of bm) {
    const p = am.get(u);
    if (!p) o.push(`Added step ${u}`);
    else {
      if (p.order !== s.order) o.push(`Moved step ${u} from ${p.order} to ${s.order}`);
      if (p.isOptional !== s.isOptional)
        o.push(`Step ${u} is now ${s.isOptional ? "optional" : "mandatory"}`);
      if (JSON.stringify(p.rule ?? null) !== JSON.stringify(s.rule ?? null))
        o.push(`Unlock rule changed on step ${u}`);
    }
  }
  for (const u of am.keys()) if (!bm.has(u)) o.push(`Removed step ${u}`);
  return o;
}
/** Learners already part-way through a path are not pushed back when a step is added in front of them. */
export function revisionImpact(
  learners: { studentId: string; completedUnitIds: string[] }[],
  before: PathSnapshot,
  after: PathSnapshot,
) {
  const added = after.steps
    .filter((s) => !before.steps.some((b) => b.unitId === s.unitId) && !s.isOptional)
    .map((s) => s.unitId);
  const removed = before.steps
    .filter((s) => !after.steps.some((b) => b.unitId === s.unitId))
    .map((s) => s.unitId);
  return {
    learnersWithNewMandatory: added.length
      ? learners.filter(
          (l) => l.completedUnitIds.length && added.some((a) => !l.completedUnitIds.includes(a)),
        ).length
      : 0,
    learnersWhoLoseProgress: removed.length
      ? learners.filter((l) => l.completedUnitIds.some((u) => removed.includes(u))).length
      : 0,
    addedMandatory: added,
    removed,
  };
}
export function revisionProblem(reason: string) {
  return reason.trim().length < 5 ? "Give a short reason for the change (5+ characters)." : null;
}
export function pathAnalytics(
  steps: StepFact[],
  learners: {
    studentId: string;
    completedUnitIds: string[];
    lastActiveAt: Date | null;
    startedAt: Date | null;
    finishedAt: Date | null;
  }[],
  now: Date,
) {
  const ord = [...steps].sort((a, b) => a.order - b.order);
  const n = learners.length;
  const per = ord.map((s, i) => {
    const done = learners.filter((l) => l.completedUnitIds.includes(s.unitId)).length;
    const prev = i
      ? learners.filter((l) => l.completedUnitIds.includes(ord[i - 1].unitId)).length
      : n;
    return {
      stepId: s.id,
      unitId: s.unitId,
      order: s.order,
      mandatory: !s.isOptional,
      completed: done,
      completionPct: n ? Math.round((done / n) * 1000) / 10 : 0,
      dropOffFromPrevious: Math.max(0, prev - done),
    };
  });
  const fin = learners.filter((l) => l.finishedAt && l.startedAt);
  const stalled = learners.filter(
    (l) =>
      !l.finishedAt &&
      l.lastActiveAt &&
      (now.getTime() - l.lastActiveAt.getTime()) / 86_400_000 >= 14,
  ).length;
  const worst = [...per]
    .filter((p) => p.mandatory)
    .sort((a, b) => b.dropOffFromPrevious - a.dropOffFromPrevious)[0];
  return {
    learners: n,
    finished: learners.filter((l) => l.finishedAt).length,
    completionPct: n
      ? Math.round((learners.filter((l) => l.finishedAt).length / n) * 1000) / 10
      : 0,
    avgDaysToFinish: fin.length
      ? Math.round(
          (fin.reduce((s, l) => s + (l.finishedAt!.getTime() - l.startedAt!.getTime()), 0) /
            fin.length /
            86_400_000) *
            10,
        ) / 10
      : null,
    stalled,
    biggestDropOff:
      worst && worst.dropOffFromPrevious
        ? { stepId: worst.stepId, unitId: worst.unitId, lost: worst.dropOffFromPrevious }
        : null,
    steps: per,
  };
}
export function applyRpl(steps: StepFact[], credited: string[]) {
  const c = new Set(credited);
  return {
    creditedSteps: steps.filter((s) => c.has(s.unitId)).map((s) => s.id),
    remainingMandatory: steps.filter((s) => !s.isOptional && !c.has(s.unitId)).length,
    notOnPath: credited.filter((u) => !steps.some((s) => s.unitId === u)),
  };
}
export function certificateEligibility(p: {
  complete: boolean;
  mandatoryDone: number;
  mandatoryTotal: number;
  certificateOnCompletion: boolean;
  alreadyIssued: boolean;
}) {
  if (p.alreadyIssued) return { eligible: false, reason: "A certificate has already been issued." };
  if (!p.certificateOnCompletion)
    return { eligible: false, reason: "This path does not award a certificate." };
  if (!p.complete)
    return {
      eligible: false,
      reason: `${p.mandatoryTotal - p.mandatoryDone} mandatory step(s) still to finish.`,
    };
  return { eligible: true, reason: "All mandatory steps are complete." };
}
export const certCode = (pathId: string, studentId: string, n: number) =>
  `PC-${pathId.slice(-4).toUpperCase()}${studentId.slice(-4).toUpperCase()}-${n.toString(36).toUpperCase().padStart(4, "0")}`;
export const goalProblem = (
  g: { title: string; targetDate?: Date | null; targetUnitIds?: string[] },
  now: Date,
) => {
  if (g.title.trim().length < 3) return "Give your goal a short title.";
  if (g.targetDate && g.targetDate <= now) return "Pick a target date in the future.";
  if ((g.targetUnitIds?.length ?? 0) > 30) return "At most 30 units per goal.";
  return null;
};
export function goalProgress(
  g: { targetUnitIds: string[]; targetDate: Date | null },
  completed: string[],
  now: Date,
) {
  const done = g.targetUnitIds.filter((u) => completed.includes(u)).length;
  const total = g.targetUnitIds.length;
  const left = g.targetDate
    ? Math.ceil((g.targetDate.getTime() - now.getTime()) / 86_400_000)
    : null;
  return {
    done,
    total,
    pct: total ? Math.round((done / total) * 100) : 0,
    daysLeft: left,
    onTrack: left == null || total === 0 ? null : (total - done) / Math.max(1, left) <= 0.2,
    pacePerWeek: left && left > 0 ? Math.round(((total - done) / (left / 7)) * 10) / 10 : null,
  };
}
export const ACCESS_OPTION_KEYS = [
  "extraTimeMultiplier",
  "textOnly",
  "captionsRequired",
  "alternativeFormat",
  "largePrint",
  "noTimedSteps",
  "audioDescriptions",
] as const;
export function accessOptionsProblem(o: Record<string, unknown>) {
  for (const k of Object.keys(o))
    if (!(ACCESS_OPTION_KEYS as readonly string[]).includes(k))
      return `Unknown option "${k}". Options: ${ACCESS_OPTION_KEYS.join(", ")}.`;
  if (
    o.extraTimeMultiplier != null &&
    !(
      typeof o.extraTimeMultiplier === "number" &&
      o.extraTimeMultiplier >= 1 &&
      o.extraTimeMultiplier <= 3
    )
  )
    return "Extra time multiplier is 1 to 3.";
  for (const k of [
    "textOnly",
    "captionsRequired",
    "largePrint",
    "noTimedSteps",
    "audioDescriptions",
  ])
    if (o[k] != null && typeof o[k] !== "boolean") return `"${k}" is true or false.`;
  return null;
}
export function effectiveAccess(
  path: Record<string, unknown>,
  profile: { captions?: boolean; fontSize?: string; simplifiedUI?: boolean },
  accommodationExtraPct = 0,
) {
  const m = Math.max(
    typeof path.extraTimeMultiplier === "number" ? path.extraTimeMultiplier : 1,
    1 + accommodationExtraPct / 100,
  );
  return {
    extraTimeMultiplier: Math.round(m * 100) / 100,
    textOnly: !!path.textOnly || !!profile.simplifiedUI,
    captionsRequired: !!path.captionsRequired || !!profile.captions,
    largePrint: !!path.largePrint || ["large", "xlarge"].includes(profile.fontSize ?? ""),
    noTimedSteps: !!path.noTimedSteps,
    audioDescriptions: !!path.audioDescriptions,
    alternativeFormat: (path.alternativeFormat as string | undefined) ?? null,
  };
}
