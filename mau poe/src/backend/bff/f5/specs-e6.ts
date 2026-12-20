import { C } from "../../runtime/collections";
import type { DecisionDoc, EvidenceDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";
import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Batch F11 (sixth part): reports, dashboards and audit checks. Reports read the stored portfolios, reviews, decisions
 * and evidence themselves, so the person chooses what to look at and never has to paste a list of records.
 * Audit checks pick the stored evidence item; the recorded fingerprint comes from the system. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dayMs = 86_400_000;

const portfolios = (x: X): PortfolioDoc[] =>
  x.c.app.store.list<PortfolioDoc>(C.portfolio).map((r) => r.doc);
const decisionsAll = (x: X): DecisionDoc[] =>
  x.c.app.store.list<DecisionDoc>(C.decision).map((r) => r.doc);
const evidenceAll = (x: X): EvidenceDoc[] =>
  x.c.app.store.list<EvidenceDoc>(C.evidence).map((r) => r.doc);
const openReviews = (x: X): ReviewDoc[] =>
  x.c.app.store.list<ReviewDoc>(C.review, (r) => r.status === "open").map((r) => r.doc);

/** Share of a portfolio's criteria that have live evidence, as a whole percent. */
function completeness(x: X, p: PortfolioDoc): number {
  const crit = portfolioCriteria(x, p.id);
  if (!crit.length) return 0;
  const covered = new Set(
    x
      .evidenceOf(p.id)
      .filter((e) => !["withdrawn", "rejected", "superseded"].includes(e.status as string))
      .flatMap((e) => e.criterionIds ?? []),
  );
  return pct(crit.filter((k) => covered.has(k.id)).length, crit.length);
}

const SEVERITY: Array<[string, string]> = [
  ["minor", "Minor"],
  ["major", "Major"],
  ["critical", "Critical"],
];

export const SPECS_E6: Feature[] = [
  /* ------------------------------------------------------------------ reports and dashboards */
  {
    code: "POE-REP-004",
    screen: "reports",
    group: "dashboards",
    title: "Internal verifier’s progress",
    personas: ["verifier", "admin"],
    purpose:
      "Shows how far through the sampling plan the verifier is, findings by severity and overdue actions, and says what needs attention first.",
    fields: [
      F.text("period", "Period", { help: "For example 2026 Term 3." }),
      F.num("sampled", "Portfolios planned for sampling", { min: 0 }),
      F.num("completed", "Portfolios verified so far", { min: 0 }),
      F.rows("findings", "Findings so far", [F.pick("severity", "How serious", SEVERITY)], {
        required: false,
      }),
      F.rows(
        "actions",
        "Corrective actions",
        [
          F.pick("status", "Status", [
            ["open", "Open"],
            ["in_progress", "In progress"],
            ["completed", "Completed"],
            ["verified_closed", "Closed and checked"],
          ]),
          F.date("dueOn", "Due on"),
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({
      plan: { period: v.period, sampled: v.sampled },
      completed: v.completed,
      findings: (v.findings ?? []).map((f: any) => ({ severity: f.severity })),
      actions: (v.actions ?? []).map((a: any) => ({ status: a.status, dueOn: a.dueOn })),
      asOf: x.today,
    }),
    summarise: (o: any) =>
      sum(
        `${o.sampleProgressPct}% of the sample done. ${n(o.remaining, "portfolio")} to go.`,
        o.actionsOverdue ? "warning" : "success",
        [
          ["Actions open", String(o.actionsOpen)],
          ["Actions overdue", String(o.actionsOverdue)],
          ...Object.entries(o.findingsBySeverity).map(
            ([k, c]: any) => [`${k} findings`, String(c)] as [string, string],
          ),
        ],
        list("Needs attention", o.attention),
      ),
    sample: (s) => ({ period: "2026 Term 3", sampled: 10, completed: 4 }),
  },
  {
    code: "POE-REP-005",
    screen: "reports",
    group: "dashboards",
    title: "Institution overview",
    personas: ["admin", "coordinator"],
    purpose:
      "Shows portfolios by programme and state with average completeness, with overdue reviews, appeals, corrective actions and integration health as headline tiles.",
    fields: [
      F.num("openAppeals", "Open appeals", { min: 0, initial: 0 }),
      F.num("openCorrectiveActions", "Open corrective actions", { min: 0, initial: 0 }),
      F.pick("integrationStatus", "Integration health", [
        ["healthy", "Healthy"],
        ["degraded", "Slow or partly failing"],
        ["unhealthy", "Failing"],
      ]),
      F.num("minCell", "Hide groups smaller than", {
        required: false,
        min: 1,
        max: 50,
        initial: 3,
        help: "Small groups can identify individuals, so they are hidden.",
      }),
    ],
    build: (v, x) => ({
      portfolios: portfolios(x).map((p) => ({
        programmeId: p.programmeId,
        state: p.state as string,
        completenessPct: completeness(x, p),
      })),
      overdueReviews: openReviews(x).filter((r) => Date.parse(r.dueAt) < x.now.getTime()).length,
      openAppeals: v.openAppeals,
      openCorrectiveActions: v.openCorrectiveActions,
      integrationStatus: v.integrationStatus,
      minCell: v.minCell,
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.tiles.length, "headline figure")} across ${n(o.programmes.length, "programme")}.`,
        o.tiles.some((t: any) => t.severity === "act") ? "warning" : "success",
        o.tiles.map((t: any) => [t.label, `${t.value} (${t.severity})`] as [string, string]),
      ),
    sample: () => ({
      openAppeals: 1,
      openCorrectiveActions: 2,
      integrationStatus: "healthy",
      minCell: 1,
    }),
  },
  {
    code: "POE-REP-006",
    screen: "reports",
    group: "dashboards",
    title: "Portfolio completion status",
    personas: ["coordinator", "admin", "verifier", "trainer"],
    purpose:
      "Counts portfolios by state and by programme, with the average share of criteria covered in each programme.",
    fields: [F.yes("onlyUnfinished", "Leave out archived and completed portfolios")],
    build: (v, x) => ({
      portfolios: portfolios(x)
        .filter((p) => !v.onlyUnfinished || !["archived", "verified"].includes(p.state as string))
        .map((p) => ({
          id: p.id,
          programmeId: p.programmeId,
          state: p.state as string,
          completenessPct: completeness(x, p),
        })),
    }),
    summarise: (o: any) =>
      sum(`${n(o.total, "portfolio")} in total.`, "neutral", [
        ...Object.entries(o.byState).map(
          ([k, c]: any) => [`State: ${k}`, String(c)] as [string, string],
        ),
        ...Object.entries(o.byProgramme).map(
          ([k, p]: any) =>
            [`Programme ${k}`, `${p.total} portfolios, ${p.avgCompleteness}% on average`] as [
              string,
              string,
            ],
        ),
      ]),
    sample: () => ({ onlyUnfinished: false }),
  },
  {
    code: "POE-REP-010",
    screen: "reports",
    group: "dashboards",
    title: "Submissions waiting for review",
    personas: ["coordinator", "assessor", "admin"],
    purpose:
      "Lists portfolios waiting for an assessor by how long they have waited, and which are unassigned or past the agreed turnaround.",
    fields: [F.num("slaDays", "Agreed days to review", { min: 1, max: 90, initial: 14 })],
    build: (v, x) => ({
      asOf: x.today,
      slaDays: v.slaDays,
      queue: openReviews(x).map((r) => {
        const p = x.portfolio(r.portfolioId);
        return {
          portfolioId: r.portfolioId,
          submittedAt: p.submittedAt ?? r.assignedAt,
          assessorId: r.assessorId,
        };
      }),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.overSla.length,
        `${n(o.total, "submission")} waiting, none past the agreed time.`,
        `${n(o.overSla.length, "submission")} past the agreed time.`,
        [
          ...Object.entries(o.byAgeBand).map(
            ([k, c]: any) => [`Waiting ${k}`, String(c)] as [string, string],
          ),
          ["Oldest", `${o.oldestDays} days`],
        ],
        [
          ...(list("Past the agreed time", o.overSla) ?? []),
          ...(list("No assessor yet", o.unassigned) ?? []),
        ],
      ),
    sample: () => ({ slaDays: 14 }),
  },
  {
    code: "POE-REP-012",
    screen: "reports",
    group: "breakdowns",
    title: "Remediation tasks",
    personas: ["coordinator", "verifier", "admin"],
    purpose:
      "Counts open and overdue remediation tasks by kind, how many were finished on time, and how long the oldest overdue one has waited.",
    fields: [
      F.rows("tasks", "Tasks", [
        F.text("kind", "Kind of task"),
        F.staff({ id: "assigneeId", label: "Who" }),
        F.pick("status", "Status", [
          ["open", "Open"],
          ["in_progress", "In progress"],
          ["done", "Done"],
        ]),
        F.date("dueOn", "Due on"),
        F.date("completedOn", "Completed on", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      tasks: v.tasks.map((t: any, i: number) => ({
        id: `TASK-${i + 1}`,
        kind: t.kind,
        status: t.status,
        dueOn: t.dueOn,
        completedOn: t.completedOn,
        assigneeId: t.assigneeId,
      })),
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.open, "task")} open, ${o.overdue} overdue. ${o.completedOnTimePct}% finished on time.`,
        o.overdue ? "warning" : "success",
        Object.entries(o.byKind).map(
          ([k, c]: any) => [k, `${c.open} open, ${c.overdue} overdue`] as [string, string],
        ),
      ),
    sample: (s) => ({
      tasks: [
        {
          kind: "Collect more evidence",
          assigneeId: s.trainer,
          status: "open",
          dueOn: s.inDays(-3),
        },
      ],
    }),
  },
  {
    code: "POE-REP-013",
    screen: "reports",
    group: "breakdowns",
    title: "Verification sampling by assessor",
    personas: ["verifier", "admin"],
    purpose:
      "For each assessor, compares planned and completed verification, how many sampled outcomes were confirmed and who is below plan.",
    fields: [
      F.rows("plan", "Plan", [
        F.staff({ id: "assessorId", label: "Assessor" }),
        F.num("planned", "Portfolios to verify", { min: 0 }),
      ]),
      F.rows("sampled", "Portfolios sampled", [
        F.staff({ id: "assessorId", label: "Assessor" }),
        F.yes("verified", "Verified"),
        F.pick(
          "outcomeConfirmed",
          "Assessor’s outcome",
          [
            ["yes", "Confirmed"],
            ["no", "Not confirmed"],
          ],
          { required: false },
        ),
      ]),
    ],
    build: (v) => ({
      plannedPerAssessor: Object.fromEntries(v.plan.map((p: any) => [p.assessorId, p.planned])),
      sampled: v.sampled.map((s: any) => ({
        assessorId: s.assessorId,
        verified: !!s.verified,
        outcomeConfirmed: s.outcomeConfirmed ? s.outcomeConfirmed === "yes" : undefined,
      })),
    }),
    summarise: (o: any, _v, x) =>
      sum(
        o.overallConfirmedPct == null
          ? "No outcomes confirmed yet."
          : `${o.overallConfirmedPct}% of outcomes confirmed.`,
        o.assessorsBelowPlan.length ? "warning" : "success",
        o.byAssessor.map(
          (a: any) =>
            [
              x.nameOf(a.assessorId),
              `${a.verified} of ${a.planned} verified${a.shortfall ? `, short by ${a.shortfall}` : ""}`,
            ] as [string, string],
        ),
      ),
    sample: (s) => ({
      plan: [{ assessorId: s.assessor, planned: 2 }],
      sampled: [{ assessorId: s.assessor, verified: true, outcomeConfirmed: "yes" }],
    }),
  },
  {
    code: "POE-REP-014",
    screen: "reports",
    group: "breakdowns",
    title: "Decisions by programme",
    personas: ["coordinator", "admin", "verifier"],
    purpose:
      "For each programme, counts final decisions, how many are competent, and how many decisions are still only recommendations.",
    fields: [
      F.yes("countProvisional", "Show recommendations that are not final", { initial: true }),
    ],
    build: (v, x) => {
      const prog = new Map(portfolios(x).map((p) => [p.id, p.programmeId]));
      return {
        decisions: decisionsAll(x)
          .filter(
            (d) =>
              prog.has(d.portfolioId) && (v.countProvisional !== false || d.status === "final"),
          )
          .map((d) => ({
            programmeId: prog.get(d.portfolioId)!,
            outcome: d.outcome,
            status: d.status,
            learnerId: x.portfolio(d.portfolioId).learnerId,
          })),
      };
    },
    summarise: (o: any[]) =>
      sum(
        o.length
          ? `${n(o.length, "programme")} reported.`
          : "There are no decisions to report yet.",
        "neutral",
        o.map(
          (r) =>
            [
              r.programmeId,
              `${r.final} final, ${r.competentPct}% competent, ${r.provisional} provisional, ${n(r.learners, "learner")}`,
            ] as [string, string],
        ),
      ),
    sample: () => ({ countProvisional: true }),
  },
  {
    code: "POE-REP-016",
    screen: "reports",
    group: "breakdowns",
    title: "Where the evidence comes from",
    personas: ["coordinator", "verifier", "assessor", "admin"],
    purpose:
      "Counts usable evidence by source, shows how much is simulated or from a workplace, and which criteria rest only on the learner’s own work.",
    fields: [F.portfolio({ required: false, label: "Only this portfolio" })],
    build: (v, x) => ({
      evidence: v.portfolioId ? x.evidenceOf(v.portfolioId) : evidenceAll(x),
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.totalUsable, "usable item")}. ${o.workplacePct}% from the workplace, ${o.simulatedPct}% simulated.`,
        o.learnerOnlyCriteria.length ? "warning" : "success",
        Object.entries(o.bySource).map(
          ([k, c]: any) => [k.replace(/_/g, " "), String(c)] as [string, string],
        ),
        list("Criteria resting only on the learner’s own work", o.learnerOnlyCriteria),
      ),
    sample: () => ({}),
  },
  {
    code: "POE-REP-019",
    screen: "reports",
    group: "breakdowns",
    title: "Curriculum version coverage",
    personas: ["coordinator", "admin"],
    purpose:
      "Counts portfolios on each curriculum version and shows how many are active or complete, so old versions that still have learners are not retired too early.",
    fields: [
      F.rows("versions", "Curriculum versions", [
        F.text("version", "Version"),
        F.pick("status", "Status", [
          ["current", "Current"],
          ["superseded", "Replaced"],
          ["retired", "Retired"],
        ]),
      ]),
    ],
    build: (v, x) => ({
      portfolios: portfolios(x).map((p) => ({
        curriculumVersion: p.curriculumVersion,
        state: p.state as string,
      })),
      versions: v.versions.map((r: any) => ({ version: r.version, status: r.status })),
    }),
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "version")} reported.`,
        o.some((r) => r.status === "retired" && r.active) ? "warning" : "neutral",
        o.map(
          (r) =>
            [
              `${r.version} (${r.status})`,
              `${r.portfolios} portfolios, ${r.active} active, ${r.completed} complete`,
            ] as [string, string],
        ),
      ),
    sample: () => ({ versions: [{ version: "1", status: "current" }] }),
  },
  {
    code: "POE-REP-020",
    screen: "reports",
    group: "breakdowns",
    title: "Archiving and disposal activity",
    personas: ["admin", "verifier"],
    purpose:
      "Totals archiving, disposal, legal-hold and restore actions in a period, and counts disposals that were not approved.",
    fields: [
      F.date("from", "From"),
      F.date("to", "Until"),
      F.rows("actions", "Actions", [
        F.date("at", "Date"),
        F.pick("kind", "What happened", [
          ["archived", "Archived"],
          ["disposed", "Disposed of"],
          ["legal_hold_placed", "Legal hold placed"],
          ["legal_hold_released", "Legal hold released"],
          ["restored", "Restored"],
        ]),
        F.num("recordCount", "Records", { min: 0 }),
        F.text("approvedBy", "Approved by", { required: false }),
      ]),
    ],
    build: (v) => ({
      from: v.from,
      to: v.to,
      actions: v.actions.map((a: any) => ({
        at: a.at,
        kind: a.kind,
        recordCount: a.recordCount,
        approvedBy: a.approvedBy || undefined,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.disposalsWithoutApproval,
        `Period ${o.period}: every disposal was approved.`,
        `${n(o.disposalsWithoutApproval, "disposal")} without approval.`,
        Object.entries(o.totals).map(
          ([k, t]: any) =>
            [k.replace(/_/g, " "), `${t.events} events, ${t.records} records`] as [string, string],
        ),
      ),
    sample: (s) => ({
      from: s.inDays(-30),
      to: s.today,
      actions: [{ at: s.inDays(-5), kind: "archived", recordCount: 12, approvedBy: "Registrar" }],
    }),
  },
  {
    code: "POE-REP-021",
    screen: "reports",
    group: "exports",
    title: "Download a portfolio list as a spreadsheet",
    personas: ["coordinator", "admin", "verifier"],
    purpose:
      "Makes a spreadsheet of portfolios with the columns you choose. Cells that could run as formulas in a spreadsheet are made safe.",
    fields: [
      F.many("columns", "Columns to include", [
        ["id", "Portfolio number"],
        ["registrationNo", "Registration number"],
        ["programmeId", "Programme"],
        ["state", "State"],
        ["completeness", "Share of criteria covered (%)"],
      ]),
      F.yes("includeBom", "Open correctly in Excel", {
        initial: true,
        help: "Adds a mark at the start so accented names show properly.",
      }),
    ],
    build: (v, x) => {
      const labels: Record<string, string> = {
        id: "Portfolio number",
        registrationNo: "Registration number",
        programmeId: "Programme",
        state: "State",
        completeness: "Share of criteria covered (%)",
      };
      return {
        includeBom: v.includeBom !== false,
        columns: (v.columns as string[]).map((key) => ({ key, label: labels[key] ?? key })),
        rows: portfolios(x).map((p) => ({
          id: p.id,
          registrationNo: p.registrationNo,
          programmeId: p.programmeId,
          state: p.state as string,
          completeness: completeness(x, p),
        })),
      };
    },
    summarise: (o: any) =>
      sum(
        `${n(o.rowCount, "row")} ready.`,
        "success",
        [["Cells made safe", String(o.neutralised)]],
        [{ title: "First lines", items: String(o.csv).split("\n").slice(0, 4) }],
      ),
    sample: () => ({ columns: ["id", "state"], includeBom: true }),
  },
  {
    code: "POE-REP-024",
    screen: "reports",
    group: "exports",
    title: "What this person may see in a report",
    personas: ["coordinator", "admin", "verifier", "assessor"],
    purpose:
      "Applies the viewer’s scope (their programmes, their own learners, or everything) to the portfolio list and says how many rows were hidden.",
    fields: [
      F.pick(
        "view",
        "Show rows for",
        [
          ["all", "Everything"],
          ["programmes", "The programmes I list below"],
          ["assessorOf", "Learners I assess"],
          ["verifierOf", "Learners I verify"],
        ],
        {
          help: "“Everything” works only for registrars, institution administrators, quality officers and auditors. For anyone else those rows stay hidden.",
        },
      ),
      F.lines("programmeIds", "Programmes", {
        required: false,
        help: "Only for “The programmes I list below”.",
      }),
    ],
    build: (v, x) => ({
      rows: portfolios(x).map((p) => ({
        learnerId: p.learnerId,
        programmeId: p.programmeId,
        assessorId: p.assessorId,
        portfolioId: p.id,
        state: p.state as string,
      })),
      scope: {
        all: v.view === "all",
        programmeIds: v.view === "programmes" ? (v.programmeIds ?? []) : undefined,
        assessorOf: v.view === "assessorOf",
        verifierOf: v.view === "verifierOf",
      },
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.rows.length, "row")} visible, ${o.hidden} hidden.`,
        o.hidden ? "neutral" : "success",
      ),
    sample: () => ({ view: "all" }),
  },
  {
    code: "POE-REP-026",
    screen: "reports",
    group: "exports",
    title: "Choose a date range for a report",
    personas: ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Turns a quick choice (last 30 days, this month) or two dates into a clear range and refuses ranges that are backwards or too long.",
    fields: [
      F.pick(
        "preset",
        "Quick choice",
        [
          ["last_7_days", "Last 7 days"],
          ["last_30_days", "Last 30 days"],
          ["this_month", "This month"],
          ["last_month", "Last month"],
          ["this_year", "This year"],
        ],
        { required: false },
      ),
      F.date("from", "Or from this date", { required: false }),
      F.date("to", "Until", { required: false }),
      F.num("maxSpanDays", "Longest range allowed (days)", {
        required: false,
        min: 1,
        max: 3650,
        initial: 366,
      }),
    ],
    build: (v, x) => ({
      preset: v.preset || undefined,
      from: v.from || undefined,
      to: v.to || undefined,
      asOf: x.today,
      maxSpanDays: v.maxSpanDays,
    }),
    summarise: (o: any) => sum(`From ${o.from} to ${o.to} (${n(o.days, "day")}).`, "success"),
    sample: () => ({ preset: "last_30_days", maxSpanDays: 366 }),
  },
  {
    code: "POE-REP-028",
    screen: "reports",
    group: "exports",
    title: "Record that a report was run",
    personas: ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Writes an audit entry for a report: who ran it, with what settings, how many rows, whether it includes provisional results and who got it.",
    fields: [
      F.text("reportCode", "Report"),
      F.rows("parameters", "Settings used", [F.text("name", "Setting"), F.text("value", "Value")], {
        required: false,
      }),
      F.num("rowCount", "Rows in the report", { min: 0 }),
      F.yes("includesProvisional", "It includes results that are not final"),
      F.yes("official", "It is an official record"),
      F.lines("recipients", "Who received it", { required: false }),
    ],
    build: (v) => ({
      reportCode: v.reportCode,
      parameters: Object.fromEntries((v.parameters ?? []).map((p: any) => [p.name, p.value])),
      rowCount: v.rowCount,
      includesProvisional: !!v.includesProvisional,
      official: !!v.official,
      recipients: v.recipients ?? [],
    }),
    summarise: (o: any) =>
      sum(`Recorded for ${o.entry.reportCode} at ${o.entry.at}.`, "success", [
        ["Rows", String(o.entry.rowCount)],
        ["Settings fingerprint", o.entry.parametersSha256],
      ]),
    sample: () => ({
      reportCode: "REP-006",
      rowCount: 12,
      includesProvisional: false,
      official: false,
    }),
  },

  /* ------------------------------------------------------------------ audit trail */
  {
    code: "POE-AUD-006",
    screen: "records",
    group: "data",
    title: "Record a change to evidence details",
    personas: ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Compares the old and new values of an evidence item’s details and records each field that changed, with who changed it and when.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.rows("changes", "Fields that changed", [
        F.text("field", "Field"),
        F.text("before", "Before", { required: false }),
        F.text("after", "After", { required: false }),
      ]),
      F.lines("ignore", "Fields to ignore", {
        required: false,
        help: "For example automatic “last viewed” dates.",
      }),
    ],
    build: (v) => ({
      evidenceId: v.evidenceId,
      before: Object.fromEntries(v.changes.map((c: any) => [c.field, c.before ?? ""])),
      after: Object.fromEntries(v.changes.map((c: any) => [c.field, c.after ?? ""])),
      ignore: v.ignore ?? [],
    }),
    summarise: (o: any) =>
      sum(
        o.changedFields.length
          ? `${n(o.changedFields.length, "field")} changed.`
          : "Nothing changed.",
        "neutral",
        o.entries.map(
          (e: any) =>
            [e.field, `${String(e.from ?? "(empty)")} → ${String(e.to ?? "(empty)")}`] as [
              string,
              string,
            ],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      changes: [{ field: "title", before: "Photo 1", after: "Photo of finished joint" }],
    }),
  },
  {
    code: "POE-AUD-007",
    screen: "records",
    group: "data",
    title: "Record links added to or removed from evidence",
    personas: ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Compares which criteria an evidence item was linked to before and after, records each addition and removal, and says if an approval is needed.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.criteria({
        id: "beforeIds",
        label: "Linked before",
        dependsOn: "portfolioId",
        required: false,
      }),
      F.criteria({
        id: "afterIds",
        label: "Linked after",
        dependsOn: "portfolioId",
        required: false,
      }),
      F.text("reason", "Why", { required: false }),
      F.staff({ id: "approvedBy", label: "Approved by", required: false }),
    ],
    build: (v, x) => ({
      evidenceId: v.evidenceId,
      before: v.beforeIds ?? [],
      after: v.afterIds ?? [],
      reason: v.reason || undefined,
      approvedBy: v.approvedBy || undefined,
      evidenceStatus: x.evidence(v.evidenceId).status as string,
    }),
    summarise: (o: any, v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      return sum(
        o.entries.length ? `${n(o.entries.length, "change")} recorded.` : "No links changed.",
        o.requiresApproval ? "warning" : "neutral",
        o.entries.map(
          (e: any) => [code.get(e.criterionId) ?? e.criterionId, e.change] as [string, string],
        ),
        o.requiresApproval
          ? [
              {
                title: "Note",
                items: ["This item has been submitted, so the change needs an approver."],
              },
            ]
          : undefined,
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      beforeIds: [],
      afterIds: s.criteria.slice(0, 1),
      reason: "Added the missing link",
    }),
  },
  {
    code: "POE-AUD-012",
    screen: "records",
    group: "data",
    title: "Has stored evidence been altered?",
    personas: ["admin", "verifier"],
    purpose:
      "Compares the fingerprints recorded when each evidence file arrived with those found now, and lists files that changed, went missing or were never recorded.",
    fields: [
      F.portfolio(),
      F.rows("observed", "Fingerprints found now", [
        F.evidence(),
        F.text("sha256", "Fingerprint of the file now", {
          required: false,
          help: "Leave empty if the file cannot be found.",
        }),
      ]),
    ],
    build: (v, x) => {
      const ev = x.evidenceOf(v.portfolioId);
      return {
        recorded: ev.map((e) => ({
          evidenceId: e.id,
          versionNo: e.version ?? 1,
          sha256: e.sha256,
        })),
        observed: v.observed.map((o: any) => {
          const e = x.evidence(o.evidenceId);
          return {
            evidenceId: e.id,
            versionNo: e.version ?? 1,
            sha256: o.sha256 ? o.sha256 : null,
          };
        }),
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.tampered.length && !o.missingFiles.length,
        `${o.intact} files intact.`,
        "Some files need attention. This is a flag for a person to look at, not a finding of misconduct.",
        [["Intact", String(o.intact)]],
        [
          ...(list(
            "Fingerprint differs",
            o.tampered.map((t: any) => `${t.evidenceId} v${t.versionNo}`),
          ) ?? []),
          ...(list(
            "File missing",
            o.missingFiles.map((t: any) => `${t.evidenceId} v${t.versionNo}`),
          ) ?? []),
          ...(list(
            "Not recorded",
            o.unrecorded.map((t: any) => `${t.evidenceId} v${t.versionNo}`),
          ) ?? []),
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      observed: [{ evidenceId: s.evidence, sha256: "" }],
    }),
  },
  {
    code: "POE-AUD-014",
    screen: "records",
    group: "data",
    title: "Decisions that can be traced to evidence",
    personas: ["admin", "verifier"],
    purpose:
      "Checks that every decision in a portfolio points to evidence that still exists and was not withdrawn, and shows what share of decisions can be traced.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      decisions: x
        .decisions(v.portfolioId)
        .map((d: any) => ({ id: d.id, evidenceIds: d.evidenceIds ?? [], status: d.status })),
      evidence: x
        .evidenceOf(v.portfolioId)
        .map((e) => ({ id: e.id, status: e.status as string, sha256: e.sha256 })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.problems.length,
        `${o.traceablePct}% of decisions can be traced to evidence.`,
        `${n(o.problems.length, "trace problem")} found.`,
        undefined,
        [
          ...(list(
            "Problems",
            o.problems.map(
              (p: any) => `${p.decisionId}: ${p.issue}${p.evidenceId ? ` (${p.evidenceId})` : ""}`,
            ),
          ) ?? []),
          ...(list("Decisions with no evidence", o.orphanedDecisions) ?? []),
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-AUD-016",
    screen: "records",
    group: "data",
    title: "Record the disposal of records",
    personas: ["admin"],
    purpose:
      "Records a disposal of records at the end of their retention period. It refuses records under a legal hold and disposals nobody has approved.",
    fields: [
      F.text("recordClass", "Kind of records"),
      F.lines("recordIds", "Records being disposed of"),
      F.date("retentionEndedOn", "Retention period ended on"),
      F.text("approvedBy", "Approved by"),
      F.pick("method", "How", [
        ["secure_delete", "Securely deleted"],
        ["anonymise", "Made anonymous"],
        ["transfer_to_archive", "Moved to the archive"],
      ]),
      F.lines("legalHoldIds", "Legal holds that apply", { required: false }),
    ],
    build: (v, x) => ({
      asOf: x.today,
      disposal: {
        recordClass: v.recordClass,
        recordIds: v.recordIds,
        retentionEndedOn: v.retentionEndedOn,
        approvedBy: v.approvedBy,
        method: v.method,
        legalHoldIds: v.legalHoldIds ?? [],
      },
    }),
    summarise: (o: any) =>
      sum(`Disposal of ${n(o.entry.count, "record")} recorded.`, "success", [
        ["Method", o.entry.method.replace(/_/g, " ")],
        ["Approved by", o.entry.approvedBy],
        ["List fingerprint", o.entry.idsSha256],
      ]),
    sample: (s) => ({
      recordClass: "Withdrawn evidence",
      recordIds: ["EV-1", "EV-2"],
      retentionEndedOn: s.inDays(-30),
      approvedBy: "Registrar",
      method: "secure_delete",
    }),
  },
  {
    code: "POE-AUD-019",
    screen: "records",
    group: "data",
    title: "Check an exported package",
    personas: ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose:
      "Compares the files in a package with its manifest. It lists files that differ, are missing or are extra, and checks the manifest’s own fingerprint.",
    fields: [
      F.text("manifestSha256", "Manifest fingerprint", {
        required: false,
        help: "From the export record. Leave empty to skip this check.",
      }),
      F.rows("manifest", "Files the manifest lists", [
        F.text("path", "File"),
        F.text("sha256", "Fingerprint"),
      ]),
      F.rows("files", "Files you received", [
        F.text("path", "File"),
        F.text("sha256", "Fingerprint"),
      ]),
    ],
    build: (v) => ({
      manifestSha256: v.manifestSha256 || undefined,
      manifest: { items: v.manifest.map((m: any) => ({ path: m.path, sha256: m.sha256 })) },
      files: v.files.map((f: any) => ({ path: f.path, sha256: f.sha256 })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "Every file matches the manifest.",
        "The package does not match its manifest.",
        o.manifestHashOk == null
          ? undefined
          : [["Manifest fingerprint", o.manifestHashOk ? "Matches" : "Does not match"]],
        [
          ...(list("Different", o.mismatched) ?? []),
          ...(list("Missing", o.missing) ?? []),
          ...(list("Not in the manifest", o.unexpected) ?? []),
        ],
      ),
    sample: () => ({
      manifest: [{ path: "evidence/photo1.jpg", sha256: "a".repeat(64) }],
      files: [{ path: "evidence/photo1.jpg", sha256: "a".repeat(64) }],
    }),
  },
];

void dayMs;
