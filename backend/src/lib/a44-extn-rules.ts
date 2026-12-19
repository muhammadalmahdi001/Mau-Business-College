// A44 EXTN — pure rules for the extension platform and configurable items: manifests, permissions, compatibility, security review, lifecycle, activity types, report definitions, templates, grading scales, policies, metadata fields, notification templates and locales.
import { createHash } from "node:crypto";
import { compareVersions } from "./a43-mob-rules.js";

export const PLATFORM_VERSION = "1.44.0";
export const HOOKS: Record<string, { needs: string }> = {
  "lesson.view": { needs: "read:courses" },
  "lesson.complete": { needs: "read:courses" },
  "course.publish": { needs: "read:courses" },
  "assessment.submit": { needs: "read:grades" },
  "grade.release": { needs: "write:grades" },
  "notification.send": { needs: "send:notifications" },
  "report.render": { needs: "read:reports" },
  "user.login": { needs: "read:learners" },
  "enrolment.create": { needs: "read:learners" },
  "dashboard.widget": { needs: "read:courses" },
  "content.render": { needs: "write:content" },
  "forum.post": { needs: "read:courses" },
};
export const PERMISSIONS = [
  "read:courses",
  "read:learners",
  "read:grades",
  "write:grades",
  "read:reports",
  "write:content",
  "send:notifications",
  "call:external",
  "manage:users",
] as const;
export const DANGEROUS = ["write:grades", "manage:users", "call:external", "read:learners"];

/* ---------- EXTN001 manifest ---------- */
export type ConfigField = {
  type: "string" | "number" | "boolean" | "choice";
  label: string;
  required?: boolean;
  default?: unknown;
  secret?: boolean;
  min?: number;
  max?: number;
  options?: string[];
};
export type Manifest = {
  key: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  hooks: string[];
  permissions: string[];
  config?: Record<string, ConfigField>;
  requires?: { platform?: string; extensions?: string[] };
  network?: string[];
  entry?: string;
};
export function manifestProblems(m: Partial<Manifest>): string[] {
  const p: string[] = [];
  if (!m.key || !/^[a-z][a-z0-9-]{2,40}$/.test(m.key))
    p.push(
      "key must be 3 to 41 characters: lower-case letters, digits and dashes, starting with a letter.",
    );
  if (!m.name || m.name.trim().length < 3 || m.name.length > 80)
    p.push("name must be 3 to 80 characters.");
  if (!m.version || !/^\d+\.\d+\.\d+$/.test(m.version)) p.push("version must look like 1.0.0.");
  const hooks = m.hooks ?? [];
  if (!hooks.length) p.push("declare at least one hook.");
  for (const h of hooks) if (!HOOKS[h]) p.push(`unknown hook "${h}".`);
  const perms = m.permissions ?? [];
  for (const x of perms)
    if (!(PERMISSIONS as readonly string[]).includes(x)) p.push(`unknown permission "${x}".`);
  for (const h of hooks) {
    const need = HOOKS[h]?.needs;
    if (need && !perms.includes(need)) p.push(`hook ${h} needs the ${need} permission.`);
  }
  if (perms.includes("call:external") && !(m.network ?? []).length)
    p.push("call:external needs a network allow list.");
  for (const n of m.network ?? [])
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(n))
      p.push(`network entry "${n}" must be an https origin without a path or wildcard.`);
  if (m.requires?.platform && !rangeValid(m.requires.platform))
    p.push("requires.platform is not a valid range.");
  for (const [k, f] of Object.entries(m.config ?? {})) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k)) p.push(`config key "${k}" is not valid.`);
    if (!["string", "number", "boolean", "choice"].includes(f.type))
      p.push(`config "${k}" has an unknown type.`);
    if (f.type === "choice" && !(f.options ?? []).length) p.push(`config "${k}" needs options.`);
  }
  return p;
}
export const manifestHash = (m: Manifest) =>
  createHash("sha256")
    .update(JSON.stringify(m, Object.keys(m).sort()))
    .digest("hex")
    .slice(0, 16);

/* ---------- EXTN002 permissions ---------- */
export const permissionRisk = (perms: string[]) => {
  const d = perms.filter((p) => DANGEROUS.includes(p));
  return {
    dangerous: d,
    score: Math.min(100, d.length * 25 + perms.length * 3),
    level: d.length >= 3 ? "high" : d.length ? "medium" : "low",
  };
};
export function permissionGrant(requested: string[], granted: string[]) {
  return {
    missing: requested.filter((r) => !granted.includes(r)),
    extra: granted.filter((g) => !requested.includes(g)),
    ok: requested.every((r) => granted.includes(r)),
  };
}
export const mayUseHook = (hook: string, granted: string[]) => {
  const n = HOOKS[hook]?.needs;
  return !!n && granted.includes(n);
};

/* ---------- EXTN004 compatibility ---------- */
export function rangeValid(r: string) {
  return r
    .trim()
    .split(/\s+/)
    .every((t) => /^(>=|<=|>|<|=|\^|~)?\d+\.\d+\.\d+$/.test(t));
}
export function satisfies(range: string, version: string): boolean {
  return range
    .trim()
    .split(/\s+/)
    .every((t) => {
      const m = t.match(/^(>=|<=|>|<|=|\^|~)?(\d+\.\d+\.\d+)$/);
      if (!m) return false;
      const op = m[1] ?? "=";
      const v = m[2];
      const c = compareVersions(version, v);
      if (op === ">=") return c >= 0;
      if (op === "<=") return c <= 0;
      if (op === ">") return c > 0;
      if (op === "<") return c < 0;
      if (op === "=") return c === 0;
      const [maj, min] = v.split(".").map(Number);
      const [vm, vn] = version.split(".").map(Number);
      if (c < 0) return false;
      return op === "^" ? vm === maj : vm === maj && vn === min;
    });
}
export const compatibility = (m: Manifest, platform = PLATFORM_VERSION) => {
  const r = m.requires?.platform;
  if (!r) return { compatible: true, reason: "No platform requirement declared.", range: null };
  const ok = satisfies(r, platform);
  return {
    compatible: ok,
    reason: ok ? `Works with platform ${platform}.` : `Needs platform ${r}, this is ${platform}.`,
    range: r,
  };
};
export function upgradeKind(
  from: string,
  to: string,
): "major" | "minor" | "patch" | "none" | "downgrade" {
  const c = compareVersions(to, from);
  if (c === 0) return "none";
  if (c < 0) return "downgrade";
  const [a, b] = from.split(".").map(Number),
    [x, y] = to.split(".").map(Number);
  return x > a ? "major" : y > b ? "minor" : "patch";
}

/* ---------- EXTN005 security review ---------- */
export function securityReview(m: Manifest): {
  score: number;
  verdict: "approve" | "review" | "reject";
  notes: string[];
} {
  const notes: string[] = [];
  let score = 100;
  const risk = permissionRisk(m.permissions);
  score -= risk.score * 0.6;
  for (const d of risk.dangerous) notes.push(`Requests ${d}.`);
  if (m.permissions.includes("call:external")) {
    score -= 10;
    notes.push(`Sends data to ${(m.network ?? []).length} external origin(s).`);
  }
  if ((m.network ?? []).length > 5) {
    score -= 10;
    notes.push("Talks to more than 5 external origins.");
  }
  if (m.hooks.length > 6) {
    score -= 5;
    notes.push("Hooks into more than 6 events.");
  }
  const secrets = Object.values(m.config ?? {}).filter((f) => f.secret).length;
  if (secrets)
    notes.push(
      `Stores ${secrets} secret setting(s); they will be encrypted at rest and masked in screens.`,
    );
  if (!m.author) {
    score -= 10;
    notes.push("No author given.");
  }
  if (!m.description || m.description.length < 20) {
    score -= 5;
    notes.push("Description is missing or too short.");
  }
  if (m.permissions.includes("manage:users") && m.permissions.includes("call:external")) {
    score -= 30;
    notes.push("Can manage users and call out: this combination is blocked.");
  }
  score = Math.max(0, Math.round(score));
  const blocked = m.permissions.includes("manage:users") && m.permissions.includes("call:external");
  return {
    score,
    verdict:
      blocked || score < 40 ? "reject" : score < 75 || risk.dangerous.length ? "review" : "approve",
    notes,
  };
}

/* ---------- EXTN006/007/020 lifecycle ---------- */
export const STATES = [
  "registered",
  "reviewed",
  "approved",
  "installed",
  "disabled",
  "removed",
] as const;
const FLOW: Record<string, string[]> = {
  registered: ["reviewed", "removed"],
  reviewed: ["approved", "registered", "removed"],
  approved: ["installed", "removed"],
  installed: ["disabled", "removed"],
  disabled: ["installed", "removed"],
  removed: [],
};
export const mayMove = (from: string, to: string) => !!FLOW[from]?.includes(to);
export function approvalDecision(
  e: { status: string; reviewVerdict: string | null; createdById: string },
  approverId: string,
  role: string,
): { ok: boolean; reason?: string } {
  if (e.status !== "reviewed") return { ok: false, reason: "Run the security review first." };
  if (e.reviewVerdict === "reject")
    return { ok: false, reason: "The review rejected this extension." };
  if (e.createdById === approverId && role !== "SUPER_ADMIN")
    return { ok: false, reason: "Someone other than the submitter must approve." };
  return { ok: true };
}
export function removalPlan(key: string, dependents: string[], dataKeys: number) {
  const steps = [`Disable hooks for ${key}.`, "Revoke its permissions and secret settings."];
  if (dataKeys) steps.push(`Delete ${dataKeys} configuration value(s).`);
  steps.push("Keep the audit trail.");
  return {
    blocked: dependents.length > 0,
    blockers: dependents.map((d) => `${d} depends on ${key}.`),
    steps,
  };
}

/* ---------- EXTN003 config ---------- */
export function configCheck(schema: Record<string, ConfigField>, values: Record<string, unknown>) {
  const problems: string[] = [];
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(schema)) {
    let v = values[k];
    if (v === undefined || v === "") v = f.default;
    if (v === undefined) {
      if (f.required) problems.push(`${f.label} is required.`);
      continue;
    }
    if (f.type === "number") {
      const n = Number(v);
      if (!Number.isFinite(n)) {
        problems.push(`${f.label} must be a number.`);
        continue;
      }
      if (f.min != null && n < f.min) problems.push(`${f.label} must be at least ${f.min}.`);
      if (f.max != null && n > f.max) problems.push(`${f.label} must be at most ${f.max}.`);
      out[k] = n;
    } else if (f.type === "boolean") out[k] = v === true || v === "true";
    else if (f.type === "choice") {
      if (!(f.options ?? []).includes(String(v)))
        problems.push(`${f.label} must be one of ${(f.options ?? []).join(", ")}.`);
      out[k] = String(v);
    } else {
      const s = String(v);
      if (s.length > 2000) problems.push(`${f.label} is too long.`);
      out[k] = s;
    }
  }
  for (const k of Object.keys(values)) if (!(k in schema)) problems.push(`Unknown setting "${k}".`);
  return { problems, values: out };
}
export const maskConfig = (schema: Record<string, ConfigField>, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, schema[k]?.secret && v ? "••••••" : v]),
  );

/* ---------- EXTN008 integrations ---------- */
export const INTEGRATION_KINDS = [
  "sis",
  "payment",
  "video",
  "identity",
  "email",
  "sms",
  "storage",
  "analytics",
  "other",
] as const;
export const AUTH_MODES = ["none", "api_key", "oauth2", "basic", "hmac"] as const;
export function integrationProblems(i: {
  key: string;
  kind: string;
  name: string;
  endpoint?: string | null;
  authMode: string;
  scopes?: string[];
}): string[] {
  const p: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(i.key))
    p.push("key must be 3 to 41 lower-case letters, digits or dashes.");
  if (!(INTEGRATION_KINDS as readonly string[]).includes(i.kind))
    p.push("Unknown integration type.");
  if (i.name.trim().length < 3) p.push("Give the integration a name.");
  if (!(AUTH_MODES as readonly string[]).includes(i.authMode))
    p.push("Unknown authentication mode.");
  if (i.endpoint) {
    try {
      const u = new URL(i.endpoint);
      if (u.protocol !== "https:") p.push("The endpoint must use https.");
      if (
        /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname)
      )
        p.push("The endpoint must not point at a private address.");
    } catch {
      p.push("The endpoint is not a valid address.");
    }
  }
  if (i.authMode !== "none" && !i.endpoint)
    p.push("An integration with authentication needs an endpoint.");
  return p;
}
export const integrationHealth = (
  i: { status: string; lastCheckAt: Date | null; lastCheckOk: boolean | null },
  now = new Date(),
) =>
  i.status !== "active"
    ? i.status
    : !i.lastCheckAt
      ? "never checked"
      : i.lastCheckOk === false
        ? "failing"
        : now.getTime() - i.lastCheckAt.getTime() > 7 * 86_400_000
          ? "stale check"
          : "healthy";

/* ---------- EXTN009 activity types ---------- */
export type ActField = {
  key: string;
  label: string;
  type: "text" | "number" | "choice" | "boolean" | "file";
  required?: boolean;
  options?: string[];
  max?: number;
};
export function activityTypeProblems(t: {
  key: string;
  label: string;
  fields: ActField[];
  scoring: string;
}): string[] {
  const p: string[] = [];
  if (!/^[a-z][a-z0-9_]{2,30}$/.test(t.key))
    p.push("key must be 3 to 31 characters: lower-case letters, digits, underscore.");
  if (t.label.trim().length < 3) p.push("Give the type a label.");
  if (!["none", "manual", "auto"].includes(t.scoring))
    p.push("Scoring must be none, manual or auto.");
  if (!t.fields.length) p.push("Add at least one field.");
  if (t.fields.length > 20) p.push("At most 20 fields.");
  const seen = new Set<string>();
  for (const f of t.fields) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(f.key)) p.push(`Field key "${f.key}" is not valid.`);
    if (seen.has(f.key)) p.push(`Field "${f.key}" is repeated.`);
    seen.add(f.key);
    if (!["text", "number", "choice", "boolean", "file"].includes(f.type))
      p.push(`Field "${f.key}" has an unknown type.`);
    if (f.type === "choice" && !(f.options ?? []).length) p.push(`Field "${f.key}" needs options.`);
  }
  if (t.scoring === "auto" && !t.fields.some((f) => f.type === "choice" || f.type === "number"))
    p.push("Automatic scoring needs a choice or number field.");
  return p;
}
export function validateActivityData(fields: ActField[], data: Record<string, unknown>): string[] {
  const p: string[] = [];
  for (const f of fields) {
    const v = data[f.key];
    if (v == null || v === "") {
      if (f.required) p.push(`${f.label} is required.`);
      continue;
    }
    if (f.type === "number" && !Number.isFinite(Number(v))) p.push(`${f.label} must be a number.`);
    if (f.type === "choice" && !(f.options ?? []).includes(String(v)))
      p.push(`${f.label} must be one of ${(f.options ?? []).join(", ")}.`);
    if (f.type === "text" && String(v).length > (f.max ?? 5000)) p.push(`${f.label} is too long.`);
    if (f.type === "boolean" && typeof v !== "boolean") p.push(`${f.label} must be yes or no.`);
  }
  for (const k of Object.keys(data))
    if (!fields.some((f) => f.key === k)) p.push(`Unknown field "${k}".`);
  return p;
}

/* ---------- EXTN010 report definitions ---------- */
export const REPORT_ENTITIES: Record<string, string[]> = {
  students: ["regNo", "fullName", "intake", "programmeId", "status"],
  courses: ["title", "code", "unitId", "createdAt"],
  enrolments: ["studentId", "unitId", "semester", "status", "finalGrade"],
  submissions: ["assignmentId", "studentUserId", "score", "isLate", "submittedAt"],
};
export type Filter = {
  field: string;
  op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "contains" | "in";
  value: unknown;
};
export function reportDefProblems(d: {
  name: string;
  entity: string;
  columns: string[];
  filters: Filter[];
  sortBy?: string | null;
}): string[] {
  const p: string[] = [];
  if (d.name.trim().length < 3) p.push("Name the report.");
  const cols = REPORT_ENTITIES[d.entity];
  if (!cols) return [...p, `Entity must be one of ${Object.keys(REPORT_ENTITIES).join(", ")}.`];
  if (!d.columns.length) p.push("Pick at least one column.");
  for (const c of d.columns)
    if (!cols.includes(c)) p.push(`"${c}" is not a column of ${d.entity}.`);
  for (const f of d.filters) {
    if (!cols.includes(f.field))
      p.push(`Filter field "${f.field}" is not a column of ${d.entity}.`);
    if (!["eq", "ne", "gt", "gte", "lt", "lte", "contains", "in"].includes(f.op))
      p.push(`Filter operator "${f.op}" is not allowed.`);
  }
  if (d.sortBy && !cols.includes(d.sortBy))
    p.push(`Sort column "${d.sortBy}" is not a column of ${d.entity}.`);
  if (d.filters.length > 8) p.push("At most 8 filters.");
  return p;
}
export function applyFilters<T extends Record<string, unknown>>(rows: T[], filters: Filter[]): T[] {
  return rows.filter((r) =>
    filters.every((f) => {
      const v = r[f.field] as any;
      const x = f.value as any;
      switch (f.op) {
        case "eq":
          return String(v) === String(x);
        case "ne":
          return String(v) !== String(x);
        case "gt":
          return v > x;
        case "gte":
          return v >= x;
        case "lt":
          return v < x;
        case "lte":
          return v <= x;
        case "contains":
          return String(v ?? "")
            .toLowerCase()
            .includes(String(x).toLowerCase());
        case "in":
          return Array.isArray(x) && x.map(String).includes(String(v));
      }
    }),
  );
}
export const project = <T extends Record<string, unknown>>(rows: T[], columns: string[]) =>
  rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null])));
export const sortRows = <T extends Record<string, unknown>>(
  rows: T[],
  by?: string | null,
  dir: "asc" | "desc" = "asc",
) =>
  by
    ? [...rows].sort((a, b) => {
        const x = a[by] as any,
          y = b[by] as any;
        const c = x == null ? -1 : y == null ? 1 : x < y ? -1 : x > y ? 1 : 0;
        return dir === "asc" ? c : -c;
      })
    : rows;

/* ---------- EXTN011/012 templates ---------- */
export type CourseTemplate = {
  modules: { title: string; lessons: { title: string; type?: string }[] }[];
  assessments?: { title: string; kind: string; weight: number }[];
};
export function courseTemplateProblems(t: CourseTemplate): string[] {
  const p: string[] = [];
  if (!t.modules?.length) p.push("A course template needs at least one module.");
  if ((t.modules ?? []).length > 40) p.push("At most 40 modules.");
  t.modules?.forEach((m, i) => {
    if (!m.title?.trim()) p.push(`Module ${i + 1} needs a title.`);
    if (!m.lessons?.length) p.push(`Module ${i + 1} needs at least one lesson.`);
    m.lessons?.forEach((l, j) => {
      if (!l.title?.trim()) p.push(`Module ${i + 1}, lesson ${j + 1} needs a title.`);
    });
  });
  const w = (t.assessments ?? []).reduce((s, a) => s + a.weight, 0);
  if ((t.assessments ?? []).length && Math.abs(w - 100) > 0.01)
    p.push(`Assessment weights must add up to 100 (now ${w}).`);
  return p;
}
export const courseTemplateStats = (t: CourseTemplate) => ({
  modules: t.modules.length,
  lessons: t.modules.reduce((s, m) => s + m.lessons.length, 0),
  assessments: (t.assessments ?? []).length,
});
export type AssessmentTemplate = {
  title: string;
  durationMins: number;
  passMark: number;
  sections: { title: string; questions: { type: string; marks: number }[] }[];
};
export function assessmentTemplateProblems(t: AssessmentTemplate): string[] {
  const p: string[] = [];
  if (!t.title?.trim()) p.push("Give the template a title.");
  if (!(t.durationMins >= 5 && t.durationMins <= 600)) p.push("Duration must be 5 to 600 minutes.");
  if (!(t.passMark >= 0 && t.passMark <= 100)) p.push("Pass mark is 0 to 100.");
  if (!t.sections?.length) p.push("Add at least one section.");
  t.sections?.forEach((s, i) => {
    if (!s.questions?.length) p.push(`Section ${i + 1} needs questions.`);
    s.questions?.forEach((q, j) => {
      if (!["mcq", "true_false", "short", "essay", "numeric"].includes(q.type))
        p.push(`Section ${i + 1}, question ${j + 1}: unknown type ${q.type}.`);
      if (!(q.marks > 0 && q.marks <= 100))
        p.push(`Section ${i + 1}, question ${j + 1}: marks must be 1 to 100.`);
    });
  });
  return p;
}
export const assessmentTemplateStats = (t: AssessmentTemplate) => {
  const qs = t.sections.flatMap((s) => s.questions);
  const total = qs.reduce((s, q) => s + q.marks, 0);
  return {
    questions: qs.length,
    totalMarks: total,
    passMarks: Math.ceil((total * t.passMark) / 100),
    minutesPerMark: total ? Math.round((t.durationMins / total) * 100) / 100 : 0,
  };
};

/* ---------- EXTN013 grading scales ---------- */
export type Band = { min: number; max: number; grade: string; points?: number; remark?: string };
export function scaleProblems(bands: Band[], passMark: number): string[] {
  const p: string[] = [];
  if (!bands.length) return ["Add at least one band."];
  const s = [...bands].sort((a, b) => a.min - b.min);
  if (s[0].min !== 0) p.push("The lowest band must start at 0.");
  if (s[s.length - 1].max !== 100) p.push("The highest band must end at 100.");
  for (let i = 0; i < s.length; i++) {
    if (s[i].min > s[i].max) p.push(`Band ${s[i].grade} has min above max.`);
    if (!s[i].grade.trim()) p.push("Every band needs a grade label.");
    if (i && s[i].min !== s[i - 1].max + 1 && s[i].min !== s[i - 1].max)
      p.push(`Gap or overlap between ${s[i - 1].grade} and ${s[i].grade}.`);
    if (i && s[i].min <= s[i - 1].max && s[i].min !== s[i - 1].max)
      p.push(`Bands ${s[i - 1].grade} and ${s[i].grade} overlap.`);
  }
  if (!(passMark >= 0 && passMark <= 100)) p.push("Pass mark is 0 to 100.");
  if (new Set(bands.map((b) => b.grade)).size !== bands.length)
    p.push("Grade labels must be different.");
  return [...new Set(p)];
}
export const gradeFor = (bands: Band[], score: number, passMark: number) => {
  const s = Math.min(100, Math.max(0, Math.round(score * 100) / 100));
  const b = [...bands].sort((a, b) => b.min - a.min).find((x) => s >= x.min && s <= x.max + 0.99);
  return b
    ? { grade: b.grade, points: b.points ?? null, remark: b.remark ?? null, passed: s >= passMark }
    : null;
};
export const DEFAULT_BANDS: Band[] = [
  { min: 70, max: 100, grade: "A", points: 4, remark: "Distinction" },
  { min: 60, max: 69, grade: "B", points: 3, remark: "Credit" },
  { min: 50, max: 59, grade: "C", points: 2, remark: "Pass" },
  { min: 40, max: 49, grade: "D", points: 1, remark: "Marginal fail" },
  { min: 0, max: 39, grade: "E", points: 0, remark: "Fail" },
];

/* ---------- EXTN014 policies ---------- */
export const POLICY_DEFS: Record<
  string,
  {
    type: "number" | "boolean" | "choice";
    min?: number;
    max?: number;
    options?: string[];
    default: unknown;
    about: string;
  }
> = {
  late_penalty_pct_per_day: {
    type: "number",
    min: 0,
    max: 100,
    default: 10,
    about: "Marks taken off per day late.",
  },
  max_quiz_attempts: {
    type: "number",
    min: 1,
    max: 20,
    default: 3,
    about: "Attempts allowed per quiz.",
  },
  pass_mark_pct: {
    type: "number",
    min: 0,
    max: 100,
    default: 50,
    about: "Minimum percent to pass.",
  },
  attendance_min_pct: {
    type: "number",
    min: 0,
    max: 100,
    default: 75,
    about: "Minimum attendance to sit exams.",
  },
  resubmission_limit: {
    type: "number",
    min: 0,
    max: 10,
    default: 1,
    about: "Resubmissions after feedback.",
  },
  discussion_edit_window_min: {
    type: "number",
    min: 0,
    max: 1440,
    default: 30,
    about: "Minutes a post can be edited.",
  },
  inactivity_alert_days: {
    type: "number",
    min: 1,
    max: 90,
    default: 7,
    about: "Days without activity before an alert.",
  },
  allow_late_enrolment: {
    type: "boolean",
    default: false,
    about: "Allow enrolment after the start date.",
  },
  grade_visibility: {
    type: "choice",
    options: ["immediate", "after_release", "after_moderation"],
    default: "after_release",
    about: "When learners see grades.",
  },
};
export function policyProblems(key: string, value: unknown): string[] {
  const d = POLICY_DEFS[key];
  if (!d) return [`Unknown policy "${key}". Known: ${Object.keys(POLICY_DEFS).join(", ")}.`];
  if (d.type === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) return ["Give a number."];
    if (d.min != null && n < d.min) return [`Minimum is ${d.min}.`];
    if (d.max != null && n > d.max) return [`Maximum is ${d.max}.`];
  }
  if (d.type === "boolean" && typeof value !== "boolean") return ["Give true or false."];
  if (d.type === "choice" && !(d.options ?? []).includes(String(value)))
    return [`Choose one of ${(d.options ?? []).join(", ")}.`];
  return [];
}
export const resolvePolicy = (
  key: string,
  rows: { scope: string; scopeId: string; value: unknown }[],
  ctx: { courseId?: string; programmeId?: string },
) => {
  const order: [string, string | undefined][] = [
    ["course", ctx.courseId],
    ["programme", ctx.programmeId],
    ["global", ""],
  ];
  for (const [scope, id] of order) {
    if (id === undefined) continue;
    const r = rows.find((x) => x.scope === scope && x.scopeId === id);
    if (r) return { value: r.value, source: scope };
  }
  return { value: POLICY_DEFS[key]?.default, source: "default" };
};

/* ---------- EXTN015 metadata ---------- */
export const META_ENTITIES = ["course", "lesson", "learner", "resource"] as const;
export const META_TYPES = ["text", "number", "date", "choice", "boolean", "url"] as const;
export function metaFieldProblems(f: {
  entity: string;
  key: string;
  label: string;
  type: string;
  options?: string[];
}): string[] {
  const p: string[] = [];
  if (!(META_ENTITIES as readonly string[]).includes(f.entity))
    p.push("Entity must be course, lesson, learner or resource.");
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(f.key))
    p.push("key must be 2 to 31 characters: lower-case letters, digits, underscore.");
  if (f.label.trim().length < 2) p.push("Give the field a label.");
  if (!(META_TYPES as readonly string[]).includes(f.type)) p.push("Unknown field type.");
  if (f.type === "choice" && !(f.options ?? []).length) p.push("A choice field needs options.");
  return p;
}
export function metaValueProblems(
  f: { type: string; label: string; required: boolean; options?: string[] },
  v: unknown,
): string[] {
  if (v == null || v === "") return f.required ? [`${f.label} is required.`] : [];
  if (f.type === "number" && !Number.isFinite(Number(v))) return [`${f.label} must be a number.`];
  if (f.type === "date" && Number.isNaN(Date.parse(String(v))))
    return [`${f.label} must be a date.`];
  if (f.type === "boolean" && typeof v !== "boolean") return [`${f.label} must be yes or no.`];
  if (f.type === "choice" && !(f.options ?? []).includes(String(v)))
    return [`${f.label} must be one of ${(f.options ?? []).join(", ")}.`];
  if (f.type === "url") {
    try {
      if (new URL(String(v)).protocol !== "https:") return [`${f.label} must be an https address.`];
    } catch {
      return [`${f.label} must be a web address.`];
    }
  }
  if (f.type === "text" && String(v).length > 2000) return [`${f.label} is too long.`];
  return [];
}

/* ---------- EXTN017 notification templates ---------- */
export const NOTIF_EVENTS: Record<string, string[]> = {
  assignment_due: ["name", "course", "title", "dueDate"],
  grade_released: ["name", "course", "title", "score"],
  enrolment_confirmed: ["name", "course", "startDate"],
  session_reminder: ["name", "course", "time", "link"],
  discussion_reply: ["name", "topic", "author"],
  account_welcome: ["name", "loginUrl"],
};
export function templateProblems(event: string, subject: string, body: string): string[] {
  const allowed = NOTIF_EVENTS[event];
  if (!allowed) return [`Unknown event. Known: ${Object.keys(NOTIF_EVENTS).join(", ")}.`];
  const p: string[] = [];
  if (subject.trim().length < 3 || subject.length > 150)
    p.push("Subject must be 3 to 150 characters.");
  if (body.trim().length < 10 || body.length > 5000) p.push("Body must be 10 to 5000 characters.");
  for (const m of `${subject} ${body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g))
    if (!allowed.includes(m[1]))
      p.push(`{{${m[1]}}} is not available for ${event}. Use: ${allowed.join(", ")}.`);
  if (/<script|javascript:/i.test(body + subject)) p.push("Scripts are not allowed.");
  return [...new Set(p)];
}
export const renderTemplate = (text: string, vars: Record<string, string | number>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(vars[k] ?? "").replace(/[<>]/g, ""));
export const DEFAULT_TEMPLATES: Record<string, { subject: string; body: string }> = {
  assignment_due: {
    subject: "{{title}} is due {{dueDate}}",
    body: "Hello {{name}}, your assignment {{title}} in {{course}} is due on {{dueDate}}.",
  },
  grade_released: {
    subject: "Your grade for {{title}}",
    body: "Hello {{name}}, your result for {{title}} in {{course}} is {{score}}.",
  },
  enrolment_confirmed: {
    subject: "Welcome to {{course}}",
    body: "Hello {{name}}, you are enrolled in {{course}}. It starts on {{startDate}}.",
  },
  session_reminder: {
    subject: "Live class: {{course}} at {{time}}",
    body: "Hello {{name}}, your live class for {{course}} starts at {{time}}. Join here: {{link}}",
  },
  discussion_reply: {
    subject: "{{author}} replied in {{topic}}",
    body: "Hello {{name}}, {{author}} replied to your post in {{topic}}.",
  },
  account_welcome: {
    subject: "Your MAU Business College account is ready",
    body: "Hello {{name}}, sign in at {{loginUrl}} to get started.",
  },
};

/* ---------- EXTN019 locales ---------- */
export const LOCALE_STATUS = ["planned", "in_progress", "beta", "live"] as const;
export const localeCodeOk = (c: string) => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(c);
export const RTL_LANGS = new Set(["ar", "he", "fa", "ur"]);
export function localeProblems(l: {
  code: string;
  name: string;
  status: string;
  coverage: number;
}): string[] {
  const p: string[] = [];
  if (!localeCodeOk(l.code)) p.push("Code must look like sw or pt-BR.");
  if (l.name.trim().length < 2) p.push("Give the language a name.");
  if (!(LOCALE_STATUS as readonly string[]).includes(l.status)) p.push("Unknown status.");
  if (l.status === "beta" && l.coverage < 60)
    p.push(`Beta needs 60% of the text translated (now ${l.coverage}%).`);
  if (l.status === "live" && l.coverage < 95)
    p.push(`Live needs 95% of the text translated (now ${l.coverage}%).`);
  return p;
}
export const coverageOf = (baseKeys: string[], translated: Record<string, string>) =>
  baseKeys.length
    ? Math.round(
        (baseKeys.filter((k) => (translated[k] ?? "").trim()).length / baseKeys.length) * 100,
      )
    : 0;
export const EXTRA_LOCALES: {
  code: string;
  name: string;
  rtl: boolean;
  decimal: string;
  currency: string;
}[] = [
  { code: "rw", name: "Kinyarwanda", rtl: false, decimal: ",", currency: "RWF" },
  { code: "am", name: "አማርኛ", rtl: false, decimal: ".", currency: "ETB" },
  { code: "pt", name: "Português", rtl: false, decimal: ",", currency: "EUR" },
  { code: "es", name: "Español", rtl: false, decimal: ",", currency: "EUR" },
  { code: "de", name: "Deutsch", rtl: false, decimal: ",", currency: "EUR" },
  { code: "ur", name: "اردو", rtl: true, decimal: ".", currency: "PKR" },
  { code: "hi", name: "हिन्दी", rtl: false, decimal: ".", currency: "INR" },
  { code: "lg", name: "Luganda", rtl: false, decimal: ".", currency: "UGX" },
  { code: "ki", name: "Gĩkũyũ", rtl: false, decimal: ".", currency: "KES" },
  { code: "luo", name: "Dholuo", rtl: false, decimal: ".", currency: "KES" },
];
