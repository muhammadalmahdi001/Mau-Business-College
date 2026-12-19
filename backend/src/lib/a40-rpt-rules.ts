// A40 RPT — pure rules: the common report table, the five new report aggregations, reporting periods, filters, distribution permissions, calculation notes, version hashing and failure back-off.
import { createHash } from "node:crypto";
export type Col = { key: string; label: string };
export type ReportTable = {
  key: string;
  title: string;
  columns: Col[];
  rows: Record<string, unknown>[];
  generatedAt: Date;
  note?: string;
};
const day = 86_400_000,
  pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0),
  avg = (a: number[]) =>
    a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null;
export const REPORT_KEYS = [
  "integration-health",
  "security-audit",
  "accessibility-audit",
  "data-quality",
  "quality-improvement",
  "appeals",
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const isReportKey = (k: string): k is ReportKey =>
  (REPORT_KEYS as readonly string[]).includes(k);

/** RPT019 */
export function integrationHealth(
  events: {
    direction: string;
    status: string;
    attempts: number;
    createdAt: Date;
    processedAt: Date | null;
    lastError: string | null;
  }[],
  now: Date,
): ReportTable {
  const by = new Map<string, typeof events>();
  for (const e of events) by.set(e.direction, [...(by.get(e.direction) ?? []), e]);
  const rows = [...by.entries()].map(([direction, list]) => {
    const ok = list.filter((e) => ["SENT", "RECEIVED"].includes(e.status)).length,
      failed = list.filter((e) => ["FAILED", "DEAD_LETTER"].includes(e.status)).length,
      pending = list.filter((e) => ["PENDING", "PROCESSING"].includes(e.status)).length,
      lat = list
        .filter((e) => e.processedAt)
        .map((e) => ((e.processedAt as Date).getTime() - e.createdAt.getTime()) / 1000),
      stuck = list.filter(
        (e) =>
          ["PENDING", "PROCESSING"].includes(e.status) &&
          now.getTime() - e.createdAt.getTime() > 3_600_000,
      ).length;
    return {
      direction,
      events: list.length,
      delivered: ok,
      failed,
      pending,
      stuckOverHour: stuck,
      successRatePct: pct(ok, ok + failed),
      avgSecondsToProcess: avg(lat),
      retried: list.filter((e) => e.attempts > 1).length,
      health:
        failed + stuck === 0
          ? "healthy"
          : pct(failed, list.length) > 10 || stuck > 5
            ? "unhealthy"
            : "degraded",
    };
  });
  return {
    key: "integration-health",
    title: "Integration health",
    generatedAt: now,
    columns: [
      ["direction", "Direction"],
      ["events", "Events"],
      ["delivered", "Delivered"],
      ["failed", "Failed"],
      ["pending", "Pending"],
      ["stuckOverHour", "Stuck > 1 h"],
      ["successRatePct", "Success %"],
      ["avgSecondsToProcess", "Avg seconds"],
      ["retried", "Retried"],
      ["health", "Health"],
    ].map(([key, label]) => ({ key, label })),
    rows,
    note: `${events.length} events in the period.`,
  };
}
/** RPT020 */
export function securityAudit(
  incidents: {
    severity: string;
    status: string;
    detectedAt: Date;
    containedAt: Date | null;
    closedAt: Date | null;
    affectsPersonalData: boolean;
    notifyRegulatorBy: Date | null;
    regulatorNotifiedAt: Date | null;
  }[],
  failedLogins: number,
  privilegedActions: number,
  now: Date,
): ReportTable {
  const sev = ["critical", "high", "medium", "low"],
    rows: Record<string, unknown>[] = sev.map((s) => {
      const l = incidents.filter((i) => i.severity.toLowerCase() === s);
      return {
        measure: `${s[0].toUpperCase()}${s.slice(1)} incidents`,
        count: l.length,
        open: l.filter((i) => !i.closedAt).length,
        avgHoursToContain: avg(
          l
            .filter((i) => i.containedAt)
            .map((i) => ((i.containedAt as Date).getTime() - i.detectedAt.getTime()) / 3_600_000),
        ),
        note: "",
      };
    });
  const late = incidents.filter(
    (i) =>
      i.affectsPersonalData &&
      i.notifyRegulatorBy &&
      !i.regulatorNotifiedAt &&
      i.notifyRegulatorBy < now,
  ).length;
  rows.push(
    {
      measure: "Personal-data incidents",
      count: incidents.filter((i) => i.affectsPersonalData).length,
      open: incidents.filter((i) => i.affectsPersonalData && !i.closedAt).length,
      avgHoursToContain: null,
      note: late ? `${late} regulator notification(s) overdue` : "No notification overdue",
    },
    {
      measure: "Failed sign-in attempts",
      count: failedLogins,
      open: null,
      avgHoursToContain: null,
      note: "",
    },
    {
      measure: "Privileged actions logged",
      count: privilegedActions,
      open: null,
      avgHoursToContain: null,
      note: "Role, grade and settings changes",
    },
  );
  return {
    key: "security-audit",
    title: "Security audit",
    generatedAt: now,
    columns: [
      ["measure", "Measure"],
      ["count", "Count"],
      ["open", "Open"],
      ["avgHoursToContain", "Avg hours to contain"],
      ["note", "Note"],
    ].map(([key, label]) => ({ key, label })),
    rows,
  };
}
/** RPT021 */
export function accessibilityAudit(
  items: {
    area: string;
    standard: string;
    severity: string;
    status: string;
    dueAt: Date | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }[],
  now: Date,
): ReportTable {
  const by = new Map<string, typeof items>();
  for (const i of items)
    by.set(`${i.area}|${i.standard}`, [...(by.get(`${i.area}|${i.standard}`) ?? []), i]);
  const rows = [...by.entries()]
    .map(([k, l]) => {
      const [area, standard] = k.split("|"),
        open = l.filter((i) => i.status !== "resolved");
      return {
        area,
        standard,
        total: l.length,
        open: open.length,
        critical: open.filter((i) => i.severity === "critical" || i.severity === "high").length,
        overdue: open.filter((i) => i.dueAt && i.dueAt < now).length,
        resolvedPct: pct(l.length - open.length, l.length),
        avgDaysToResolve: avg(
          l
            .filter((i) => i.resolvedAt)
            .map((i) => ((i.resolvedAt as Date).getTime() - i.createdAt.getTime()) / day),
        ),
      };
    })
    .sort((a, b) => b.critical - a.critical || b.open - a.open);
  return {
    key: "accessibility-audit",
    title: "Accessibility audit",
    generatedAt: now,
    columns: [
      ["area", "Area"],
      ["standard", "Standard"],
      ["total", "Items"],
      ["open", "Open"],
      ["critical", "Critical / high open"],
      ["overdue", "Overdue"],
      ["resolvedPct", "Resolved %"],
      ["avgDaysToResolve", "Avg days to resolve"],
    ].map(([key, label]) => ({ key, label })),
    rows,
  };
}
/** RPT022 — latest run per entity, with the change from the run before. */
export function dataQuality(
  reports: { entity: string; rowsChecked: number; failures: number; createdAt: Date }[],
  now: Date,
): ReportTable {
  const by = new Map<string, typeof reports>();
  for (const r of [...reports].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()))
    by.set(r.entity, [...(by.get(r.entity) ?? []), r]);
  const rows = [...by.entries()]
    .map(([entity, l]) => {
      const [cur, prev] = l,
        rate = pct(cur.failures, Math.max(cur.rowsChecked, 1)),
        prevRate = prev ? pct(prev.failures, Math.max(prev.rowsChecked, 1)) : null;
      return {
        entity,
        lastChecked: cur.createdAt.toISOString().slice(0, 10),
        rowsChecked: cur.rowsChecked,
        failures: cur.failures,
        failureRatePct: rate,
        changePts: prevRate == null ? null : Math.round((rate - prevRate) * 10) / 10,
        trend:
          prevRate == null
            ? "first run"
            : rate < prevRate
              ? "improving"
              : rate > prevRate
                ? "worsening"
                : "steady",
        stale: now.getTime() - cur.createdAt.getTime() > 35 * day ? "yes" : "no",
      };
    })
    .sort((a, b) => b.failureRatePct - a.failureRatePct);
  return {
    key: "data-quality",
    title: "Data quality",
    generatedAt: now,
    columns: [
      ["entity", "Entity"],
      ["lastChecked", "Last checked"],
      ["rowsChecked", "Rows"],
      ["failures", "Failures"],
      ["failureRatePct", "Failure %"],
      ["changePts", "Change (pts)"],
      ["trend", "Trend"],
      ["stale", "Check older than 35 days"],
    ].map(([key, label]) => ({ key, label })),
    rows,
  };
}
/** RPT026 */
export function qualityImprovement(
  actions: {
    course: string;
    source: string | null;
    status: string;
    dueDate: Date | null;
    createdAt: Date;
    completedAt: Date | null;
  }[],
  now: Date,
): ReportTable {
  const by = new Map<string, typeof actions>();
  for (const a of actions)
    by.set(a.source ?? "Unspecified", [...(by.get(a.source ?? "Unspecified") ?? []), a]);
  const rows = [...by.entries()]
    .map(([source, l]) => {
      const done = l.filter((a) => a.status === "DONE" || a.completedAt),
        open = l.filter((a) => !(a.status === "DONE" || a.completedAt));
      return {
        source,
        actions: l.length,
        completed: done.length,
        open: open.length,
        overdue: open.filter((a) => a.dueDate && a.dueDate < now).length,
        completionPct: pct(done.length, l.length),
        avgDaysToComplete: avg(
          done
            .filter((a) => a.completedAt)
            .map((a) => ((a.completedAt as Date).getTime() - a.createdAt.getTime()) / day),
        ),
        courses: new Set(l.map((a) => a.course)).size,
      };
    })
    .sort((a, b) => b.overdue - a.overdue);
  return {
    key: "quality-improvement",
    title: "Quality improvement",
    generatedAt: now,
    columns: [
      ["source", "Source of action"],
      ["actions", "Actions"],
      ["completed", "Completed"],
      ["open", "Open"],
      ["overdue", "Overdue"],
      ["completionPct", "Completion %"],
      ["avgDaysToComplete", "Avg days to complete"],
      ["courses", "Courses"],
    ].map(([key, label]) => ({ key, label })),
    rows,
  };
}
export const CALC_DOCS: Record<ReportKey, { formula: string; sources: string[] }> = {
  "integration-health": {
    formula:
      "Success % = delivered ÷ (delivered + failed) × 100. Delivered = SENT or RECEIVED; failed = FAILED or DEAD_LETTER; stuck = PENDING/PROCESSING for over an hour. Health: healthy (no failures or stuck), unhealthy (failed > 10% or more than 5 stuck), else degraded.",
    sources: ["IntegrationEvent"],
  },
  "security-audit": {
    formula:
      "Average hours to contain = mean of (containedAt − detectedAt) per severity. Overdue notification = personal-data incident past its regulator deadline with no notification recorded.",
    sources: ["SecurityIncident", "FailedLoginAttempt", "AuditLog"],
  },
  "accessibility-audit": {
    formula:
      "Resolved % = resolved items ÷ all items. Critical = open items of severity critical or high. Overdue = open items past their due date. Average days = mean of (resolvedAt − createdAt).",
    sources: ["AccessibilityComplianceItem"],
  },
  "data-quality": {
    formula:
      "Failure % = failures ÷ rows checked × 100 on the latest validation run per entity. Change = difference from the previous run in percentage points. Stale = last run older than 35 days.",
    sources: ["DataValidationReport"],
  },
  appeals: {
    formula:
      "Upheld % = (upheld + partially upheld) ÷ decided. Average days = mean of (decidedAt − createdAt) for decided appeals. Overdue = still open after the review deadline set in the appeal workflow.",
    sources: ["Appeal", "AppealCase", "AppealWorkflowVersion"],
  },
  "quality-improvement": {
    formula:
      "Completion % = completed actions ÷ all actions per source. Overdue = open actions past their due date. Average days = mean of (completedAt − createdAt).",
    sources: ["CourseImprovementAction"],
  },
};

/** RPT027 */
export const PERIOD_PRESETS = [
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "this_quarter",
  "this_financial_year",
  "last_financial_year",
  "year_to_date",
] as const;
export type Range = { from: Date; to: Date; label: string };
const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m, d));
export function presetRange(preset: string, now: Date): Range | null {
  const y = now.getUTCFullYear(),
    m = now.getUTCMonth(),
    fyStart = m >= 6 ? y : y - 1; // Kenya financial year: 1 July – 30 June
  switch (preset) {
    case "last_7_days":
      return { from: new Date(now.getTime() - 7 * day), to: now, label: "Last 7 days" };
    case "last_30_days":
      return { from: new Date(now.getTime() - 30 * day), to: now, label: "Last 30 days" };
    case "this_month":
      return { from: utc(y, m), to: utc(y, m + 1), label: "This month" };
    case "last_month":
      return { from: utc(y, m - 1), to: utc(y, m), label: "Last month" };
    case "this_quarter": {
      const q = Math.floor(m / 3) * 3;
      return { from: utc(y, q), to: utc(y, q + 3), label: "This quarter" };
    }
    case "this_financial_year":
      return {
        from: utc(fyStart, 6),
        to: utc(fyStart + 1, 6),
        label: `FY ${fyStart}/${String(fyStart + 1).slice(2)}`,
      };
    case "last_financial_year":
      return {
        from: utc(fyStart - 1, 6),
        to: utc(fyStart, 6),
        label: `FY ${fyStart - 1}/${String(fyStart).slice(2)}`,
      };
    case "year_to_date":
      return { from: utc(y, 0), to: now, label: "Year to date" };
    default:
      return null;
  }
}
export const periodProblem = (p: {
  code: string;
  label: string;
  startsOn: Date;
  endsOn: Date;
}): string | null =>
  !/^[A-Za-z0-9_-]{2,30}$/.test(p.code)
    ? "Code: 2–30 letters, digits, - or _."
    : p.label.trim().length < 3
      ? "Give the period a name."
      : p.endsOn.getTime() <= p.startsOn.getTime()
        ? "The end must be after the start."
        : (p.endsOn.getTime() - p.startsOn.getTime()) / day > 800
          ? "A period cannot be longer than about 2 years."
          : (PERIOD_PRESETS as readonly string[]).includes(p.code)
            ? "That code is a built-in preset."
            : null;
/** RPT028 */
export type FilterOp = "eq" | "neq" | "in" | "contains" | "gte" | "lte" | "between";
export type Filter = { field: string; op: FilterOp; value: unknown };
export const filterProblem = (t: ReportTable, f: Filter[]): string | null => {
  if (f.length > 10) return "At most 10 filters.";
  const keys = new Set(t.columns.map((c) => c.key));
  for (const x of f) {
    if (!keys.has(x.field)) return `"${x.field}" is not a column of this report.`;
    if (!["eq", "neq", "in", "contains", "gte", "lte", "between"].includes(x.op))
      return `Unknown operator "${x.op}".`;
    if (x.op === "in" && !Array.isArray(x.value)) return `"${x.field}": "in" needs a list.`;
    if (x.op === "between" && !(Array.isArray(x.value) && x.value.length === 2))
      return `"${x.field}": "between" needs two values.`;
  }
  return null;
};
const cmp = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });
export const applyFilters = (t: ReportTable, f: Filter[]): ReportTable => ({
  ...t,
  rows: t.rows.filter((r) =>
    f.every((x) => {
      const v = r[x.field];
      switch (x.op) {
        case "eq":
          return String(v) === String(x.value);
        case "neq":
          return String(v) !== String(x.value);
        case "in":
          return (x.value as unknown[]).map(String).includes(String(v));
        case "contains":
          return String(v ?? "")
            .toLowerCase()
            .includes(String(x.value).toLowerCase());
        case "gte":
          return v != null && cmp(v, x.value) >= 0;
        case "lte":
          return v != null && cmp(v, x.value) <= 0;
        case "between":
          return (
            v != null &&
            cmp(v, (x.value as unknown[])[0]) >= 0 &&
            cmp(v, (x.value as unknown[])[1]) <= 0
          );
      }
    }),
  ),
});
/** RPT030 */
export const REPORT_DEFAULT_ROLES: Record<
  string,
  { view: string[]; export: string[]; email: string[] }
> = {
  "integration-health": {
    view: ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"],
    export: ["SUPER_ADMIN", "ICT_ADMIN"],
    email: ["SUPER_ADMIN", "ICT_ADMIN"],
  },
  "security-audit": {
    view: ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"],
    export: ["SUPER_ADMIN", "AUDITOR"],
    email: ["SUPER_ADMIN"],
  },
  "accessibility-audit": {
    view: ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "COUNSELLOR"],
    export: ["SUPER_ADMIN", "QA_OFFICER", "AUDITOR"],
    email: ["SUPER_ADMIN", "QA_OFFICER"],
  },
  "data-quality": {
    view: ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"],
    export: ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER"],
    email: ["SUPER_ADMIN", "REGISTRAR"],
  },
  appeals: {
    view: ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "QA_OFFICER", "PRINCIPAL", "AUDITOR"],
    export: ["SUPER_ADMIN", "REGISTRAR", "QA_OFFICER"],
    email: ["SUPER_ADMIN", "REGISTRAR"],
  },
  "quality-improvement": {
    view: [
      "SUPER_ADMIN",
      "QA_OFFICER",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "PRINCIPAL",
      "AUDITOR",
    ],
    export: ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"],
    email: ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"],
  },
};
export type Action = "view" | "export" | "email";
export type Rule = { role: string; canView: boolean; canExport: boolean; canEmail: boolean };
export function permitted(key: string, role: string, action: Action, rules: Rule[]): boolean {
  const r = rules.find((x) => x.role === role);
  if (r)
    return action === "view"
      ? r.canView
      : action === "export"
        ? r.canExport && r.canView
        : r.canEmail && r.canView;
  if (rules.length > 0 && role !== "SUPER_ADMIN") return false;
  const d = REPORT_DEFAULT_ROLES[key];
  return !!d && d[action].includes(role);
}
export const distributionProblem = (r: {
  canView: boolean;
  canExport: boolean;
  canEmail: boolean;
}) =>
  !r.canView && (r.canExport || r.canEmail)
    ? "A role that cannot view a report cannot export or email it."
    : null;
export const emailRecipientProblem = (emails: string[], allowedDomains: string[]): string | null =>
  emails.length === 0 || emails.length > 20
    ? "Give 1 to 20 recipients."
    : emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      ? "One recipient is not a valid email."
      : allowedDomains.length &&
          emails.find((e) => !allowedDomains.includes(e.split("@")[1].toLowerCase()))
        ? `Recipients must be at ${allowedDomains.join(", ")}.`
        : null;
/** RPT036 */
export const contentHash = (t: Pick<ReportTable, "columns" | "rows">) =>
  createHash("sha256")
    .update(JSON.stringify({ c: t.columns.map((c) => c.key), r: t.rows }))
    .digest("hex")
    .slice(0, 32);
export const versionDiff = (
  a: { version: number; rowCount: number; contentHash: string; params: unknown },
  b: typeof a,
) => ({
  from: a.version,
  to: b.version,
  identical: a.contentHash === b.contentHash,
  rowCountChange: b.rowCount - a.rowCount,
  parametersChanged: JSON.stringify(a.params) !== JSON.stringify(b.params),
});
/** RPT037 */
export const ACCESS_ACTIONS = [
  "view",
  "export_pdf",
  "export_xlsx",
  "export_csv",
  "email",
  "denied",
];
export function bulkExportAlert(
  log: { userId: string; action: string; createdAt: Date }[],
  now: Date,
  perHour = 10,
) {
  const recent = log.filter(
      (l) => l.action.startsWith("export") && now.getTime() - l.createdAt.getTime() < 3_600_000,
    ),
    by = new Map<string, number>();
  for (const l of recent) by.set(l.userId, (by.get(l.userId) ?? 0) + 1);
  return [...by.entries()]
    .filter(([, n]) => n >= perHour)
    .map(([userId, exports]) => ({ userId, exports }));
}
/** RPT040 */
export const REPORT_MAX_ATTEMPTS = 3;
export const reportBackoffMinutes = (attempt: number) =>
  [2, 10, 30][Math.min(Math.max(attempt, 1), 3) - 1];
export const friendlyReportError = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  return /timeout|ETIMEDOUT|canceling statement/i.test(m)
    ? "The report took too long. It will be retried automatically."
    : /connect|ECONN|pool/i.test(m)
      ? "The database was briefly unavailable. It will be retried automatically."
      : "The report could not be produced. Support has been told.";
};
export const retryable = (e: unknown) =>
  /timeout|ETIMEDOUT|ECONN|pool|canceling statement|deadlock/i.test(
    e instanceof Error ? e.message : String(e),
  );
