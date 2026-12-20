import { invalid } from "../../core/service";
import { C } from "../../runtime/collections";
import type { ReviewDoc } from "../../runtime/domain";
import { actOnEvidence } from "../review";
import { assignReview } from "./assign";
import * as F from "./fields";
import { assessorFacts, at, conflictLearners, days, openCount, portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Assessor review queue, part one: assignment, workload, queues, and the review of evidence, units and criteria. */

const COORD = ["coordinator"] as const;
const ASSESSOR = ["assessor"] as const;
const STAFF = ["coordinator", "assessor", "verifier", "trainer", "admin"] as const;
const ASSESSORS = (x: X) =>
  x.c.app.store
    .list<any>(
      C.staff,
      (s) =>
        (s.roles ?? []).some((r: string) =>
          ["internal_assessor", "rpl_assessor", "external_assessor"].includes(r),
        ) && s.active !== false,
    )
    .map((r) => r.doc);
const onLeave = (s: any, today: string): boolean =>
  (s.onLeave ?? []).some((l: any) => l.from <= today && today <= l.to);
const unitCodes = (x: X, unitIds: string[]): string[] =>
  x
    .units()
    .filter((u) => unitIds.includes(u.id))
    .map((u) => u.code);

const REVIEW_TEMPLATE = [
  { id: "legible", label: "Clear enough to assess" },
  { id: "dated", label: "Shows when it was made" },
  { id: "relevant", label: "Matches the criteria it is mapped to" },
  { id: "own_work", label: "The learner’s own work", critical: true },
  { id: "safe_practice", label: "Shows safe working", appliesToKinds: ["image", "video"] },
];

export const SPECS_A1: Feature[] = [
  {
    code: "POE-ASSR-001",
    screen: "assign",
    group: "assign",
    title: "Assign a portfolio to an assessor",
    personas: [...COORD],
    purpose:
      "Checks the assessor is active, qualified, has room and has no conflict, then opens the review and tells them.",
    fields: [
      F.portfolio(),
      F.assessor(),
      F.area("reason", "Why this assessor", { required: false, max: 400 }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        portfolio: {
          id: p.id,
          learnerId: p.learnerId,
          qualificationId: p.qualificationId,
          unitCodes: unitCodes(x, p.unitIds ?? []),
          assessorId: p.assessorId,
        },
        assessor: assessorFacts(x, v.assessorId, p.qualificationId),
        reason: v.reason,
      };
    },
    save: (_o, v, x) => {
      assignReview(
        x,
        v.portfolioId,
        v.assessorId,
        v.reason ?? "assigned from the assignment screen",
      );
    },
    summarise: (o) =>
      sum(
        `Assigned to ${o.assignment.assessorId}.`,
        o.warnings?.length ? "warning" : "success",
        [["Portfolio", o.assignment.portfolioId]],
        o.warnings?.length ? [{ title: "Warnings", items: o.warnings }] : [],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      assessorId: s.assessor,
      reason: "Closest to the unit",
    }),
  },
  {
    code: "POE-ASSR-002",
    screen: "assign",
    group: "assign",
    title: "Check an assessor is authorised",
    personas: [...STAFF],
    purpose:
      "Confirms an assessor’s accreditation covers the qualification and unit, as at a date.",
    fields: [
      F.assessor(),
      F.text("qualificationId", "Qualification code", { initial: "Q1" }),
      F.text("unitCode", "Unit code", { required: false }),
      F.date("asOf", "As at", { required: false }),
    ],
    build: (v, x) => {
      const s = x.staff(v.assessorId);
      if (!s) throw invalid("That assessor was not found");
      const held = x.c.app.store
        .list<any>(C.portfolio, (p) => p.assessorId === s.id)
        .map((r) => r.doc.qualificationId as string);
      const extra = x
        .recs("assessor-qual", (d) => d.assessorId === s.id)
        .flatMap((r) => r.doc.qualificationIds as string[]);
      return {
        assessor: {
          assessorId: s.id,
          qualificationIds: [...new Set([...held, ...extra, ...(v.qualificationId ? [] : [])])],
          unitCodes: undefined,
          validFrom: "2020-01-01",
          status: s.active === false ? "suspended" : "active",
        },
        qualificationId: v.qualificationId,
        unitCode: v.unitCode,
        asOf: v.asOf ?? x.today,
      };
    },
    sample: (s) => ({ assessorId: s.assessor, qualificationId: "Q1" }),
  },
  {
    code: "POE-ASSR-003",
    screen: "assign",
    group: "load",
    title: "See workload and propose moves",
    personas: [...COORD, "admin"],
    purpose:
      "Shows who is overloaded and proposes the smallest set of unstarted portfolios to move to qualified, conflict-free assessors.",
    fields: [
      F.num("spareBelowPct", "Count as spare capacity below (%)", {
        required: false,
        min: 10,
        max: 90,
        initial: 60,
      }),
    ],
    build: (v, x) => {
      const reviews = x.c.app.store
        .list<ReviewDoc>(C.review, (r) => r.status === "open")
        .map((r) => r.doc);
      const items = reviews.map((r) => {
        const p = x.portfolio(r.portfolioId);
        return {
          portfolioId: p.id,
          learnerId: p.learnerId,
          assessorId: r.assessorId,
          qualificationId: p.qualificationId,
          started: x.decisions(p.id).length > 0,
        };
      });
      const qual = [...new Set(items.map((i) => i.qualificationId))];
      return {
        assessors: ASSESSORS(x).map((s) => ({
          id: s.id,
          capacity: s.capacity ?? 0,
          qualificationIds: qual,
          conflictLearnerIds: conflictLearners(x, s.id),
        })),
        items,
        spareBelowPct: v.spareBelowPct,
      };
    },
    summarise: (o) =>
      sum(
        o.moves.length
          ? `${o.moves.length} move${o.moves.length === 1 ? "" : "s"} proposed.`
          : "Workload is balanced.",
        o.stillOverloaded.length ? "warning" : "success",
        o.loads.map(
          (l: any) =>
            [l.assessorId, `${l.open}/${l.capacity} · ${l.status.replace("_", " ")}`] as [
              string,
              string,
            ],
        ),
        o.moves.length
          ? [
              {
                title: "Proposed moves",
                items: o.moves.map((m: any) => `${m.portfolioId}: ${m.from} → ${m.to}`),
              },
            ]
          : [],
      ),
    sample: () => ({}),
  },
  {
    code: "POE-ASSR-004",
    screen: "assign",
    group: "queues",
    title: "Build an assessment queue",
    personas: [...COORD],
    purpose:
      "Proposes the least-loaded qualified assessor without conflicts for each chosen portfolio.",
    fields: [F.portfolio({ id: "portfolioIds", label: "Portfolios to assign", multi: true })],
    build: (v, x) => {
      const ps = (v.portfolioIds as string[]).map((id) => x.portfolio(id));
      const progs = new Set(ps.map((p) => p.programmeId));
      return {
        portfolios: ps.map((p) => ({ id: p.id, learnerId: p.learnerId })),
        assessors: ASSESSORS(x).map((s) => ({
          id: s.id,
          openCount: openCount(x.c, s.id),
          capacity: s.capacity ?? 0,
          qualified: !s.programmes || s.programmes.some((g: string) => progs.has(g)),
          conflicts: conflictLearners(x, s.id),
          onLeave: onLeave(s, x.today),
        })),
      };
    },
    summarise: (o) =>
      sum(
        `${o.assignments.length} proposed, ${o.unassigned.length} without a match.`,
        o.unassigned.length ? "warning" : "success",
        undefined,
        [
          {
            title: "Proposed",
            items: o.assignments.map((a: any) => `${a.portfolioId} → ${a.assessorId}`),
          },
          ...(o.unassigned.length
            ? [
                {
                  title: "No match",
                  items: o.unassigned.map((u: any) => `${u.portfolioId}: ${u.reason}`),
                },
              ]
            : []),
        ],
      ),
    sample: (s) => ({ portfolioIds: [s.portfolio] }),
  },
  {
    code: "POE-ASSR-005",
    screen: "assess",
    group: "evidence",
    title: "Review evidence item by item",
    personas: [...ASSESSOR],
    purpose:
      "Record accept, return or reject for each item. Returns and rejections need a reason; the stage shows the worst outcome.",
    fields: [
      F.portfolio(),
      F.rows("decisions", "Your decisions", [
        F.evidence({ dependsOn: "portfolioId" }),
        F.pick("decision", "Decision", ["accept", "return", "reject"]),
        F.text("reason", "Reason", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      evidenceIds: x.evidenceOf(v.portfolioId).map((e) => e.id),
      decisions: v.decisions,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      decisions: [{ evidenceId: s.evidence, decision: "accept" }],
    }),
  },
  {
    code: "POE-ASSR-006",
    screen: "assess",
    group: "evidence",
    title: "See progress unit by unit",
    personas: [...ASSESSOR, "verifier"],
    purpose:
      "Shows how many criteria in each unit are reviewed and whether the unit is ready for a recommendation.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
      const units = x
        .units()
        .filter((u) => ids.has(u.id))
        .map((u) => ({ id: u.id, code: u.code }));
      return {
        units,
        criteria: portfolioCriteria(x, p.id).map((k) => ({
          id: k.id,
          unitId: k.unitId,
          required: k.required,
        })),
        decisions: x
          .decisions(p.id)
          .filter((d) => d.criterionId)
          .map((d) => ({ criterionId: d.criterionId!, outcome: d.outcome, status: d.status })),
      };
    },
    summarise: (o) =>
      sum(
        `${o.length} unit${o.length === 1 ? "" : "s"} checked.`,
        "neutral",
        o.map(
          (u: any) =>
            [u.code, `${u.reviewed}/${u.total} reviewed · ${u.state.replace(/_/g, " ")}`] as [
              string,
              string,
            ],
        ),
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-ASSR-007",
    screen: "assess",
    group: "evidence",
    title: "Judge criterion by criterion",
    personas: [...ASSESSOR],
    purpose:
      "“Met” must rest on accepted evidence that exists; every required criterion needs a judgement.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.rows("judgements", "Judgements", [
        F.criterion({ dependsOn: "unitId" }),
        F.pick("judgement", "Judgement", ["met", "not_met", "insufficient_evidence"]),
        F.evidenceMany({ required: false }),
        F.text("rationale", "Why", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      criteria: x.criteria(v.unitId).map((k) => ({ id: k.id, required: k.mandatory !== false })),
      judgements: (v.judgements as any[]).map((j) => ({
        criterionId: j.criterionId,
        judgement: j.judgement,
        evidenceIds: j.evidenceIds ?? [],
        rationale: j.rationale,
      })),
      evidenceStatus: Object.fromEntries(x.evidenceOf(v.portfolioId).map((e) => [e.id, e.status])),
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      unitId: s.unit,
      judgements: [{ criterionId: s.criteria[0], judgement: "insufficient_evidence" }],
    }),
  },
  {
    code: "POE-ASSR-008",
    screen: "assess",
    group: "evidence",
    title: "Use the review checklist",
    personas: [...ASSESSOR, "verifier"],
    purpose:
      "Answer the checklist for this kind of evidence. A “no” or “n/a” needs a note, and critical items must pass.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.rows("answers", "Checklist", [
        F.pick(
          "itemId",
          "Check",
          REVIEW_TEMPLATE.map((t) => [t.id, t.label] as [string, string]),
        ),
        F.pick("answer", "Answer", ["yes", "no", "na"]),
        F.text("note", "Note", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      template: REVIEW_TEMPLATE,
      evidenceKind: x.evidence(v.evidenceId).kind,
      answers: v.answers,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      answers: [
        { itemId: "legible", answer: "yes" },
        { itemId: "dated", answer: "yes" },
        { itemId: "relevant", answer: "yes" },
        { itemId: "own_work", answer: "yes" },
        { itemId: "safe_practice", answer: "yes" },
      ],
    }),
  },
  {
    code: "POE-ASSR-009",
    screen: "assess",
    group: "outcomes",
    title: "Accept evidence",
    personas: [...ASSESSOR],
    purpose:
      "Accepting needs all four quality checks to pass and the evidence to be mapped to at least one criterion.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.yes("valid", "It shows what the criteria ask for"),
      F.yes("sufficient", "There is enough of it"),
      F.yes("authentic", "It is the learner’s own work"),
      F.yes("current", "It is recent enough"),
      F.text("comment", "Comment", { required: false }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        evidenceId: e.id,
        assessorId: x.actorId,
        learnerId: e.learnerId,
        qualityChecks: {
          valid: !!v.valid,
          sufficient: !!v.sufficient,
          authentic: !!v.authentic,
          current: !!v.current,
        },
        mappedCriterionIds: e.criterionIds ?? [],
        comment: v.comment,
      };
    },
    save: async (_o, v, x) => {
      await actOnEvidence(x.c, v.evidenceId, {
        action: "accept",
        checks: {
          valid: !!v.valid,
          sufficient: !!v.sufficient,
          authentic: !!v.authentic,
          current: !!v.current,
        },
        comment: v.comment,
      } as never);
    },
    summarise: (o) =>
      sum("Evidence accepted.", "success", [
        ["Item", o.decision.evidenceId],
        ["By", o.decision.by],
      ]),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      valid: false,
      sufficient: false,
      authentic: false,
      current: false,
    }),
    expect: "refuse",
  },
  {
    code: "POE-ASSR-010",
    screen: "assess",
    group: "outcomes",
    title: "Return evidence for correction",
    personas: [...ASSESSOR],
    purpose:
      "Sets a due date for the fix (five working days, skipping weekends) and tells the coordinator when returns pile up.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.many("reasonCodes", "Why it is returned", [
        "unclear",
        "incomplete",
        "wrong_unit",
        "not_current",
        "other",
      ]),
      F.text("instruction", "What should change", { min: 10 }),
      F.text("nextStep", "What the learner should do next", { min: 5 }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        evidence: { id: e.id, status: e.status, version: e.version ?? 1 },
        reasonCodes: v.reasonCodes,
        allowedReasonCodes: ["unclear", "incomplete", "wrong_unit", "not_current", "other"],
        instruction: v.instruction,
        returnedOn: at(x),
        correctionWorkingDays: 5,
        returnsSoFar: Math.max(0, (e.version ?? 1) - 1),
        maxReturns: 3,
      };
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      reasonCodes: ["unclear"],
      instruction: "Take it again closer to the work",
      nextStep: "Upload a new photo",
    }),
  },
  {
    code: "POE-ASSR-011",
    screen: "assess",
    group: "outcomes",
    title: "Reject evidence with reasons",
    personas: [...ASSESSOR],
    purpose:
      "A rejection needs a reason code and explanation. Evidence critical to the unit needs a second reviewer.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("reasonCode", "Reason", [
        "not_authentic",
        "not_relevant",
        "unsafe_practice",
        "duplicate",
        "other",
      ]),
      F.area("explanation", "Explanation", { min: 15 }),
      F.yes("critical", "This evidence is critical to the unit"),
      F.yes("noticeGiven", "I have told the learner they may appeal"),
      F.staff({ id: "secondReviewerId", label: "Second reviewer", required: false }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        evidence: {
          id: e.id,
          status: e.status,
          criticalToUnit: !!v.critical,
          learnerId: e.learnerId,
        },
        reasonCode: v.reasonCode,
        allowedReasonCodes: [
          "not_authentic",
          "not_relevant",
          "unsafe_practice",
          "duplicate",
          "other",
        ],
        explanation: v.explanation,
        appealRightsNoticeGiven: !!v.noticeGiven,
        secondReviewerId: v.secondReviewerId,
        rejectedAt: at(x),
      };
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      reasonCode: "duplicate",
      explanation: "This is the same photo as the first item",
      noticeGiven: true,
    }),
  },
  {
    code: "POE-ASSR-012",
    screen: "assess",
    group: "requests",
    title: "Ask for more evidence",
    personas: [...ASSESSOR],
    purpose:
      "Sends the learner a clear list of what is still needed, per criterion, with a due date.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.rows("requests", "What is needed", [
        F.criterion({ dependsOn: "unitId" }),
        F.text("description", "What to add"),
        F.many("acceptableKinds", "Accepted kinds", [
          "photo",
          "video",
          "document",
          "witness_statement",
        ]),
      ]),
      F.date("dueOn", "Due on", { required: false }),
    ],
    build: (v, x) => ({
      portfolioId: v.portfolioId,
      requests: v.requests,
      requestedOn: x.today,
      dueOn: v.dueOn ?? days(x, 10),
      openRequests: x.recs("more-evidence", (d) => d.portfolioId === v.portfolioId && d.open)
        .length,
      maxOpen: 5,
    }),
    save: (o, v, x) => {
      x.putRec("more-evidence", `${v.portfolioId}:${x.now.getTime()}`, {
        portfolioId: v.portfolioId,
        open: true,
        dueOn: o.request.dueOn,
        items: o.request.items,
      });
    },
    summarise: (o) =>
      sum(
        "Request sent.",
        "success",
        [
          ["Due", o.request.dueOn],
          ["Items", String(o.request.items.length)],
        ],
        [{ title: "Message to the learner", items: [o.learnerMessage] }],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      unitId: s.unit,
      requests: [
        {
          criterionId: s.criteria[0],
          description: "A photo of the finished joint",
          acceptableKinds: ["photo"],
        },
      ],
    }),
  },
  {
    code: "POE-ASSR-013",
    screen: "assess",
    group: "requests",
    title: "Ask for a practical demonstration",
    personas: [...ASSESSOR],
    purpose:
      "Proposes a time and approved venue, checks notice is long enough and records what the learner must bring.",
    fields: [
      F.unit(),
      F.criteria(),
      F.when("proposedAt", "Proposed time"),
      F.text("venueId", "Venue"),
      F.yes("venueApproved", "This venue is approved"),
      F.num("durationMin", "Minutes", { min: 10, max: 480, initial: 60 }),
      F.lines("equipment", "Learner brings", { required: false }),
      F.lines("accommodations", "Adjustments to apply", { required: false }),
    ],
    build: (v, x) => ({
      criterionIds: v.criterionIds,
      proposedAt: v.proposedAt,
      venue: { id: v.venueId, approved: !!v.venueApproved },
      durationMin: v.durationMin,
      equipmentProvidedByLearner: v.equipment ?? [],
      accommodations: v.accommodations ?? [],
      asOf: at(x),
    }),
    sample: (s) => ({
      unitId: s.unit,
      criterionIds: s.criteria.slice(0, 1),
      proposedAt: `${s.inDays(10)}T09:00:00Z`,
      venueId: "WORKSHOP-1",
      venueApproved: true,
      durationMin: 60,
    }),
  },
  {
    code: "POE-ASSR-014",
    screen: "assess",
    group: "requests",
    title: "Ask or answer a clarification question",
    personas: [...ASSESSOR, "learner"],
    purpose:
      "The assessor asks a question about a piece of evidence; the learner answers; only the asker closes it. Late questions are flagged.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("action", "Step", [
        ["ask", "Ask a question"],
        ["answer", "Answer a question"],
        ["close", "Close"],
        ["check", "Check status"],
      ]),
      F.text("text", "Question or answer", { required: false, max: 1000 }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      const key = `${e.id}`;
      const open = x.rec("clarification", key)?.doc as any;
      if (v.action === "ask") {
        if (open && open.status === "open")
          throw invalid("There is already an open question on this item");
        if (!v.text) throw invalid("Write the question first");
        return {
          request: {
            id: `CL-${key}`,
            evidenceId: e.id,
            learnerId: e.learnerId,
            askedBy: x.actorId,
            question: v.text,
            askedAt: at(x),
            dueAt: new Date(x.now.getTime() + 3 * 86_400_000).toISOString(),
            status: "open",
          },
          action: "check",
        };
      }
      if (!open) throw invalid("There is no question on this item yet");
      return { request: open, action: v.action, text: v.text };
    },
    save: (o, v, x) => {
      x.putRec("clarification", v.evidenceId, o.request);
    },
    summarise: (o) =>
      sum(
        `Question is ${o.request.status}.`,
        o.overdue ? "warning" : "success",
        [["Due", String(o.request.dueAt).slice(0, 10)]],
        o.request.answer ? [{ title: "Answer", items: [o.request.answer] }] : [],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      action: "ask",
      text: "Which tool did you use for this cut?",
    }),
  },
  {
    code: "POE-ASSR-023",
    screen: "assign",
    group: "handover",
    title: "Hand work over to another assessor",
    personas: [...COORD],
    purpose:
      "Moves a set of portfolios and carries open decisions across, with the reason on record.",
    fields: [
      F.assessor({ id: "fromAssessorId", label: "From" }),
      F.assessor({ id: "toAssessorId", label: "Hand over to" }),
      F.portfolio({ id: "portfolioIds", label: "Portfolios", multi: true }),
      F.area("reason", "Reason", { min: 10 }),
    ],
    build: (v, x) => ({
      fromAssessorId: v.fromAssessorId,
      toAssessorId: v.toAssessorId,
      portfolioIds: v.portfolioIds,
      openDecisions: (v.portfolioIds as string[]).flatMap((id) =>
        x
          .decisions(id)
          .filter((d) => d.status === "recommended")
          .map((d) => ({ portfolioId: id, status: d.status })),
      ),
      reason: v.reason,
    }),
    save: (_o, v, x) => {
      for (const id of v.portfolioIds as string[]) assignReview(x, id, v.toAssessorId, v.reason);
    },
    summarise: (o) =>
      sum(
        `${o.handover.portfolioIds.length} portfolio(s) handed over.`,
        "success",
        [["Open decisions carried", String(o.handover.carriedOpenDecisions)]],
        o.handover.notes.length ? [{ title: "Notes", items: o.handover.notes }] : [],
      ),
    sample: (s) => ({
      fromAssessorId: s.assessor,
      toAssessorId: s.assessor2,
      portfolioIds: [s.portfolio],
      reason: "Covering leave this month",
    }),
    expect: "refuse",
  },
  {
    code: "POE-ASSR-027",
    screen: "assign",
    group: "handover",
    title: "Reassign after a conflict",
    personas: [...COORD],
    purpose:
      "Finds a qualified, conflict-free replacement with room, and flags earlier decisions for independent review.",
    fields: [F.portfolio(), F.assessor({ id: "conflictedId", label: "Conflicted assessor" })],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        portfolio: { id: p.id, learnerId: p.learnerId, qualificationId: p.qualificationId },
        conflictedAssessorIds: [v.conflictedId],
        candidates: ASSESSORS(x).map((s) => ({
          id: s.id,
          qualificationIds: [p.qualificationId],
          open: openCount(x.c, s.id),
          capacity: s.capacity ?? 0,
          conflictLearnerIds: conflictLearners(x, s.id),
          active: s.active !== false,
        })),
        decisionsAlreadyMadeBy: [...new Set(x.decisions(p.id).map((d) => d.decidedBy))],
      };
    },
    save: (o, v, x) => {
      if (o.replacementId)
        assignReview(x, v.portfolioId, o.replacementId, "reassigned after a conflict of interest");
    },
    summarise: (o) =>
      sum(
        o.replacementId ? `Reassigned to ${o.replacementId}.` : "No replacement is available.",
        o.replacementId ? "success" : "warning",
        [
          [
            "Earlier decisions need independent review",
            o.decisionsNeedIndependentReview ? "Yes" : "No",
          ],
        ],
        [
          ...(o.notes.length ? [{ title: "Notes", items: o.notes }] : []),
          ...(o.rejected.length
            ? [{ title: "Not suitable", items: o.rejected.map((r: any) => `${r.id}: ${r.why}`) }]
            : []),
        ],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, conflictedId: s.assessor }),
  },
  {
    code: "POE-ASSR-028",
    screen: "assign",
    group: "load",
    title: "Workload and turnaround report",
    personas: [...COORD, "admin"],
    purpose:
      "Per assessor: reviews finished, pending, median days to decide and how many broke the service-level days.",
    fields: [F.num("slaDays", "Service level (days)", { min: 1, max: 60, initial: 5 })],
    build: (v, x) => ({
      reviews: x.c.app.store
        .list<ReviewDoc>(C.review, (r) => r.status !== "reassigned")
        .map((r) => ({
          assessorId: r.doc.assessorId,
          submittedAt: r.doc.assignedAt,
          decidedAt: r.doc.completedAt,
        })),
      slaDays: v.slaDays,
      asOf: at(x),
    }),
    summarise: (o) =>
      sum(
        `${o.length} assessor${o.length === 1 ? "" : "s"} in the report.`,
        o.some((r: any) => r.breaches) ? "warning" : "success",
        o.map(
          (r: any) =>
            [
              r.assessorId,
              `${r.completed} done · ${r.pending} pending · median ${r.medianDays} d · ${r.breaches} late`,
            ] as [string, string],
        ),
      ),
    sample: () => ({ slaDays: 5 }),
  },
  {
    code: "POE-ASSR-026",
    screen: "assess",
    group: "records",
    title: "Declare conflicts of interest",
    personas: [...ASSESSOR, "verifier", "coordinator"],
    purpose:
      "Declare any relationship with the learners assigned to you. A declared relationship means you step aside, and assignment will respect it.",
    fields: [
      F.rows(
        "relationships",
        "Relationships (leave empty if none)",
        [
          F.learner(),
          F.pick("kind", "Kind", [
            "family",
            "friend",
            "employer",
            "business",
            "financial",
            "tutor",
            "other",
          ]),
          F.text("detail", "Details", { required: false }),
        ],
        { required: false },
      ),
      F.yes("signed", "I confirm this declaration is true"),
    ],
    build: (v, x) => {
      const assigned = x.c.app.store
        .list<ReviewDoc>(C.review, (r) => r.assessorId === x.actorId && r.status === "open")
        .map((r) => x.portfolio(r.doc.portfolioId).learnerId);
      return {
        declaration: {
          assessorId: x.actorId,
          declaredOn: x.today,
          validUntil: days(x, 365),
          signed: !!v.signed,
          relationships: v.relationships ?? [],
        },
        assignedLearnerIds: assigned,
        asOf: x.today,
      };
    },
    save: (o, _v, x) => {
      x.putRec("coi", x.actorId, {
        assessorId: x.actorId,
        declaredOn: x.today,
        mustRecuse: o.mustRecuse,
        undeclared: o.undeclared,
      });
    },
    summarise: (o) =>
      yesNo(
        o.valid && !o.mustRecuse.length,
        "Declaration recorded. No conflicts.",
        o.valid
          ? "Declaration recorded. You must step aside from some learners."
          : "Declaration not accepted.",
        [["Step aside from", o.mustRecuse.join(", ") || "no one"]],
        o.problems.length ? [{ title: "To fix", items: o.problems }] : [],
      ),
    sample: () => ({ signed: true, relationships: [] }),
  },
];
