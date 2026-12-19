// A28 RPT001/RPT011/RPT012/RPT023/GRD030/QA016/ANA007/ANA043 — pure builders for institution reports.
// Aggregates only: no student names or free text. Small groups are held back (MIN_GROUP_SIZE).
import { MIN_GROUP_SIZE } from "./anonymity-rules.js";

export const A28_ENTITIES = [
  "resource-usage",
  "moderation",
  "curriculum-coverage",
  "outcome-attainment",
  "student-learning",
  "learning-effectiveness",
] as const;
export type A28Entity = (typeof A28_ENTITIES)[number];

const STAFF = ["PRINCIPAL", "REGISTRAR", "QA_OFFICER", "SUPER_ADMIN"];
export const A28_ENTITY_ROLES: Record<A28Entity, string[]> = {
  "resource-usage": STAFF,
  moderation: ["PRINCIPAL", "EXAMINATION_OFFICER", "QA_OFFICER", "SUPER_ADMIN"],
  "curriculum-coverage": [...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
  "outcome-attainment": [...STAFF, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"],
  "student-learning": STAFF,
  "learning-effectiveness": STAFF,
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : 0);

// RPT012 ------------------------------------------------------------------
export type ResourceUsageIn = {
  course: string;
  resource: string;
  kind: "Lesson" | "Material";
  uses: number;
  users: Set<string>;
};
export function resourceUsageRows(items: ResourceUsageIn[]) {
  return items
    .map((i) => ({
      Course: i.course,
      Resource: i.resource,
      Kind: i.kind,
      "Views / downloads": i.uses,
      "Distinct users": i.users.size,
    }))
    .sort((a, b) => b["Views / downloads"] - a["Views / downloads"]);
}
/** Groups raw view/download events into per-resource usage. */
export function groupUsage(
  events: { resourceId: string; userId: string }[],
  names: Map<string, { course: string; resource: string }>,
  kind: "Lesson" | "Material",
): ResourceUsageIn[] {
  const by = new Map<string, ResourceUsageIn>();
  for (const e of events) {
    const n = names.get(e.resourceId) ?? { course: "Unknown course", resource: e.resourceId };
    const cur = by.get(e.resourceId) ?? {
      course: n.course,
      resource: n.resource,
      kind,
      uses: 0,
      users: new Set<string>(),
    };
    cur.uses += 1;
    cur.users.add(e.userId);
    by.set(e.resourceId, cur);
  }
  return [...by.values()];
}

// RPT023 ------------------------------------------------------------------
export type ModerationIn = {
  title: string;
  course: string;
  totalMarks: number;
  submissions: number;
  marks: { submissionId: string; markerNumber: number; score: number }[];
  amendments: { status: string }[];
  externalOutcome: string | null;
  resultsApproved: boolean;
  published: boolean;
};
export function moderationRows(items: ModerationIn[]) {
  return items.map((a) => {
    const by = new Map<string, Map<number, number>>();
    for (const m of a.marks)
      by.set(m.submissionId, (by.get(m.submissionId) ?? new Map()).set(m.markerNumber, m.score));
    const pairs = [...by.values()]
      .filter((m) => m.has(1) && m.has(2))
      .map((m) => Math.abs((m.get(1) as number) - (m.get(2) as number)));
    const threshold = a.totalMarks * 0.15;
    return {
      Assessment: a.title,
      Course: a.course,
      Submissions: a.submissions,
      "Double-marked": pairs.length,
      "Divergent (>15% of total)": pairs.filter((d) => d > threshold).length,
      "Avg mark gap": pairs.length
        ? round1(pairs.reduce((x, y) => x + y, 0) / pairs.length)
        : "No double marking",
      "Amendments pending": a.amendments.filter((x) => x.status === "pending").length,
      "Amendments approved": a.amendments.filter((x) => x.status === "approved").length,
      "External moderation": a.externalOutcome ?? "Not reviewed",
      "Results approved": a.resultsApproved ? "Yes" : "No",
      Published: a.published ? "Yes" : "No",
    };
  });
}

// RPT011 + QA016 (coverage half) -------------------------------------------
export type CoverageUnitIn = {
  code: string;
  title: string;
  outcomes: string[];
  lessons: { outcomesCovered: string[]; isPublished: boolean }[];
};
export function coverageRows(units: CoverageUnitIn[]) {
  return units
    .map((u) => {
      const live = u.lessons.filter((l) => l.isPublished);
      const covered = new Set(
        live.flatMap((l) => l.outcomesCovered.map((o) => o.trim().toLowerCase())),
      );
      const hit = u.outcomes.filter((o) => covered.has(o.trim().toLowerCase()));
      const missing = u.outcomes.filter((o) => !covered.has(o.trim().toLowerCase()));
      return {
        Unit: `${u.code} ${u.title}`,
        "Published lessons": live.length,
        "Learning outcomes": u.outcomes.length,
        "Outcomes covered by a lesson": hit.length,
        "Coverage %": u.outcomes.length
          ? pct(hit.length, u.outcomes.length)
          : "No outcomes recorded",
        "Not yet covered": missing.length
          ? missing.slice(0, 5).join("; ") +
            (missing.length > 5 ? ` (+${missing.length - 5} more)` : "")
          : "None",
      };
    })
    .sort(
      (a, b) =>
        (typeof a["Coverage %"] === "number" ? a["Coverage %"] : 101) -
        (typeof b["Coverage %"] === "number" ? b["Coverage %"] : 101),
    );
}

// GRD030 / QA016 / ANA007 ---------------------------------------------------
export type AttainIn = {
  unit: string;
  outcome: string;
  level: string;
  studentId: string;
  fraction: number;
};
export function attainmentRows(items: AttainIn[], attainedAt = 0.5, min = MIN_GROUP_SIZE) {
  const by = new Map<string, AttainIn[]>();
  for (const i of items)
    by.set(`${i.unit}|${i.outcome}`, [...(by.get(`${i.unit}|${i.outcome}`) ?? []), i]);
  const rows = [...by.values()].map((g) => {
    const perStudent = new Map<string, number[]>();
    for (const x of g)
      perStudent.set(x.studentId, [...(perStudent.get(x.studentId) ?? []), x.fraction]);
    const means = [...perStudent.values()].map((v) => v.reduce((a, b) => a + b, 0) / v.length);
    return {
      Unit: g[0].unit,
      Outcome: g[0].outcome,
      Level: g[0].level,
      Students: means.length,
      "Average attainment %": pct(
        means.reduce((a, b) => a + b, 0),
        means.length,
      ),
      [`Attained (>= ${attainedAt * 100}%) %`]: pct(
        means.filter((m) => m >= attainedAt).length,
        means.length,
      ),
    };
  });
  const shown = rows.filter((r) => r.Students >= min);
  const held = rows.length - shown.length;
  return held
    ? [
        ...shown,
        {
          Unit: `${held} outcome group(s) held back: fewer than ${min} students`,
          Outcome: "",
          Level: "",
          Students: 0,
          "Average attainment %": 0,
          [`Attained (>= ${attainedAt * 100}%) %`]: 0,
        },
      ]
    : shown;
}

// RPT001 ---------------------------------------------------------------------
export type StudentLearningIn = {
  course: string;
  enrolled: number;
  activeViewers: number;
  lessonsTotal: number;
  completions: number;
  avgScorePct: number | null;
};
export function studentLearningRows(items: StudentLearningIn[], min = MIN_GROUP_SIZE) {
  const shown = items.filter((i) => i.enrolled >= min);
  const held = items.length - shown.length;
  const rows = shown.map((i) => ({
    Course: i.course,
    Enrolled: i.enrolled,
    "Students who opened a lesson": i.activeViewers,
    "Engagement %": pct(i.activeViewers, i.enrolled),
    "Average lesson completion %":
      i.lessonsTotal && i.enrolled ? pct(i.completions, i.lessonsTotal * i.enrolled) : 0,
    "Average graded score %": i.avgScorePct ?? "No graded work",
  }));
  return held
    ? [
        ...rows,
        {
          Course: `${held} course(s) held back: fewer than ${min} enrolled`,
          Enrolled: 0,
          "Students who opened a lesson": 0,
          "Engagement %": 0,
          "Average lesson completion %": 0,
          "Average graded score %": "",
        },
      ]
    : rows;
}

// ANA043 ---------------------------------------------------------------------
export type EffectIn = { programme: string; studentId: string; scorePct: number; passMark: number };
export function effectivenessRows(items: EffectIn[], min = MIN_GROUP_SIZE) {
  const by = new Map<string, EffectIn[]>();
  for (const i of items) by.set(i.programme, [...(by.get(i.programme) ?? []), i]);
  const rows = [...by.values()].map((g) => ({
    Programme: g[0].programme,
    Students: new Set(g.map((x) => x.studentId)).size,
    "Graded results": g.length,
    "Average score %": round1(g.reduce((a, b) => a + b.scorePct, 0) / g.length),
    "Pass rate %": pct(g.filter((x) => x.scorePct >= x.passMark).length, g.length),
  }));
  const shown = rows.filter((r) => r.Students >= min);
  const held = rows.length - shown.length;
  return held
    ? [
        ...shown,
        {
          Programme: `${held} programme(s) held back: fewer than ${min} students`,
          Students: 0,
          "Graded results": 0,
          "Average score %": 0,
          "Pass rate %": 0,
        },
      ]
    : shown;
}
