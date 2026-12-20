import { F4B, type LogDoc, type PlacementDoc } from "../f4b/store";
import * as F from "./fields";
import { days } from "./helpers";
import { sum, type Feature, type X } from "./kit";

/* Workplace learning: placements, supervisors, work records, visits and sign-offs. */

const LEARNER_STAFF = ["learner", "trainer", "assessor", "coordinator"] as const;
const SUPERVISOR = ["trainer"] as const; // workplace supervisors and employer representatives use the trainer role family

const placementDoc = (x: X, id: string): PlacementDoc => {
  const p = x.c.app.store.get<PlacementDoc>(F4B.placement, id);
  if (!p) throw new Error("That placement was not found");
  return p;
};
const placementRecord = (p: PlacementDoc, today: string) => ({
  id: p.id,
  learnerId: p.learnerId,
  employerId: p.employerId,
  start: p.start,
  end: p.end,
  status: (p.end < today ? "completed" : p.start > today ? "planned" : "active") as
    | "planned"
    | "active"
    | "completed",
});
const logsOf = (x: X, learnerId: string): LogDoc[] =>
  x.c.app.store.list<LogDoc>(F4B.log, (l) => l.learnerId === learnerId).map((r) => r.doc);

export const SPECS_D2: Feature[] = [
  {
    code: "POE-WORK-001",
    screen: "workplace",
    group: "learner",
    title: "Link evidence to my placement",
    personas: [...LEARNER_STAFF],
    purpose:
      "The evidence must be yours, collected during the placement, and the placement must not have been terminated.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.placement(),
      F.num("graceDays", "Days of grace either side", {
        required: false,
        min: 0,
        max: 14,
        initial: 2,
      }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        evidence: { id: e.id, learnerId: e.learnerId, collectedAt: e.collectedAt },
        placement: placementRecord(placementDoc(x, v.placementId), x.today),
        graceDays: v.graceDays,
      };
    },
    save: (o, v, x) => {
      if (o.linkable)
        x.putRec("placement-link", v.evidenceId, {
          evidenceId: v.evidenceId,
          placementId: v.placementId,
        });
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      placementId: "__placement__",
      graceDays: 2,
    }),
    expect: "refuse",
  },
  {
    code: "POE-WORK-002",
    screen: "workplace",
    group: "assessor",
    title: "Was the employer approved on the day?",
    personas: ["trainer", "assessor", "coordinator", "learner"],
    purpose:
      "The employer was approved, not suspended and in scope for the qualification on the day the work was done.",
    fields: [
      F.text("employerId", "Employer"),
      F.yes("approved", "Approved"),
      F.text("approvalRef", "Approval reference", { required: false }),
      F.date("approvedFrom", "Approved from", { required: false }),
      F.date("approvedTo", "Approved until", { required: false }),
      F.date("suspendedOn", "Suspended on", { required: false }),
      F.lines("scope", "Qualifications in scope"),
      F.date("evidenceDate", "Date of the work"),
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
    ],
    build: (v) => ({
      employer: {
        employerId: v.employerId,
        approved: !!v.approved,
        approvalRef: v.approvalRef,
        approvedFrom: v.approvedFrom,
        approvedTo: v.approvedTo,
        suspendedOn: v.suspendedOn,
        scopeQualificationIds: v.scope,
      },
      evidenceDate: v.evidenceDate,
      qualificationId: v.qualificationId,
    }),
    sample: (s) => ({
      employerId: "EMP1",
      approved: true,
      approvalRef: "AP-1",
      approvedFrom: s.inDays(-300),
      scope: ["Q1"],
      evidenceDate: s.inDays(-10),
      qualificationId: "Q1",
    }),
  },
  {
    code: "POE-WORK-004",
    screen: "workplace",
    group: "learner",
    title: "Workplace supervisor details",
    personas: ["learner", "coordinator", "trainer"],
    purpose:
      "Name, title, employer and contact for the person who supervises you, checked against the approved employer.",
    fields: [
      F.text("name", "Supervisor’s name"),
      F.text("title", "Job title"),
      F.text("employerId", "Employer"),
      F.text("email", "Email", { required: false }),
      F.text("phone", "Phone", { required: false }),
      F.num("yearsInRole", "Years in the role", { required: false, min: 0, max: 60 }),
      F.text("qualificationsSummary", "Qualifications", { required: false }),
      F.yes("employerApproved", "The employer is approved"),
      F.text("approvalRef", "Approval reference", { required: false }),
    ],
    build: (v) => ({
      supervisor: {
        name: v.name,
        title: v.title,
        employerId: v.employerId,
        email: v.email,
        phone: v.phone,
        yearsInRole: v.yearsInRole,
        qualificationsSummary: v.qualificationsSummary,
      },
      employer: { id: v.employerId, approved: !!v.employerApproved, approvalRef: v.approvalRef },
    }),
    sample: () => ({
      name: "J. Otieno",
      title: "Workshop manager",
      employerId: "EMP1",
      email: "jo@example.test",
      yearsInRole: 8,
      employerApproved: true,
      approvalRef: "AP-1",
    }),
  },
  {
    code: "POE-WORK-005",
    screen: "workplace",
    group: "supervisor",
    title: "Is the supervisor authorised for this?",
    personas: ["learner", "trainer", "assessor", "coordinator"],
    purpose:
      "The authorisation must cover the scope needed, the placement and the date, and not be revoked.",
    fields: [
      F.text("supervisorId", "Supervisor"),
      F.placement(),
      F.text("authorisedBy", "Authorised by"),
      F.date("authorisedOn", "Authorised on"),
      F.date("validFrom", "Valid from"),
      F.date("validTo", "Valid until", { required: false }),
      F.lines("scope", "Scope covered"),
      F.date("revokedOn", "Revoked on", { required: false }),
      F.text("scopeNeeded", "Scope needed"),
      F.date("onDate", "Date of the action"),
    ],
    build: (v) => ({
      authorisation: {
        supervisorId: v.supervisorId,
        placementId: v.placementId,
        authorisedBy: v.authorisedBy,
        authorisedOn: v.authorisedOn,
        validFrom: v.validFrom,
        validTo: v.validTo,
        scope: v.scope,
        revokedOn: v.revokedOn,
      },
      action: { onDate: v.onDate, scopeNeeded: v.scopeNeeded, placementId: v.placementId },
    }),
    sample: (s) => ({
      supervisorId: "S1",
      placementId: "__placement__",
      authorisedBy: "C1",
      authorisedOn: s.inDays(-60),
      validFrom: s.inDays(-60),
      scope: ["confirm_logs"],
      scopeNeeded: "confirm_logs",
      onDate: s.today,
    }),
  },
  {
    code: "POE-WORK-007",
    screen: "workplace",
    group: "learner",
    title: "Check my work log",
    personas: ["learner", "trainer"],
    purpose:
      "Totals, hours the supervisor has not signed, days outside the placement or over the daily limit, and hours per week.",
    fields: [
      F.learner({ required: false, help: "Leave empty for yourself" }),
      F.placement(),
      F.num("maxHoursPerDay", "Most hours in a day", {
        required: false,
        min: 1,
        max: 16,
        initial: 10,
      }),
    ],
    build: (v, x) => {
      const p = placementDoc(x, v.placementId);
      return {
        logs: logsOf(x, v.learnerId ?? p.learnerId).map((l) => ({
          date: l.date,
          hours: l.hours,
          supervisorSigned: !!l.signedOn,
          tasks: l.taskCodes,
        })),
        placement: { start: p.start, end: p.end },
        maxHoursPerDay: v.maxHoursPerDay,
      };
    },
    summarise: (o) =>
      sum(
        `${o.totalHours} hours logged, ${o.signedHours} signed.`,
        o.invalid.length || o.unsignedDates.length ? "warning" : "success",
        Object.entries(o.weeklyHours).map(([w, h]) => [w, String(h)] as [string, string]),
        [
          ...(o.unsignedDates.length ? [{ title: "Not yet signed", items: o.unsignedDates }] : []),
          ...(o.invalid.length
            ? [{ title: "Problems", items: o.invalid.map((i: any) => `${i.date}: ${i.problem}`) }]
            : []),
        ],
      ),
    sample: (s) => ({ placementId: "__placement__", maxHoursPerDay: 10, learnerId: s.learner }),
    expect: "refuse",
  },
  {
    code: "POE-WORK-009",
    screen: "workplace",
    group: "supervisor",
    title: "Structured supervisor feedback",
    personas: [...SUPERVISOR],
    purpose:
      "A rating of 2 or less needs a comment. It supports the assessor’s view; it does not decide competence.",
    fields: [
      F.date("periodFrom", "Period from"),
      F.date("periodTo", "Period to"),
      F.lines("requiredAreas", "Areas you must rate"),
      F.area("overallComment", "Overall comment", { min: 30 }),
      F.rows("areas", "Ratings", [
        F.text("area", "Area"),
        F.num("rating", "Rating (1–5)", { min: 1, max: 5 }),
        F.text("comment", "Comment", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      supervisorId: x.actorId,
      areas: v.areas,
      overallComment: v.overallComment,
      periodFrom: v.periodFrom,
      periodTo: v.periodTo,
      requiredAreas: v.requiredAreas,
    }),
    sample: (s) => ({
      periodFrom: s.inDays(-30),
      periodTo: s.today,
      requiredAreas: ["Safety"],
      overallComment:
        "Amina has been reliable, careful with tools and keeps her bench tidy throughout the month.",
      areas: [
        { area: "Safety", rating: 5 },
        { area: "Accuracy", rating: 4 },
      ],
    }),
  },
  {
    code: "POE-WORK-010",
    screen: "workplace",
    group: "supervisor",
    title: "Employer statement of what the learner did",
    personas: [...SUPERVISOR],
    purpose:
      "The period must sit inside the placement. Team work needs a statement of the learner’s own part.",
    fields: [
      F.learner(),
      F.text("employerId", "Employer"),
      F.text("roleDescription", "Learner’s role"),
      F.date("periodFrom", "From"),
      F.date("periodTo", "Period to"),
      F.lines("tasksPerformed", "Tasks"),
      F.pick("supervisionLevel", "Supervision", ["direct", "indirect", "independent"]),
      F.yes("individualWork", "Done individually"),
      F.num("teamSize", "Team size", { required: false, min: 2, max: 50 }),
      F.date("signedOn", "Signed on", { required: false }),
      F.date("placementStart", "Placement starts"),
      F.date("placementEnd", "Placement ends"),
    ],
    build: (v, x) => ({
      statement: {
        employerRepId: x.actorId,
        employerId: v.employerId,
        learnerId: v.learnerId,
        roleDescription: v.roleDescription,
        periodFrom: v.periodFrom,
        periodTo: v.periodTo,
        tasksPerformed: v.tasksPerformed,
        supervisionLevel: v.supervisionLevel,
        individualWork: !!v.individualWork,
        teamSize: v.teamSize,
        signedOn: v.signedOn,
      },
      placement: {
        learnerId: v.learnerId,
        employerId: v.employerId,
        start: v.placementStart,
        end: v.placementEnd,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      employerId: "EMP1",
      roleDescription: "Trainee carpenter",
      periodFrom: s.inDays(-20),
      periodTo: s.inDays(-2),
      tasksPerformed: ["Cut boards", "Assembled frames"],
      supervisionLevel: "direct",
      individualWork: true,
      signedOn: s.inDays(-1),
      placementStart: s.inDays(-40),
      placementEnd: s.inDays(40),
    }),
  },
  {
    code: "POE-WORK-012",
    screen: "workplace",
    group: "assessor",
    title: "Confidential employer evidence",
    personas: ["assessor", "coordinator", "verifier", "admin"],
    purpose:
      "Confidential items need written consent; personal or commercial content must be redacted before export; viewing is limited.",
    fields: [
      F.text("id", "Evidence id"),
      F.pick("classification", "Classification", ["public", "internal", "employer_confidential"]),
      F.text("employerConsentRef", "Consent reference", { required: false }),
      F.yes("redactionApplied", "Redaction applied"),
      F.yes("containsPersonalData", "Contains personal data"),
      F.yes("containsCommercialTerms", "Contains commercial terms"),
      F.many(
        "allowedRoles",
        "Roles the employer allows",
        ["internal_assessor", "internal_verifier", "external_verifier", "qa_officer"],
        { required: false },
      ),
    ],
    build: (v) => ({
      evidence: {
        id: v.id,
        classification: v.classification,
        employerConsentRef: v.employerConsentRef,
        redactionApplied: !!v.redactionApplied,
        containsPersonalData: !!v.containsPersonalData,
        containsCommercialTerms: !!v.containsCommercialTerms,
      },
      viewerRolesAllowedByEmployer: v.allowedRoles ?? [],
    }),
    sample: () => ({ id: "E1", classification: "public", allowedRoles: ["internal_assessor"] }),
  },
  {
    code: "POE-WORK-013",
    screen: "workplace",
    group: "supervisor",
    title: "Redact sensitive terms",
    personas: [...SUPERVISOR, "assessor", "admin"],
    purpose:
      "Blanks out client names, prices or other terms before evidence is shared. The approval is recorded; the original is untouched.",
    fields: [
      F.area("text", "Text"),
      F.lines("terms", "Terms to blank out"),
      F.text("approvedBy", "Approved by", { required: false }),
      F.text("mask", "Replace with", { required: false, initial: "[removed]" }),
    ],
    build: (v) => ({ text: v.text, terms: v.terms, approvedBy: v.approvedBy, mask: v.mask }),
    summarise: (o) =>
      sum(
        `${o.replacements} replacement(s) made.`,
        "success",
        [["Approved by", o.record.approvedBy]],
        [{ title: "Result", items: String(o.redacted).split("\n").slice(0, 8) }],
      ),
    sample: () => ({
      text: "Quote for Mwangi Hardware: KES 45,000",
      terms: ["Mwangi Hardware", "45,000"],
      approvedBy: "S1",
    }),
  },
  {
    code: "POE-WORK-014",
    screen: "workplace",
    group: "assessor",
    title: "Plan workplace visits",
    personas: ["coordinator", "assessor"],
    purpose:
      "Every placement gets enough visits, close enough in time, and no assessor is in two places at once.",
    fields: [
      F.num("minVisitsPerPlacement", "Visits per placement", {
        required: false,
        min: 1,
        max: 10,
        initial: 2,
      }),
      F.num("intervalMaxDays", "Longest gap between visits (days)", {
        required: false,
        min: 7,
        max: 120,
        initial: 45,
      }),
      F.rows("visits", "Visits", [
        F.text("id", "Visit"),
        F.assessor(),
        F.text("employerId", "Employer", { initial: "EMP1" }),
        F.date("date", "Date"),
        F.text("startTime", "Start (HH:MM)", { initial: "09:00" }),
        F.num("durationMin", "Minutes", { min: 15, max: 480, initial: 60 }),
        F.learner({ id: "learnerIds", label: "Learners", multi: true }),
      ]),
    ],
    build: (v, x) => ({
      visits: v.visits,
      placements: x.c.app.store.list<PlacementDoc>(F4B.placement).map((r) => ({
        learnerId: r.doc.learnerId,
        employerId: r.doc.employerId,
        start: r.doc.start,
        end: r.doc.end,
      })),
      minVisitsPerPlacement: v.minVisitsPerPlacement,
      intervalMaxDays: v.intervalMaxDays,
    }),
    sample: (s) => ({
      visits: [
        {
          id: "V1",
          assessorId: s.assessor,
          employerId: "EMP1",
          date: s.inDays(7),
          startTime: "09:00",
          durationMin: 60,
          learnerIds: [s.learner],
        },
      ],
    }),
  },
  {
    code: "POE-WORK-015",
    screen: "workplace",
    group: "assessor",
    title: "Workplace visit report",
    personas: ["assessor", "trainer", "coordinator"],
    purpose:
      "Who was seen, whether the supervisor was there, findings, and actions with owners and dates. Reports should be filed promptly.",
    fields: [
      F.date("visitDate", "Visit date"),
      F.learner({ id: "learnerIds", label: "Learners seen", multi: true }),
      F.yes("supervisorPresent", "The supervisor was present"),
      F.area("summary", "Summary", { min: 20 }),
      F.lines("findings", "Findings", { required: false }),
      F.rows(
        "actions",
        "Actions",
        [
          F.text("description", "Action"),
          F.text("ownerId", "Owner"),
          F.date("dueOn", "Due"),
          F.date("doneOn", "Done on", { required: false }),
        ],
        { required: false },
      ),
      F.num("reportWithinDays", "Report due within (days)", { min: 1, max: 30, initial: 5 }),
      F.num("visitIntervalDays", "Next visit within (days)", { min: 7, max: 120, initial: 30 }),
    ],
    build: (v, x) => ({
      report: {
        visitDate: v.visitDate,
        assessorId: x.actorId,
        learnerIds: v.learnerIds,
        supervisorPresent: !!v.supervisorPresent,
        summary: v.summary,
        findings: v.findings ?? [],
        actions: (v.actions ?? []).map((a: any, i: number) => ({ id: `A${i + 1}`, ...a })),
        submittedOn: x.today,
      },
      asOf: x.today,
      reportWithinDays: v.reportWithinDays,
      visitIntervalDays: v.visitIntervalDays,
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("visit-report", `${x.actorId}:${v.visitDate}`, {
          visitDate: v.visitDate,
          openActions: o.openActions,
        });
    },
    sample: (s) => ({
      visitDate: s.inDays(-1),
      learnerIds: [s.learner],
      supervisorPresent: true,
      summary: "Observed the learner marking and cutting frames at the workshop.",
      findings: ["Safe working"],
      reportWithinDays: 5,
      visitIntervalDays: 30,
    }),
  },
  {
    code: "POE-WORK-016",
    screen: "workplace",
    group: "assessor",
    title: "Suggest criteria from workplace tasks",
    personas: ["assessor", "trainer", "learner", "coordinator"],
    purpose:
      "Which criteria workplace tasks could support, which task types have no match and which criteria still have no workplace evidence.",
    fields: [
      F.unit(),
      F.rows("evidence", "Workplace evidence", [
        F.text("id", "Id"),
        F.date("date", "Date"),
        F.lines("taskTypes", "Task types"),
        F.yes("supervisorConfirmed", "Supervisor confirmed"),
      ]),
      F.rows("map", "Task type → criteria", [
        F.text("taskType", "Task type"),
        F.criteria({ id: "criteria", label: "Criteria it can support", dependsOn: "unitId" }),
      ]),
    ],
    build: (v, x) => ({
      workplaceEvidence: v.evidence.map((e: any) => ({
        ...e,
        supervisorConfirmed: !!e.supervisorConfirmed,
      })),
      taskTypeToCriteria: Object.fromEntries(v.map.map((m: any) => [m.taskType, m.criteria])),
      unitCriterionIds: x.criteria(v.unitId).map((k) => k.id),
    }),
    sample: (s) => ({
      unitId: s.unit,
      evidence: [
        { id: "W1", date: s.inDays(-3), taskTypes: ["cutting"], supervisorConfirmed: true },
      ],
      map: [{ taskType: "cutting", criteria: s.criteria.slice(0, 1) }],
    }),
  },
  {
    code: "POE-WORK-017",
    screen: "workplace",
    group: "assessor",
    title: "Workplace sign-off",
    personas: ["assessor"],
    purpose:
      "Signing off criteria needs your authorisation for the unit, accepted evidence and, where required, supervisor confirmation.",
    fields: [
      F.learner(),
      F.unit(),
      F.criteria(),
      F.area("statement", "Statement", { min: 15 }),
      F.date("authorisedFrom", "Your authorisation starts"),
      F.evidenceMany({
        id: "evidenceAccepted",
        label: "Accepted evidence relied on",
        dependsOn: undefined,
        required: false,
      }),
      F.lines("supervisorConfirmations", "Supervisor confirmations", { required: false }),
    ],
    build: (v, x) => ({
      signOff: {
        learnerId: v.learnerId,
        unitCode: x.unit(v.unitId).code,
        criterionIds: v.criterionIds,
        statement: v.statement,
      },
      assessor: {
        id: x.actorId,
        status: "active",
        unitCodes: [x.unit(v.unitId).code],
        authorisedFrom: v.authorisedFrom,
      },
      evidenceAccepted: v.evidenceAccepted ?? [],
      supervisorConfirmationIds: v.supervisorConfirmations ?? [],
    }),
    save: (o, _v, x) => {
      x.putRec("workplace-signoff", `${o.signOff.learnerId}:${o.signOff.unitCode}`, o.signOff);
    },
    sample: (s) => ({
      learnerId: s.learner,
      unitId: s.unit,
      criterionIds: s.criteria.slice(0, 1),
      statement: "Seen working safely and accurately on site",
      authorisedFrom: s.inDays(-90),
      evidenceAccepted: [s.evidence],
      supervisorConfirmations: ["SC-1"],
    }),
  },
  {
    code: "POE-WORK-019",
    screen: "workplace",
    group: "supervisor",
    title: "Compare learner and supervisor records",
    personas: ["assessor", "coordinator", "trainer"],
    purpose: "Days one side recorded and the other did not, and days where hours or tasks differ.",
    fields: [
      F.num("hourToleranceH", "Hours may differ by", {
        required: false,
        min: 0,
        max: 4,
        initial: 0.5,
      }),
      F.rows("learner", "Learner’s log", [
        F.date("date", "Date"),
        F.num("hours", "Hours", { min: 0, max: 16 }),
        F.lines("tasks", "Tasks"),
      ]),
      F.rows("supervisor", "Supervisor’s log", [
        F.date("date", "Date"),
        F.num("hours", "Hours", { min: 0, max: 16 }),
        F.lines("tasks", "Tasks"),
      ]),
    ],
    build: (v) => ({
      learner: v.learner.map((r: any) => ({ ...r, tasks: r.tasks ?? [] })),
      supervisor: v.supervisor.map((r: any) => ({ ...r, tasks: r.tasks ?? [] })),
      hourToleranceH: v.hourToleranceH,
    }),
    sample: (s) => ({
      learner: [{ date: s.inDays(-2), hours: 8, tasks: ["cutting"] }],
      supervisor: [{ date: s.inDays(-2), hours: 6, tasks: ["cutting"] }],
    }),
  },
];
void days;
