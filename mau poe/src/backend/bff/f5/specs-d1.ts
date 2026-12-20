import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import * as F from "./fields";
import { openCount } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Verification and moderation, and appeals support. */

const VER = ["verifier", "coordinator", "admin"] as const;
const QA = ["coordinator", "admin"] as const;

const verifiers = (x: X) =>
  x.c.app.store
    .list<any>(
      C.staff,
      (s) =>
        (s.roles ?? []).some((r: string) =>
          ["internal_verifier", "external_verifier"].includes(r),
        ) && s.active !== false,
    )
    .map((r) => r.doc);

/** One sampling-population row per portfolio under review, with its assessor and the unit it covers. */
const population = (x: X) =>
  x.c.app.store
    .list<PortfolioDoc>(C.portfolio, (p) => !!p.assessorId)
    .map((r) => ({
      id: r.doc.id,
      assessorId: r.doc.assessorId as string,
      unitId: (r.doc.unitIds ?? [])[0] ?? "U1",
      programmeId: r.doc.programmeId,
      newAssessor: false,
      priorFindings: x.recs("verification-finding", (d) => d.assessorId === r.doc.assessorId)
        .length,
    }));

const attendeeRows = F.rows("attendees", "Who came", [
  F.text("id", "Person"),
  F.text("role", "Role", { initial: "internal_verifier" }),
  F.yes("present", "Present"),
]);

export const SPECS_D1: Feature[] = [
  /* ---------------------------------------------------------------- setup */
  {
    code: "POE-VER-001",
    screen: "verification",
    group: "setup",
    title: "Assign a verifier to a portfolio",
    personas: ["coordinator", "admin"],
    purpose:
      "A verifier must be independent: not the assessor, not someone who taught or assessed this learner, qualified, and within capacity.",
    fields: [F.portfolio(), F.verifier()],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const s = x.staff(v.verifierId);
      return {
        portfolio: {
          id: p.id,
          learnerId: p.learnerId,
          assessorId: p.assessorId ?? "",
          unitCodes: x
            .units()
            .filter((u) => (p.unitIds ?? []).includes(u.id))
            .map((u) => u.code),
          qualificationId: p.qualificationId,
        },
        verifier: {
          id: v.verifierId,
          status: s?.active === false ? "suspended" : "active",
          qualificationIds: [p.qualificationId],
          assessedLearnerIds: [],
          taughtLearnerIds: [],
          openCount: x.recs("verifier-assignment", (d) => d.verifierId === v.verifierId).length,
          capacity: s?.capacity ?? 10,
        },
      };
    },
    save: (o, v, x) => {
      x.putRec("verifier-assignment", v.portfolioId, {
        portfolioId: v.portfolioId,
        verifierId: o.assignment.verifierId,
        at: o.assignment.at,
      });
    },
    sample: (s) => ({ portfolioId: s.portfolio, verifierId: s.verifier }),
  },
  {
    code: "POE-VER-002",
    screen: "verification",
    group: "setup",
    title: "Is a verifier eligible?",
    personas: ["coordinator", "admin"],
    purpose:
      "Active, in scope, holds the required current qualifications and is independent of the assessor’s employer.",
    fields: [
      F.verifier(),
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
      F.num("minLevel", "Lowest level of qualification", { min: 1, max: 10, initial: 4 }),
      F.lines("requiredCodes", "Required qualification codes", { required: false }),
      F.rows("qualifications", "Verifier’s qualifications", [
        F.text("code", "Code"),
        F.num("level", "Level", { min: 1, max: 10 }),
        F.date("issuedOn", "Issued"),
        F.date("expiresOn", "Expires", { required: false }),
      ]),
      F.lines("employers", "Verifier’s employers", { required: false }),
      F.lines("assessorEmployers", "Assessor’s employers", { required: false }),
    ],
    build: (v, x) => ({
      verifier: {
        id: v.verifierId,
        active: x.staff(v.verifierId)?.active !== false,
        qualifications: v.qualifications,
        qualificationIdsInScope: [v.qualificationId],
        employerIds: v.employers ?? [],
      },
      requirement: {
        qualificationId: v.qualificationId,
        minLevel: v.minLevel,
        requiredCodes: v.requiredCodes ?? [],
      },
      assessorEmployerIds: v.assessorEmployers ?? [],
      asOf: x.today,
      warnWithinDays: 60,
    }),
    sample: (s) => ({
      verifierId: s.verifier,
      qualificationId: "Q1",
      minLevel: 4,
      qualifications: [{ code: "IV-1", level: 5, issuedOn: s.inDays(-500) }],
    }),
  },
  {
    code: "POE-VER-003",
    screen: "verification",
    group: "setup",
    title: "Plan verification for a period",
    personas: [...VER],
    purpose:
      "Every assessor has a verifier, the base sampling rate is sensible and milestones fall inside the period.",
    fields: [
      F.date("from", "From"),
      F.date("to", "Period to"),
      F.verifier({ id: "verifierIds", label: "Verifiers", multi: true }),
      F.assessor({ id: "assessorIds", label: "Assessors", multi: true }),
      F.unit({ id: "units", label: "Units", multi: true }),
      F.num("baseRatePct", "Base sampling rate (%)", { min: 1, max: 100, initial: 20 }),
      F.num("minPerAssessor", "At least per assessor", { min: 1, max: 20, initial: 2 }),
      F.rows("milestones", "Milestones", [F.text("name", "Name"), F.date("on", "Date")], {
        required: false,
      }),
    ],
    build: (v) => ({
      plan: {
        period: { from: v.from, to: v.to },
        verifierIds: v.verifierIds,
        assessorIds: v.assessorIds,
        units: v.units,
        baseRatePct: v.baseRatePct,
        minPerAssessor: v.minPerAssessor,
        milestones: v.milestones ?? [],
      },
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("verification-plan", `${v.from}:${v.to}`, {
          from: v.from,
          to: v.to,
          baseRatePct: v.baseRatePct,
        });
    },
    sample: (s) => ({
      from: s.today,
      to: s.inDays(90),
      verifierIds: [s.verifier],
      assessorIds: [s.assessor],
      units: [s.unit],
      baseRatePct: 20,
      minPerAssessor: 1,
    }),
  },
  /* ---------------------------------------------------------------- sampling */
  {
    code: "POE-VER-004",
    screen: "verification",
    group: "sampling",
    title: "Draw a sample of portfolios",
    personas: [...VER],
    purpose:
      "Stratified across assessors and units, seeded so the draw can be repeated and audited. New assessors and earlier findings raise the rate.",
    fields: [
      F.num("baseRatePct", "Base rate (%)", { min: 1, max: 100, initial: 25 }),
      F.num("minPerAssessor", "At least per assessor", { min: 1, max: 20, initial: 1 }),
      F.text("seed", "Seed", { initial: "term-1" }),
      F.num("boostNewAssessorPct", "Extra for new assessors (%)", {
        required: false,
        min: 0,
        max: 100,
        initial: 20,
      }),
    ],
    build: (v, x) => ({
      population: population(x),
      baseRatePct: v.baseRatePct,
      minPerAssessor: v.minPerAssessor,
      seed: v.seed,
      boostNewAssessorPct: v.boostNewAssessorPct,
    }),
    save: (o, v, x) => {
      x.putRec("verification-sample", v.seed, {
        seed: v.seed,
        sample: o.sample,
        at: x.now.toISOString(),
      });
    },
    summarise: (o) =>
      sum(`${o.sample.length} portfolio(s) sampled.`, "success", undefined, [
        { title: "Sampled", items: o.sample },
        { title: "Why", items: [o.rationale] },
      ]),
    sample: () => ({ baseRatePct: 50, minPerAssessor: 1, seed: "test-1" }),
  },
  {
    code: "POE-VER-006",
    screen: "verification",
    group: "sampling",
    title: "Pick evidence inside a sampled portfolio",
    personas: ["verifier", "admin"],
    purpose:
      "At least one item per unit, favouring accepted items, workplace and simulated evidence.",
    fields: [
      F.portfolio(),
      F.num("perUnitMin", "At least per unit", { min: 1, max: 10, initial: 1 }),
      F.num("extraPct", "Extra items (%)", { min: 0, max: 100, initial: 10 }),
      F.text("seed", "Seed", { initial: "term-1" }),
    ],
    build: (v, x) => ({
      evidence: x.evidenceOf(v.portfolioId).map((e) => ({
        id: e.id,
        unitId: x.criteria().find((k) => (e.criterionIds ?? []).includes(k.id))?.unitId ?? "U1",
        status: e.status,
        source: e.source ?? "learner",
        simulated: e.source === "vbl",
      })),
      perUnitMin: v.perUnitMin,
      extraPct: v.extraPct,
      seed: v.seed,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, perUnitMin: 1, extraPct: 10, seed: "test-1" }),
  },
  {
    code: "POE-VER-007",
    screen: "verification",
    group: "sampling",
    title: "Does the sample cover everyone?",
    personas: [...VER],
    purpose:
      "Every assessor and unit reaches the minimum, with the fewest extra portfolios suggested to close any gap.",
    fields: [
      F.portfolio({ id: "sample", label: "Sampled portfolios", multi: true }),
      F.num("minPerAssessor", "At least per assessor", { min: 1, max: 20, initial: 1 }),
      F.num("minPerUnit", "At least per unit", { min: 1, max: 20, initial: 1 }),
    ],
    build: (v, x) => ({
      sample: v.sample,
      pool: x.c.app.store
        .list<PortfolioDoc>(C.portfolio, (p) => !!p.assessorId)
        .map((r) => ({
          id: r.doc.id,
          assessorId: r.doc.assessorId as string,
          unitCodes: x
            .units()
            .filter((u) => (r.doc.unitIds ?? []).includes(u.id))
            .map((u) => u.code),
        })),
      minPerAssessor: v.minPerAssessor,
      minPerUnit: v.minPerUnit,
    }),
    sample: (s) => ({ sample: [s.portfolio], minPerAssessor: 1, minPerUnit: 1 }),
  },
  {
    code: "POE-VER-008",
    screen: "verification",
    group: "sampling",
    title: "Verification criteria and methods",
    personas: ["verifier", "admin"],
    purpose:
      "What you will test (authenticity, validity, currency, sufficiency, consistency), how, and what evidence that needs.",
    fields: [
      F.text("versionLabel", "Version", { initial: "1" }),
      F.text("approvedBy", "Approved by", { required: false }),
      F.rows("criteria", "Criteria", [
        F.text("text", "What is tested"),
        F.pick("dimension", "Dimension", [
          "authenticity",
          "validity",
          "currency",
          "sufficiency",
          "consistency",
        ]),
        F.pick("method", "Method", [
          "inspect_original",
          "interview",
          "cross_check",
          "recalculate",
          "compare_assessors",
        ]),
        F.text("evidenceNeeded", "Evidence needed"),
      ]),
    ],
    build: (v) => ({
      criteria: v.criteria.map((c: any, i: number) => ({ id: `VC${i + 1}`, ...c })),
      versionLabel: v.versionLabel,
      approvedBy: v.approvedBy,
    }),
    sample: () => ({
      versionLabel: "1",
      criteria: [
        {
          text: "Work is the learner’s own",
          dimension: "authenticity",
          method: "interview",
          evidenceNeeded: "Interview notes",
        },
      ],
    }),
  },
  {
    code: "POE-VER-010",
    screen: "verification",
    group: "sampling",
    title: "Is an assessor too lenient or too strict?",
    personas: ["verifier", "admin"],
    purpose:
      "Compares each assessor’s share of “competent” decisions with the whole cohort and flags large differences. A flag is a question, not a finding.",
    fields: [
      F.num("minDecisions", "Fewest decisions to compare", { min: 2, max: 50, initial: 3 }),
      F.num("zThreshold", "How different counts as flagged", { min: 1, max: 4, initial: 2 }),
    ],
    build: (v, x) => ({
      decisions: x.c.app.store
        .list<any>(C.decision, (d) => d.status !== "recommended")
        .map((r) => ({
          assessorId: r.doc.decidedBy,
          competent: ["competent", "c"].includes(r.doc.outcome),
        })),
      minDecisions: v.minDecisions,
      zThreshold: v.zThreshold,
    }),
    summarise: (o) =>
      sum(
        `Cohort: ${o.cohortCompetentPct}% competent.`,
        o.assessors.some((a: any) => a.flag) ? "warning" : "success",
        o.assessors.map(
          (a: any) =>
            [a.assessorId, `${a.competentPct}% of ${a.n}${a.flag ? ` · ${a.flag}` : ""}`] as [
              string,
              string,
            ],
        ),
      ),
    sample: () => ({ minDecisions: 3, zThreshold: 2 }),
  },
  /* ---------------------------------------------------------------- moderation */
  {
    code: "POE-VER-016",
    screen: "verification",
    group: "moderation",
    title: "Record a standardisation meeting",
    personas: [...VER],
    purpose: "Quorum, who was there, what was decided and who owns each action.",
    fields: [
      F.date("heldOn", "Held on"),
      F.text("chairId", "Chair"),
      F.text("minutesBy", "Minutes by"),
      F.num("quorum", "Quorum", { min: 1, max: 30, initial: 3 }),
      F.lines("agenda", "Agenda"),
      F.lines("invited", "Invited"),
      attendeeRows,
      F.many(
        "requiredRoles",
        "Roles that must be present",
        ["internal_verifier", "internal_assessor", "programme_coordinator"],
        { required: false },
      ),
      F.rows("items", "Decisions", [
        F.text("topic", "Topic"),
        F.text("decision", "Decision"),
        F.text("actionOwnerId", "Action owner", { required: false }),
        F.date("dueOn", "Due", { required: false }),
      ]),
      F.text("title", "Meeting name", { initial: "Standardisation" }),
    ],
    build: (v) => ({
      meeting: {
        heldOn: v.heldOn,
        chairId: v.chairId,
        invitedIds: v.invited,
        attendees: v.attendees.map((a: any) => ({ id: a.id, role: a.role, present: !!a.present })),
        quorum: v.quorum,
        agenda: v.agenda,
        items: v.items,
        minutesBy: v.minutesBy,
      },
      requiredRoles: v.requiredRoles,
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("meeting", `${v.heldOn}:${v.title}`, {
          title: v.title,
          on: v.heldOn,
          actions: o.actions,
        });
    },
    sample: (s) => ({
      heldOn: s.today,
      chairId: "V1",
      minutesBy: "V1",
      quorum: 2,
      agenda: ["Borderline cases"],
      invited: ["V1", "A1"],
      title: "Standardisation",
      attendees: [
        { id: "V1", role: "internal_verifier", present: true },
        { id: "A1", role: "internal_assessor", present: true },
      ],
      items: [{ topic: "Borderline cases", decision: "Use the shared marking guide" }],
    }),
  },
  {
    code: "POE-VER-017",
    screen: "verification",
    group: "moderation",
    title: "Moderation minutes",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Formal minutes with outcomes per item, apologies, sign-off and the follow-up actions that come from them.",
    fields: [
      F.date("date", "Date"),
      F.text("chairId", "Chair"),
      F.text("minuteTakerId", "Minute taker"),
      F.num("minPresent", "Quorum", { min: 1, max: 30, initial: 2 }),
      F.lines("mustInclude", "Roles that must be present", { required: false }),
      F.rows("attendees", "Attendance", [
        F.text("id", "Person"),
        F.text("role", "Role", { initial: "internal_verifier" }),
        F.yes("present", "Present"),
        F.yes("apologies", "Apologies"),
      ]),
      F.rows("items", "Items", [
        F.text("ref", "Ref"),
        F.text("discussion", "Discussion"),
        F.pick("outcome", "Outcome", ["agreed", "action", "deferred", "noted"]),
        F.text("actionOwnerId", "Owner", { required: false }),
        F.date("actionDueOn", "Due", { required: false }),
      ]),
      F.lines("signedBy", "Signed by"),
    ],
    build: (v) => ({
      meeting: {
        date: v.date,
        chairId: v.chairId,
        minuteTakerId: v.minuteTakerId,
        attendees: v.attendees.map((a: any) => ({
          id: a.id,
          role: a.role,
          present: !!a.present,
          apologies: !!a.apologies,
        })),
        quorum: { minPresent: v.minPresent, mustIncludeRoles: v.mustInclude ?? [] },
        items: v.items,
        signedBy: v.signedBy,
      },
    }),
    sample: (s) => ({
      date: s.today,
      chairId: "V1",
      minuteTakerId: "V1",
      minPresent: 1,
      attendees: [{ id: "V1", role: "internal_verifier", present: true }],
      items: [{ ref: "1", discussion: "Reviewed sampling results", outcome: "noted" }],
      signedBy: ["V1"],
    }),
  },
  {
    code: "POE-VER-018",
    screen: "verification",
    group: "moderation",
    title: "Record a disagreement with an assessor",
    personas: ["verifier", "admin"],
    purpose:
      "When your outcome differs from the assessor’s, the difference is recorded, and repeated disagreements are escalated.",
    fields: [
      F.text("assessorOutcome", "Assessor’s outcome", { initial: "competent" }),
      F.text("verifierOutcome", "Your outcome", { initial: "not_yet_competent" }),
      F.criterion({ required: false }),
      F.area("notes", "Notes", { min: 10 }),
      F.num("priorDisagreements", "Earlier disagreements with this assessor", {
        min: 0,
        max: 50,
        initial: 0,
      }),
      F.num("escalateAfter", "Escalate after", { required: false, min: 1, max: 20, initial: 3 }),
    ],
    build: (v) => ({
      assessorOutcome: v.assessorOutcome,
      verifierOutcome: v.verifierOutcome,
      criterionId: v.criterionId,
      notes: v.notes,
      priorDisagreements: v.priorDisagreements,
      escalateAfter: v.escalateAfter,
    }),
    save: (o, _v, x) => {
      if (o.disagreement)
        x.putRec("verification-finding", `${x.now.getTime()}`, {
          assessorId: "unknown",
          ...o.record,
        });
    },
    sample: (s) => ({
      assessorOutcome: "competent",
      verifierOutcome: "not_yet_competent",
      criterionId: s.criteria[0],
      notes: "The photos do not show the angle being checked",
      priorDisagreements: 0,
    }),
  },
  {
    code: "POE-VER-020",
    screen: "verification",
    group: "moderation",
    title: "Verifier declaration",
    personas: ["verifier", "admin"],
    purpose:
      "Impartial, no conflicts, confidential, competent for these units. A declared conflict means those learners are reassigned.",
    fields: [
      F.date("from", "Period from"),
      F.date("to", "Period to"),
      F.yes("impartial", "I am impartial"),
      F.yes("noConflicts", "I have no conflicts"),
      F.yes("confidentiality", "I will keep this confidential"),
      F.yes("competentForUnits", "I am competent for these units"),
      F.rows("conflicts", "Conflicts", [F.learner(), F.text("nature", "Nature")], {
        required: false,
      }),
    ],
    build: (v, x) => ({
      verifierId: x.actorId,
      period: { from: v.from, to: v.to },
      statements: {
        impartial: !!v.impartial,
        noConflicts: !!v.noConflicts,
        confidentiality: !!v.confidentiality,
        competentForUnits: !!v.competentForUnits,
      },
      conflicts: v.conflicts ?? [],
    }),
    save: (o, _v, x) => {
      x.putRec("verifier-declaration", x.actorId, o.record);
    },
    sample: (s) => ({
      from: s.today,
      to: s.inDays(120),
      impartial: true,
      noConflicts: true,
      confidentiality: true,
      competentForUnits: true,
    }),
  },
  {
    code: "POE-VER-023",
    screen: "verification",
    group: "moderation",
    title: "Outside verifier access",
    personas: ["coordinator", "admin", "verifier"],
    purpose:
      "A time-boxed, read-only grant for an outside verifier. Checks what they ask for against the grant and the date.",
    fields: [
      F.verifier(),
      F.text("bodyId", "Awarding body", { initial: "TVETA" }),
      F.portfolio({ id: "scopePortfolioIds", label: "Portfolios in the grant", multi: true }),
      F.date("validFrom", "Valid from"),
      F.date("validTo", "Valid until"),
      F.text("reference", "Reference"),
      F.yes("allowDownload", "Downloads allowed"),
      F.pick("action", "They want to", ["view", "download", "annotate"]),
      F.portfolio({ id: "portfolioId", label: "Portfolio they asked for" }),
      F.date("onDate", "On date"),
    ],
    build: (v) => ({
      grant: {
        verifierId: v.verifierId,
        bodyId: v.bodyId,
        scopePortfolioIds: v.scopePortfolioIds,
        validFrom: v.validFrom,
        validTo: v.validTo,
        readOnly: true,
        reference: v.reference,
        allowDownload: !!v.allowDownload,
      },
      request: { portfolioId: v.portfolioId, action: v.action, onDate: v.onDate },
    }),
    sample: (s) => ({
      verifierId: s.verifier,
      bodyId: "TVETA",
      scopePortfolioIds: [s.portfolio],
      validFrom: s.inDays(-5),
      validTo: s.inDays(30),
      reference: "EXT-1",
      allowDownload: false,
      action: "view",
      portfolioId: s.portfolio,
      onDate: s.today,
    }),
    expect: "refuse",
  },
  /* ---------------------------------------------------------------- follow-up */
  {
    code: "POE-VER-025",
    screen: "verification",
    group: "follow",
    title: "Independent review of a revised decision",
    personas: ["verifier", "admin"],
    purpose:
      "Not the original assessor, not the person who revised it, qualified, and reviewing after the revision.",
    fields: [
      F.text("originalBy", "Original decision by"),
      F.text("originalOutcome", "Original outcome", { initial: "not_yet_competent" }),
      F.text("revisedBy", "Revised by"),
      F.text("revisedOutcome", "Revised outcome", { initial: "competent" }),
      F.when("revisedAt", "Revised at"),
      F.text("revisionReason", "Reason for the revision"),
      F.lines("qualifications", "Your qualifications"),
      F.text("requiredQualification", "Qualification needed"),
      F.pick("result", "Your review", ["upheld", "overturned"]),
      F.area("rationale", "Rationale", { min: 10 }),
    ],
    build: (v, x) => ({
      original: { decidedBy: v.originalBy, outcome: v.originalOutcome },
      revision: {
        revisedBy: v.revisedBy,
        outcome: v.revisedOutcome,
        revisedAt: v.revisedAt,
        reason: v.revisionReason,
      },
      review: {
        reviewerId: x.actorId,
        qualifications: v.qualifications,
        reviewedAt: x.now.toISOString(),
        result: v.result,
        rationale: v.rationale,
      },
      requiredQualification: v.requiredQualification,
    }),
    sample: (s) => ({
      originalBy: "A1",
      originalOutcome: "not_yet_competent",
      revisedBy: "A2",
      revisedOutcome: "competent",
      revisedAt: `${s.inDays(-2)}T08:00:00Z`,
      revisionReason: "New evidence",
      qualifications: ["IV-1"],
      requiredQualification: "IV-1",
      result: "upheld",
      rationale: "The new evidence supports the revision",
    }),
  },
  {
    code: "POE-VER-027",
    screen: "verification",
    group: "follow",
    title: "Follow up the sampling results",
    personas: [...VER],
    purpose:
      "Any overturned decision, or an amendment rate above the limit, triggers a wider sample or a full review with a due date.",
    fields: [
      F.num("extendAtErrorPct", "Widen the sample at (%)", { min: 1, max: 100, initial: 20 }),
      F.num("fullReviewAtErrorPct", "Full review at (%)", { min: 1, max: 100, initial: 40 }),
      F.rows("results", "Results", [
        F.portfolio(),
        F.assessor(),
        F.pick("outcome", "Outcome", ["confirmed", "amended", "overturned"]),
      ]),
    ],
    build: (v, x) => ({
      results: v.results,
      extendAtErrorPct: v.extendAtErrorPct,
      fullReviewAtErrorPct: v.fullReviewAtErrorPct,
      asOf: x.today,
    }),
    sample: (s) => ({
      extendAtErrorPct: 20,
      fullReviewAtErrorPct: 40,
      results: [{ portfolioId: s.portfolio, assessorId: s.assessor, outcome: "confirmed" }],
    }),
  },
  {
    code: "POE-VER-028",
    screen: "verification",
    group: "follow",
    title: "Escalation rules",
    personas: [...QA],
    purpose:
      "Rules that decide who a case goes to by severity, type and age. Shows which cases match no rule.",
    fields: [
      F.rows("rules", "Rules", [
        F.text("id", "Rule"),
        F.num("priority", "Priority", { min: 1, max: 99 }),
        F.many("severity", "Severity", ["minor", "major", "critical"], { required: false }),
        F.num("minAgeDays", "Older than (days)", { required: false, min: 0, max: 365 }),
        F.text("escalateTo", "Goes to", { initial: "programme_coordinator" }),
      ]),
      F.rows("cases", "Cases", [
        F.text("id", "Case"),
        F.pick("severity", "Severity", ["minor", "major", "critical"]),
        F.text("type", "Type", { initial: "assessment" }),
        F.num("ageDays", "Age (days)", { min: 0, max: 365 }),
      ]),
    ],
    build: (v) => ({ rules: v.rules, cases: v.cases }),
    sample: () => ({
      rules: [{ id: "R1", priority: 1, severity: ["critical"], escalateTo: "institution_admin" }],
      cases: [{ id: "C1", severity: "critical", type: "assessment", ageDays: 2 }],
    }),
  },

  /* ---------------------------------------------------------------- appeals */
  {
    code: "POE-APPEAL-003",
    screen: "appeals",
    group: "learner",
    title: "Add supporting documents to an appeal",
    personas: ["learner", "coordinator"],
    purpose:
      "Checks type, size, number and that each document says what it is for. Files are never altered.",
    fields: [
      F.rows("attachments", "Documents", [
        F.text("name", "File name"),
        F.text("mime", "Type", { initial: "application/pdf" }),
        F.num("sizeBytes", "Size (bytes)", { min: 1, max: 100_000_000 }),
        F.text("sha256", "Fingerprint (SHA-256)"),
        F.text("describes", "What it shows"),
      ]),
    ],
    build: (v) => ({
      attachments: v.attachments,
      allowedMimes: ["application/pdf", "image/png", "image/jpeg"],
      maxFileBytes: 10_000_000,
      maxTotalBytes: 40_000_000,
      maxFiles: 8,
    }),
    sample: () => ({
      attachments: [
        {
          name: "feedback.pdf",
          mime: "application/pdf",
          sizeBytes: 120000,
          sha256: "a".repeat(64),
          describes: "The feedback I received",
        },
      ],
    }),
  },
  {
    code: "POE-APPEAL-005",
    screen: "appeals",
    group: "handling",
    title: "Acknowledge an appeal on time",
    personas: ["coordinator", "admin"],
    purpose:
      "Gives the appeal a reference, works out the acknowledgement deadline in working days and tells you if it is late.",
    fields: [
      F.text("appealId", "Appeal", { initial: "APL-1" }),
      F.learner(),
      F.date("receivedAt", "Received on"),
      F.date("ackSentAt", "Acknowledged on", { required: false }),
      F.num("slaWorkingDays", "Working days allowed", { min: 1, max: 30, initial: 3 }),
      F.lines("holidays", "Public holidays to skip", { required: false }),
    ],
    build: (v) => ({
      ack: {
        appealId: v.appealId,
        learnerId: v.learnerId,
        receivedAt: v.receivedAt,
        ackSentAt: v.ackSentAt,
        slaWorkingDays: v.slaWorkingDays,
        holidays: v.holidays ?? [],
      },
    }),
    sample: (s) => ({
      appealId: "APL-1",
      learnerId: s.learner,
      receivedAt: s.inDays(-2),
      slaWorkingDays: 3,
    }),
  },
  {
    code: "POE-APPEAL-006",
    screen: "appeals",
    group: "handling",
    title: "Choose independent reviewers",
    personas: ["coordinator", "admin"],
    purpose:
      "Nobody who assessed, verified or was involved in the decision, none with a conflict, all qualified and with room.",
    fields: [
      F.learner(),
      F.lines("involved", "People involved in the original decision"),
      F.num("panelSize", "Panel size", { min: 1, max: 7, initial: 1 }),
    ],
    build: (v, x) => ({
      learnerId: v.learnerId,
      involvedPersonIds: v.involved,
      reviewers: [
        ...verifiers(x),
        ...x.c.app.store
          .list<any>(C.staff, (s) => (s.roles ?? []).includes("qa_officer"))
          .map((r) => r.doc),
      ].map((s) => ({
        id: s.id,
        active: s.active !== false,
        qualified: true,
        open: openCount(x.c, s.id),
        capacity: s.capacity ?? 5,
        declaredConflictLearnerIds: s.conflictsWith ?? [],
      })),
      panelSize: v.panelSize,
    }),
    sample: (s) => ({ learnerId: s.learner, involved: [s.assessor], panelSize: 1 }),
  },
  {
    code: "POE-APPEAL-008",
    screen: "appeals",
    group: "handling",
    title: "Record the investigation findings",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Every ground raised must be addressed with reasoning and records. The overall finding follows from the parts.",
    fields: [
      F.lines("groundsRaised", "Grounds raised"),
      F.text("originalAssessorId", "Original assessor"),
      F.rows("findings", "Findings", [
        F.text("ground", "Ground"),
        F.pick("finding", "Finding", ["upheld", "partly_upheld", "not_upheld"]),
        F.text("reasoning", "Reasoning"),
        F.lines("evidenceRefs", "Records cited", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      groundsRaised: v.groundsRaised,
      findings: v.findings.map((f: any) => ({ ...f, evidenceRefs: f.evidenceRefs ?? [] })),
      investigatorId: x.actorId,
      originalAssessorId: v.originalAssessorId,
    }),
    sample: () => ({
      groundsRaised: ["Marking was inconsistent"],
      originalAssessorId: "A9",
      findings: [
        {
          ground: "Marking was inconsistent",
          finding: "not_upheld",
          reasoning: "The marking guide was applied the same way to each item",
          evidenceRefs: ["R1"],
        },
      ],
    }),
  },
  {
    code: "POE-APPEAL-009",
    screen: "appeals",
    group: "handling",
    title: "Record the appeal outcome",
    personas: ["coordinator", "admin"],
    purpose:
      "Upheld, partly upheld or dismissed. The original decision is always kept; a reassessment may be recommended.",
    fields: [
      F.text("appealId", "Appeal", { initial: "APL-1" }),
      F.learner(),
      F.text("reviewerId", "Reviewer"),
      F.decision({
        id: "originalDecisionId",
        label: "Original decision",
        required: false,
        dependsOn: undefined,
      }),
      F.pick("outcome", "Outcome", ["upheld", "partially_upheld", "dismissed"]),
      F.area("findings", "Findings", { min: 15 }),
      F.yes("reassessmentRecommended", "Recommend a reassessment"),
    ],
    build: (v) => ({
      appeal: {
        id: v.appealId,
        learnerId: v.learnerId,
        reviewerId: v.reviewerId,
        originalDecisionId: v.originalDecisionId ?? "unknown",
      },
      outcome: v.outcome,
      findings: v.findings,
      reassessmentRecommended: !!v.reassessmentRecommended,
    }),
    sample: (s) => ({
      appealId: "APL-1",
      learnerId: s.learner,
      reviewerId: s.verifier,
      outcome: "dismissed",
      findings: "The decision followed the marking guide.",
    }),
    expect: "refuse",
  },
  {
    code: "POE-APPEAL-010",
    screen: "appeals",
    group: "handling",
    title: "Recommend a reassessment after an appeal",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "An independent assessor, a defined scope and a date. The recommendation never changes the outcome by itself.",
    fields: [
      F.pick("overallFinding", "Appeal finding", ["upheld", "partly_upheld", "not_upheld"]),
      F.text("originalAssessorId", "Original assessor"),
      F.assessor({ id: "qualified", label: "Qualified assessors", multi: true }),
      F.unit({ id: "unitIds", label: "Units", multi: true }),
      F.criteria({ id: "criterionIds", label: "Criteria", dependsOn: undefined }),
      F.pick("method", "Method", [
        "remark_existing_evidence",
        "new_observation",
        "oral_questioning",
        "full_reassessment",
      ]),
      F.assessor(),
      F.date("dueOn", "Due on"),
      F.area("rationale", "Why", { min: 10 }),
    ],
    build: (v, x) => ({
      overallFinding: v.overallFinding,
      recommendation: {
        scope: { unitIds: v.unitIds, criterionIds: v.criterionIds },
        method: v.method,
        assessorId: v.assessorId,
        dueOn: v.dueOn,
        rationale: v.rationale,
      },
      originalAssessorId: v.originalAssessorId,
      verifierId: x.actorId,
      asOf: x.today,
      qualifiedAssessorIds: v.qualified,
    }),
    sample: (s) => ({
      overallFinding: "upheld",
      originalAssessorId: s.assessor2,
      qualified: [s.assessor],
      unitIds: [s.unit],
      criterionIds: s.criteria.slice(0, 1),
      method: "new_observation",
      assessorId: s.assessor,
      dueOn: s.inDays(14),
      rationale: "The appeal found the observation was not completed",
    }),
  },
  {
    code: "POE-APPEAL-011",
    screen: "appeals",
    group: "handling",
    title: "Write the appeal outcome letter",
    personas: ["coordinator", "admin"],
    purpose:
      "Plain result, reassessment dates when upheld and the next level of review when not upheld.",
    fields: [
      F.learner(),
      F.text("appealRef", "Appeal reference", { initial: "APL-1" }),
      F.pick("overall", "Overall result", ["upheld", "partly_upheld", "not_upheld"]),
      F.area("summary", "Summary for the learner", { min: 15 }),
      F.date("reassessmentDueOn", "Reassessment due", { required: false }),
      F.text("furtherReviewBody", "Next level of review", { required: false }),
      F.date("furtherReviewDeadline", "Deadline to ask for it", { required: false }),
    ],
    build: (v, x) => ({
      learnerId: v.learnerId,
      notice: {
        appealRef: v.appealRef,
        learnerName: x.nameOf(v.learnerId),
        overall: v.overall,
        summary: v.summary,
        reassessmentDueOn: v.reassessmentDueOn,
        furtherReviewBody: v.furtherReviewBody,
        furtherReviewDeadline: v.furtherReviewDeadline,
      },
    }),
    summarise: (o) =>
      sum(
        "Letter is ready.",
        "success",
        [
          ["To", o.to],
          ["Subject", o.subject],
        ],
        [{ title: "Letter", items: String(o.body).split("\n").filter(Boolean).slice(0, 8) }],
      ),
    sample: (s) => ({
      learnerId: s.learner,
      appealRef: "APL-1",
      overall: "not_upheld",
      summary: "The decision was applied correctly.",
      furtherReviewBody: "Institutional panel",
      furtherReviewDeadline: s.inDays(14),
    }),
  },
  {
    code: "POE-APPEAL-013",
    screen: "appeals",
    group: "learner",
    title: "Can I take the appeal further?",
    personas: ["learner", "coordinator", "admin"],
    purpose:
      "Whether the appeal may move to the next stage and by when. Shows if a stage has run over its time.",
    fields: [
      F.pick("stage", "Where it is now", ["centre_review", "institutional_panel", "external_body"]),
      F.pick("outcome", "Outcome so far", ["upheld", "partially_upheld", "dismissed"], {
        required: false,
      }),
      F.yes("learnerSatisfied", "I am satisfied with the result"),
      F.date("filedAt", "Filed on"),
      F.date("stageStartedAt", "This stage began"),
    ],
    build: (v, x) => ({
      appeal: {
        stage: v.stage,
        outcome: v.outcome,
        learnerSatisfied: !!v.learnerSatisfied,
        filedAt: v.filedAt,
        stageStartedAt: v.stageStartedAt,
      },
      policy: {
        stageDays: { centre_review: 14, institutional_panel: 21, external_body: 60 },
        escalationAllowedStages: ["centre_review", "institutional_panel"],
      },
      asOf: x.today,
    }),
    sample: (s) => ({
      stage: "centre_review",
      outcome: "dismissed",
      filedAt: s.inDays(-20),
      stageStartedAt: s.inDays(-20),
    }),
  },
  {
    code: "POE-APPEAL-014",
    screen: "appeals",
    group: "learner",
    title: "Raise a complaint",
    personas: ["learner", "trainer", "coordinator", "admin"],
    purpose:
      "A complaint about the assessment process, conduct, access or privacy. It is passed on and retried until the receiving system confirms.",
    fields: [
      F.portfolio({ required: false }),
      F.pick("category", "About", [
        "assessment_process",
        "staff_conduct",
        "facilities_or_access",
        "data_or_privacy",
        "other",
      ]),
      F.area("summary", "What happened", { min: 20 }),
    ],
    build: (v) => ({
      op: "raise",
      portfolioId: v.portfolioId,
      category: v.category,
      summary: v.summary,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      category: "assessment_process",
      summary: "I was not told the date of my assessment in time.",
    }),
  },
];
void yesNo;
