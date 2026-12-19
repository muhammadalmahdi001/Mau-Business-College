// A27 RPT017/RPT018/RPT024/RPT025 — pure builders and role gates for institution-level reports. Aggregates only: no names, no free text.
import { MIN_GROUP_SIZE } from "./anonymity-rules.js";
import { A28_ENTITIES, A28_ENTITY_ROLES } from "./institution-report-rules-a28.js"; // A28

export const NEW_INSTITUTION_ENTITIES = [
  "ai-usage",
  "platform-usage",
  "integrity",
  "course-evaluations",
  ...A28_ENTITIES,
] as const;
export type NewInstitutionEntity = (typeof NEW_INSTITUTION_ENTITIES)[number];

const ENTITY_ROLES: Record<NewInstitutionEntity, string[]> = {
  "ai-usage": ["PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"],
  "platform-usage": ["PRINCIPAL", "REGISTRAR", "QA_OFFICER", "SUPER_ADMIN"],
  integrity: ["PRINCIPAL", "REGISTRAR", "QA_OFFICER", "SUPER_ADMIN"],
  "course-evaluations": ["PRINCIPAL", "REGISTRAR", "QA_OFFICER", "SUPER_ADMIN"],
  ...A28_ENTITY_ROLES,
};
/** Old entities keep the shared REPORT_ROLES gate (caller passes `fallbackAllowed`). */
export const entityRoleProblem = (
  entity: string,
  role: string,
  fallbackAllowed: boolean,
): string | null => {
  const list = ENTITY_ROLES[entity as NewInstitutionEntity];
  if (!list) return fallbackAllowed ? null : "You cannot run this report.";
  return list.includes(role) ? null : "Your role cannot run this report.";
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export type AiLogIn = {
  feature: string;
  success: boolean;
  blockedBySafety: boolean;
  errorReason: string | null;
  latencyMs: number;
  promptChars: number;
  responseChars: number;
};
export function aiUsageRows(logs: AiLogIn[]) {
  const by = new Map<string, AiLogIn[]>();
  for (const l of logs) by.set(l.feature, [...(by.get(l.feature) ?? []), l]);
  return [...by.entries()]
    .map(([feature, rows]) => ({
      Feature: feature,
      Requests: rows.length,
      Succeeded: rows.filter((r) => r.success).length,
      "Blocked by safety": rows.filter((r) => r.blockedBySafety).length,
      "Served by fallback provider": rows.filter(
        (r) => r.success && (r.errorReason ?? "").startsWith("fallback:"),
      ).length,
      "Failed (outage/quota/config)": rows.filter((r) => !r.success && !r.blockedBySafety).length,
      "Avg latency ms": Math.round(rows.reduce((a, r) => a + r.latencyMs, 0) / rows.length),
      "Prompt chars": rows.reduce((a, r) => a + r.promptChars, 0),
      "Response chars": rows.reduce((a, r) => a + r.responseChars, 0),
      Cost: "Usage only: cost needs the provider's pricing",
    }))
    .sort((a, b) => b.Requests - a.Requests);
}

export type CaseIn = {
  status: string;
  raisedBy: string;
  assignedToId: string | null;
  createdAt: Date;
  decidedAt: Date | null;
};
export function integrityRows(cases: CaseIn[]) {
  const statuses = ["under_review", "upheld", "dismissed", "appealed"];
  const decided = cases.filter((c) => c.decidedAt);
  const avgDays = decided.length
    ? round1(
        decided.reduce(
          (a, c) => a + (c.decidedAt!.getTime() - c.createdAt.getTime()) / 86_400_000,
          0,
        ) / decided.length,
      )
    : null;
  return [
    ...statuses.map((s) => ({
      Measure: `Cases ${s.replace("_", " ")}`,
      Value: cases.filter((c) => c.status === s).length,
    })),
    {
      Measure: "Cases not yet assigned (open)",
      Value: cases.filter((c) => !c.assignedToId && c.status === "under_review").length,
    },
    ...["TRAINER", "EXAMINER", "AI_FLAG"].map((r) => ({
      Measure: `Raised by ${r.replace("_", " ").toLowerCase()}`,
      Value: cases.filter((c) => c.raisedBy === r).length,
    })),
    { Measure: "Average days to a decision", Value: avgDays ?? "No decided cases yet" },
  ];
}

export type FeedbackIn = { courseId: string; courseTitle: string; type: string; rating: number };
export function evaluationRows(fb: FeedbackIn[], min = MIN_GROUP_SIZE) {
  const by = new Map<string, FeedbackIn[]>();
  for (const f of fb)
    by.set(`${f.courseId}|${f.type}`, [...(by.get(`${f.courseId}|${f.type}`) ?? []), f]);
  const rows = [...by.values()].map((r) => ({
    Course: r[0].courseTitle,
    Type: r[0].type,
    Responses: r.length,
    "Average rating (1-5)": round1(r.reduce((a, x) => a + x.rating, 0) / r.length),
  }));
  const shown = rows.filter((r) => r.Responses >= min);
  const held = rows.length - shown.length;
  return held
    ? [
        ...shown,
        {
          Course: `${held} course/type group(s) held back: fewer than ${min} responses`,
          Type: "",
          Responses: 0,
          "Average rating (1-5)": 0,
        },
      ]
    : shown;
}

export type UsageIn = {
  courseId: string;
  courseTitle: string;
  views: { userId: string }[];
  downloads: number;
};
export const platformUsageRows = (courses: UsageIn[]) =>
  courses
    .map((c) => ({
      Course: c.courseTitle,
      "Lesson views": c.views.length,
      "Distinct viewers": new Set(c.views.map((v) => v.userId)).size,
      "Material downloads": c.downloads,
    }))
    .sort((a, b) => b["Lesson views"] - a["Lesson views"]);
