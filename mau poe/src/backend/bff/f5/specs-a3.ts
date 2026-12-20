import { invalid } from "../../core/service";
import { appendLink } from "../../core/chain";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import { recordDecision } from "../review";
import { visiblePortfolios } from "./lookups";
import * as F from "./fields";
import { at, days } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Decisions (record, review, correct, gradebook), submissions and comments on reflections. */

const COMPETENT = ["competent", "c"];
const BASE_OUTCOMES = ["competent", "not_yet_competent"];
const vocabOutcomes = (x: X): string[] => {
  const rec = x.recs("vocab")[0];
  return rec ? (rec.doc.outcomes as any[]).map((o) => o.value as string) : BASE_OUTCOMES;
};
const receiptOf = (x: X, portfolioId: string) =>
  x.c.app.store
    .list<any>("bff.receipts", (r) => r.portfolioId === portfolioId)
    .map((r) => r.doc)
    .sort((a, b) => b.versionNo - a.versionNo);
const itemsOf = (x: X, portfolioId: string) =>
  x
    .evidenceOf(portfolioId)
    .filter((e) => ["submitted", "accepted", "staged"].includes(e.status))
    .map((e, i) => ({
      evidenceId: e.id,
      folioRef: `E${String(i + 1).padStart(3, "0")}`,
      sha256: e.sha256,
      criterionIds: e.criterionIds ?? [],
    }));

export const SPECS_A3: Feature[] = [
  /* ---------------------------------------------------------------- decisions */
  {
    code: "POE-DEC-001",
    screen: "decisions",
    group: "record",
    title: "Set an awarding body’s outcome words",
    personas: ["coordinator", "admin"],
    purpose:
      "Define which outcomes a scheme uses, which count as competent, and how each maps to the gradebook. Saved vocabularies feed the decision forms.",
    fields: [
      F.text("bodyId", "Awarding body", { initial: "TVETA" }),
      F.text("version", "Version", { initial: "1" }),
      F.date("effectiveFrom", "In force from"),
      F.rows("outcomes", "Outcomes", [
        F.text("value", "Value"),
        F.text("label", "Shown as"),
        F.yes("competent", "Counts as competent"),
        F.text("gradebookCode", "Gradebook code", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      vocabulary: {
        bodyId: v.bodyId,
        version: v.version,
        effectiveFrom: v.effectiveFrom,
        outcomes: v.outcomes.map((o: any) => ({
          value: o.value,
          label: o.label,
          competent: !!o.competent,
          gradebookCode: o.gradebookCode,
        })),
      },
      asOf: x.today,
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("vocab", v.bodyId, { bodyId: v.bodyId, version: v.version, outcomes: v.outcomes });
    },
    sample: (s) => ({
      bodyId: "TVETA",
      version: "1",
      effectiveFrom: s.inDays(-30),
      outcomes: [
        { value: "competent", label: "Competent", competent: true, gradebookCode: "C" },
        {
          value: "not_yet_competent",
          label: "Not yet competent",
          competent: false,
          gradebookCode: "NYC",
        },
      ],
    }),
  },
  {
    code: "POE-DEC-002",
    screen: "decisions",
    group: "record",
    title: "See the outcome the criteria support",
    personas: ["assessor"],
    purpose:
      "Derives competent, not yet competent or pending from criterion results. For recommendation only.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.num("minOptionalMet", "Optional criteria that must be met", {
        required: false,
        min: 0,
        max: 20,
      }),
    ],
    build: (v, x) => ({
      results: x.criteria(v.unitId).map((k) => {
        const d = x.decisions(v.portfolioId).find((y) => y.criterionId === k.id);
        return {
          criterionId: k.id,
          required: k.mandatory !== false,
          met: d ? COMPETENT.includes(d.outcome) : null,
        };
      }),
      minOptionalMet: v.minOptionalMet,
    }),
    summarise: (o) =>
      sum(
        o.outcome.replace(/_/g, " ").replace(/^./, (s: string) => s.toUpperCase()) + ".",
        o.outcome === "competent" ? "success" : "warning",
        [["Basis", o.basis]],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit }),
  },
  {
    code: "POE-DEC-003",
    screen: "decisions",
    group: "record",
    title: "Use an outcome beyond competent / not yet",
    personas: ["assessor"],
    purpose: "Only where the scheme authorises it, in force, with grading criteria evidenced.",
    fields: [
      F.text("outcomeValue", "Outcome"),
      F.yes("graded", "Grading criteria are evidenced"),
      F.rows(
        "authorisations",
        "Scheme authorisations",
        [
          F.text("outcomeValue", "Outcome"),
          F.text("authorisedBy", "Authorised by"),
          F.text("authorisationRef", "Reference"),
          F.yes("requiresGradingCriteria", "Needs grading criteria"),
          F.date("validFrom", "Valid from"),
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({
      outcomeValue: v.outcomeValue,
      baseOutcomeValues: BASE_OUTCOMES,
      authorisations: (v.authorisations ?? []).map((a: any) => ({
        ...a,
        requiresGradingCriteria: !!a.requiresGradingCriteria,
      })),
      gradingCriteriaEvidenced: !!v.graded,
      asOf: x.today,
    }),
    sample: (s) => ({
      outcomeValue: "merit",
      graded: true,
      authorisations: [
        {
          outcomeValue: "merit",
          authorisedBy: "TVETA",
          authorisationRef: "AUTH-1",
          requiresGradingCriteria: true,
          validFrom: s.inDays(-60),
        },
      ],
    }),
  },
  {
    code: "POE-DEC-004",
    screen: "decisions",
    group: "record",
    title: "Record a decision",
    personas: ["assessor"],
    purpose:
      "The record is stamped with you and the server time, whatever the form says. Tick the box to save it now.",
    fields: [
      F.portfolio(),
      F.unit({ required: false }),
      F.criterion({ required: false, dependsOn: "unitId" }),
      F.text("outcome", "Outcome"),
      F.area("rationale", "Rationale", { min: 10 }),
      F.evidenceMany({ required: false }),
      F.yes("asRecommendation", "This is a recommendation"),
      F.text("toolId", "Assessment tool used", {
        help: "Register tools under Assessment planning",
      }),
      F.text("toolVersion", "Tool version", { initial: "1" }),
      F.yes("record", "Also save it as a decision now"),
    ],
    build: (v, x) => ({
      id: `DEC-${v.portfolioId}-${x.now.getTime()}`,
      portfolioId: v.portfolioId,
      unitId: v.unitId,
      criterionId: v.criterionId,
      outcome: v.outcome,
      allowedOutcomes: vocabOutcomes(x),
      toolId: v.toolId,
      toolVersion: v.toolVersion,
      rationale: v.rationale,
      evidenceIds: v.evidenceIds ?? [],
      asRecommendation: !!v.asRecommendation,
    }),
    save: async (_o, v, x) => {
      if (v.record && v.criterionId)
        await recordDecision(x.c, {
          portfolioId: v.portfolioId,
          criterionId: v.criterionId,
          outcome: v.outcome,
          rationale: v.rationale,
        });
    },
    summarise: (o) =>
      sum(
        "Decision record prepared.",
        "success",
        [
          ["By", o.decision.decidedBy],
          ["Status", o.decision.status],
        ],
        o.ignored.length ? [{ title: "Ignored from the form", items: o.ignored }] : [],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      unitId: s.unit,
      outcome: "competent",
      rationale: "Accepted evidence shows accurate measuring",
      evidenceIds: [s.evidence],
      toolId: "TL-1",
      toolVersion: "1",
    }),
  },
  {
    code: "POE-DEC-005",
    screen: "decisions",
    group: "record",
    title: "Check criterion-level decisions",
    personas: ["assessor"],
    purpose: "Where the scheme needs criterion decisions: one per criterion, each citing evidence.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.yes("required", "The scheme needs criterion-level decisions"),
    ],
    build: (v, x) => ({
      required: !!v.required,
      criteria: x.criteria(v.unitId).map((k) => ({ id: k.id, required: k.mandatory !== false })),
      decisions: x
        .decisions(v.portfolioId)
        .filter((d) => d.criterionId)
        .map((d) => ({
          criterionId: d.criterionId!,
          outcome: d.outcome,
          evidenceIds: (d as any).evidenceIds ?? [],
          decidedBy: d.decidedBy,
        })),
    }),
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit, required: true }),
  },
  {
    code: "POE-DEC-006",
    screen: "decisions",
    group: "record",
    title: "Check a unit decision against its criteria",
    personas: ["assessor"],
    purpose: "A unit cannot be called competent over an unmet or undecided required criterion.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.pick("unitOutcome", "Unit outcome", ["competent", "not_yet_competent"]),
    ],
    build: (v, x) => ({
      unitId: v.unitId,
      unitOutcome: v.unitOutcome,
      criteria: x.criteria(v.unitId).map((k) => {
        const d = x.decisions(v.portfolioId).find((y) => y.criterionId === k.id);
        return {
          id: k.id,
          required: k.mandatory !== false,
          met: d ? COMPETENT.includes(d.outcome) : null,
        };
      }),
      decidedBy: x.actorId,
    }),
    summarise: (o) =>
      yesNo(
        o.consistent,
        "The unit decision is consistent.",
        `The criteria support “${o.supportedOutcome.replace(/_/g, " ")}”.`,
        undefined,
        o.problems.length ? [{ title: "To fix", items: o.problems }] : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit, unitOutcome: "not_yet_competent" }),
  },
  {
    code: "POE-DEC-007",
    screen: "decisions",
    group: "record",
    title: "Check evidence supports each decision",
    personas: ["assessor", "verifier"],
    purpose:
      "Every decision must rest on evidence that exists, is accepted and is mapped to that criterion.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      decisions: x
        .decisions(v.portfolioId)
        .filter((d) => d.criterionId)
        .map((d) => ({
          decisionId: d.id,
          criterionId: d.criterionId!,
          outcome: d.outcome,
          evidenceIds: (d as any).evidenceIds ?? [],
        })),
      evidence: x
        .evidenceOf(v.portfolioId)
        .map((e) => ({ id: e.id, status: e.status, criterionIds: e.criterionIds ?? [] })),
      competentOutcomes: COMPETENT,
    }),
    summarise: (o) =>
      yesNo(
        !o.problems.length,
        `${o.supported.length} decision(s) are fully supported.`,
        `${o.problems.length} decision(s) need attention.`,
        undefined,
        o.problems.length
          ? [
              {
                title: "To fix",
                items: o.problems.map((p: any) => `${p.decisionId}: ${p.problem}`),
              },
            ]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-DEC-008",
    screen: "decisions",
    group: "record",
    title: "Check your rationales are specific",
    personas: ["assessor"],
    purpose:
      "Rationales should be long enough, name the evidence, and not be copied between decisions.",
    fields: [
      F.portfolio(),
      F.num("minWords", "At least this many words", { min: 3, max: 100, initial: 8 }),
    ],
    build: (v, x) => ({
      entries: x.decisions(v.portfolioId).map((d) => ({
        decisionId: d.id,
        outcome: d.outcome,
        rationale: d.rationale ?? "",
        citedEvidenceIds: (d as any).evidenceIds ?? [],
      })),
      minWords: v.minWords,
      similarityLimit: 0.9,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, minWords: 8 }),
  },
  {
    code: "POE-DEC-009",
    screen: "decisions",
    group: "review",
    title: "Allow a reassessment",
    personas: ["assessor", "coordinator", "verifier"],
    purpose: "Checks attempts left, that the reason is given and that remediation evidence exists.",
    fields: [
      F.portfolio(),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 10, initial: 3 }),
      F.area("reason", "Reason", { min: 10 }),
      F.evidenceMany({ id: "remediation", label: "Remediation evidence", required: false }),
    ],
    build: (v, x) => ({
      priorDecisions: x
        .decisions(v.portfolioId)
        .map((d) => ({ outcome: d.outcome, status: d.status, decidedAt: d.decidedAt })),
      maxAttempts: v.maxAttempts,
      reason: v.reason,
      remediationEvidenceIds: v.remediation ?? [],
      competentValues: COMPETENT,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      maxAttempts: 3,
      reason: "Learner has completed the extra practice",
    }),
  },
  {
    code: "POE-DEC-010",
    screen: "decisions",
    group: "review",
    title: "Review a decision",
    personas: ["verifier"],
    purpose: "Document your review without changing the original, which is always kept.",
    fields: [
      F.portfolio(),
      F.decision(),
      F.pick("outcome", "Your review", [
        ["confirmed", "Confirmed"],
        ["overturn_recommended", "Recommend overturning"],
        ["needs_more_evidence", "Needs more evidence"],
      ]),
      F.area("reasoning", "Reasoning", { min: 10 }),
      F.text("sampleBasis", "Why this was sampled", { initial: "Routine sample" }),
    ],
    build: (v, x) => {
      const d = x.decisions(v.portfolioId).find((y) => y.id === v.decisionId);
      if (!d) throw invalid("That decision was not found");
      return {
        decision: { id: d.id, decidedBy: d.decidedBy, outcome: d.outcome },
        review: { outcome: v.outcome, reasoning: v.reasoning, sampleBasis: v.sampleBasis },
      };
    },
    save: (o, v, x) => {
      x.putRec("decision-review", `${v.decisionId}:${x.now.getTime()}`, o.review);
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      decisionId: "__first__",
      outcome: "confirmed",
      reasoning: "Evidence supports the decision",
      sampleBasis: "Routine sample",
    }),
    expect: "refuse",
  },
  {
    code: "POE-DEC-011",
    screen: "decisions",
    group: "review",
    title: "Correct a decision (controlled)",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Corrections need a category and reason, are limited to a time window, and keep the original forever.",
    fields: [
      F.portfolio(),
      F.decision(),
      F.text("newOutcome", "New outcome"),
      F.pick("reasonCategory", "Why", [
        "clerical_error",
        "new_evidence",
        "procedural_error",
        "appeal_outcome",
      ]),
      F.area("reason", "Reason", { min: 10 }),
      F.staff({ id: "approvedBy", label: "Approved by", required: false }),
      F.num("windowDays", "Correction window (days)", { min: 1, max: 365, initial: 30 }),
    ],
    build: (v, x) => {
      const d = x.decisions(v.portfolioId).find((y) => y.id === v.decisionId);
      if (!d) throw invalid("That decision was not found");
      return {
        original: {
          decisionId: d.id,
          outcome: d.outcome,
          decidedBy: d.decidedBy,
          decidedAt: d.decidedAt,
          status: d.status === "recommended" ? "final" : d.status,
        },
        correction: {
          newOutcome: v.newOutcome,
          reasonCategory: v.reasonCategory,
          reason: v.reason,
          requestedBy: x.actorId,
          approvedBy: v.approvedBy,
          supportingRefs: [],
        },
        windowDays: v.windowDays,
        asOf: at(x),
        validOutcomes: vocabOutcomes(x),
      };
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      decisionId: "__first__",
      newOutcome: "competent",
      reasonCategory: "clerical_error",
      reason: "Wrong box ticked when recording",
      windowDays: 30,
    }),
    expect: "refuse",
  },
  {
    code: "POE-DEC-012",
    screen: "decisions",
    group: "review",
    title: "Decision history",
    personas: ["assessor", "verifier", "coordinator", "admin", "trainer"],
    purpose: "Check the history of a portfolio’s decisions has not been altered.",
    fields: [F.portfolio()],
    build: (v, x) => {
      let chain: any[] = [];
      for (const d of x
        .decisions(v.portfolioId)
        .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt))) {
        const l = appendLink(
          chain,
          { id: d.id, outcome: d.outcome, by: d.decidedBy } as never,
          d.decidedAt,
        );
        chain = [
          ...chain,
          {
            seq: l.seq,
            prevHash: l.prevHash,
            hash: l.hash,
            at: l.at,
            by: d.decidedBy,
            payload: l.payload,
          },
        ];
      }
      return { op: "verify", chain };
    },
    summarise: (o) =>
      yesNo(!!o.valid, "The history is intact.", `The history was altered at entry ${o.brokenAt}.`),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-DEC-013",
    screen: "decisions",
    group: "gradebook",
    title: "Document the gradebook contract",
    personas: ["admin"],
    purpose: "Write down how outcomes map to the gradebook and check a student number against it.",
    fields: [
      F.pick("op", "What to do", [
        ["status", "Show the current contract"],
        ["translate", "Translate an outcome"],
        ["document", "Document the contract"],
      ]),
      F.text("outcome", "Outcome to translate", { required: false }),
      F.text("documentedBy", "Documented by", { required: false }),
      F.text("documentVersion", "Version", { required: false }),
      F.lines("outcomeMap", "Outcome map (outcome: gradebook code)", { required: false }),
    ],
    build: (v) => {
      if (v.op === "translate") return { op: "translate", outcome: v.outcome };
      if (v.op === "document")
        return {
          op: "document",
          documentedBy: v.documentedBy,
          documentVersion: v.documentVersion,
          outcomeMap: Object.fromEntries(
            (v.outcomeMap ?? []).map((l: string) => l.split(":").map((t) => t.trim())),
          ),
        };
      return { op: "status" };
    },
    sample: () => ({ op: "status" }),
  },
  {
    code: "POE-DEC-014",
    screen: "decisions",
    group: "gradebook",
    title: "Send a result as pending",
    personas: ["assessor", "verifier", "admin"],
    purpose:
      "Builds the gradebook entry for a recommendation as pending where approval is still needed.",
    fields: [F.portfolio(), F.decision(), F.yes("approvalRequired", "Approval is required")],
    build: (v, x) => {
      const d = x.decisions(v.portfolioId).find((y) => y.id === v.decisionId);
      if (!d) throw invalid("That decision was not found");
      return {
        decision: {
          unitId: d.unitId ?? "U1",
          learnerId: x.portfolio(v.portfolioId).learnerId,
          outcome: d.outcome,
          decisionId: d.id,
          status: d.status,
        },
        approvalRequired: !!v.approvalRequired,
      };
    },
    sample: (s) => ({ portfolioId: s.portfolio, decisionId: "__first__", approvalRequired: true }),
    expect: "refuse",
  },
  {
    code: "POE-DEC-017",
    screen: "decisions",
    group: "gradebook",
    title: "Reconcile results with the gradebook",
    personas: ["admin", "coordinator"],
    purpose: "Compares final PoE decisions with the official gradebook and lists differences.",
    fields: [
      F.lines("gradebook", "Gradebook rows (learner, unit, outcome)", {
        required: false,
        help: "One per line: L1, U1, competent",
      }),
    ],
    build: (v, x) => ({
      poe: x.c.app.store
        .list<any>(C.decision, (d) => d.status !== "recommended" && d.unitId)
        .map((r) => ({
          learnerId: x.portfolio(r.doc.portfolioId).learnerId,
          unitId: r.doc.unitId,
          outcome: r.doc.outcome,
          status: r.doc.status,
        })),
      gradebook: (v.gradebook ?? []).map((l: string) => {
        const [learnerId, unitId, outcome] = l.split(",").map((t) => t.trim());
        return { learnerId, unitId, outcome };
      }),
    }),
    sample: () => ({ gradebook: [] }),
  },
  {
    code: "POE-DEC-019",
    screen: "decisions",
    group: "gradebook",
    title: "Export final results",
    personas: ["admin", "coordinator"],
    purpose: "The file contains FINAL decisions only. Recommendations are left out and counted.",
    fields: [F.yes("includeHeader", "Include a header row")],
    build: (v, x) => ({
      decisions: x.c.app.store.list<any>(C.decision).map((r) => ({
        learnerRef:
          x.person(x.portfolio(r.doc.portfolioId).learnerId)?.registrationNo ?? r.doc.portfolioId,
        unitCode: x.units().find((u) => u.id === r.doc.unitId)?.code ?? "n/a",
        outcome: r.doc.outcome,
        status: r.doc.status,
        decidedOn: String(r.doc.decidedAt).slice(0, 10),
      })),
      format: "csv",
      includeHeader: !!v.includeHeader,
    }),
    summarise: (o) =>
      sum(
        `${o.rows} final result(s) exported.`,
        "success",
        [["Provisional left out", String(o.excludedProvisional)]],
        [{ title: "File preview", items: String(o.csv).split("\n").slice(0, 8) }],
      ),
    sample: () => ({ includeHeader: true }),
  },

  /* ---------------------------------------------------------------- submissions */
  {
    code: "POE-SUB-008",
    screen: "assess",
    group: "submission",
    title: "Check nothing changed after submission",
    personas: ["assessor", "verifier", "admin"],
    purpose:
      "Compares the live portfolio with what was frozen at submission and lists any silent change.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const r = receiptOf(x, v.portfolioId)[0];
      if (!r) throw invalid("This portfolio has not been submitted yet");
      return {
        frozen: {
          items: r.snapshot.items,
          contentSha256: r.contentSha256,
          portfolioId: v.portfolioId,
          declarations: r.snapshot.declarations ?? [],
        },
        current: itemsOf(x, v.portfolioId),
        currentDeclarations: r.snapshot.declarations ?? [],
      };
    },
    summarise: (o) =>
      yesNo(
        o.intact,
        "Nothing has changed since submission.",
        "The portfolio differs from what was submitted.",
        undefined,
        [
          ...(o.added.length ? [{ title: "Added", items: o.added }] : []),
          ...(o.removed.length ? [{ title: "Removed", items: o.removed }] : []),
          ...(o.modified.length ? [{ title: "Changed", items: o.modified }] : []),
        ],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
    expect: "refuse",
  },
  {
    code: "POE-SUB-011",
    screen: "assign",
    group: "queues",
    title: "Assign submissions to reviewers",
    personas: ["coordinator"],
    purpose:
      "Proposes reviewers for submitted portfolios, preferring the previous assessor for continuity.",
    fields: [
      F.portfolio({ id: "portfolioIds", label: "Submissions", multi: true }),
      F.yes("preferContinuity", "Prefer the previous assessor"),
    ],
    build: (v, x) => ({
      submissions: (v.portfolioIds as string[]).map((id) => {
        const p = x.portfolio(id);
        return {
          portfolioId: id,
          learnerId: p.learnerId,
          qualificationId: p.qualificationId,
          unitCodes: x
            .units()
            .filter((u) => (p.unitIds ?? []).includes(u.id))
            .map((u) => u.code),
          previousAssessorId: p.assessorId,
        };
      }),
      reviewers: x.c.app.store
        .list<any>(C.staff, (s) => (s.roles ?? []).includes("internal_assessor"))
        .map((r) => ({
          id: r.doc.id,
          status: r.doc.active === false ? "suspended" : "active",
          qualificationIds: ["Q1"],
          open: x.c.app.store.list<any>(
            C.review,
            (q) => q.assessorId === r.doc.id && q.status === "open",
          ).length,
          capacity: r.doc.capacity ?? 0,
          conflictLearnerIds: r.doc.conflictsWith ?? [],
        })),
      preferContinuity: !!v.preferContinuity,
    }),
    sample: (s) => ({ portfolioIds: [s.portfolio], preferContinuity: true }),
  },
  {
    code: "POE-SUB-012",
    screen: "assign",
    group: "queues",
    title: "Order the review queue",
    personas: ["assessor", "coordinator"],
    purpose:
      "Scores submitted portfolios by waiting time, due date, resubmission and the learner’s last attempt, with reasons.",
    fields: [],
    build: (_v, x) => ({
      items: visiblePortfolios(x.c)
        .filter((p) => ["submitted", "under_review"].includes(p.state))
        .map((p) => ({
          id: p.id,
          submittedAt: (p as PortfolioDoc).submittedAt ?? p.createdAt,
          dueAt: (p as PortfolioDoc).dueAt,
          resubmission: p.stateHistory.some((h) => h.to === "returned"),
          itemCount: x.evidenceOf(p.id).length,
        })),
      asOf: at(x),
    }),
    sample: () => ({}),
  },
  {
    code: "POE-SUB-013",
    screen: "assess",
    group: "submission",
    title: "Request additional evidence",
    personas: ["assessor"],
    purpose:
      "Return the portfolio with a specific request, fair notice and a cap on open requests.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.criteria(),
      F.area("description", "What is needed", { min: 10 }),
      F.date("dueOn", "Due on"),
      F.many("kinds", "Accepted kinds", ["image", "video", "document", "witness_statement"], {
        required: false,
      }),
    ],
    build: (v, x) => ({
      portfolioState: x.portfolio(v.portfolioId).state,
      portfolioCriterionIds: x.criteria().map((k) => k.id),
      request: {
        criterionIds: v.criterionIds,
        description: v.description,
        dueOn: v.dueOn,
        acceptableEvidenceKinds: v.kinds,
      },
      openRequests: x.recs("more-evidence", (d) => d.portfolioId === v.portfolioId && d.open)
        .length,
      maxOpenRequests: 3,
      minNoticeDays: 3,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      unitId: s.unit,
      criterionIds: s.criteria.slice(0, 1),
      description: "A photo of the finished joint",
      dueOn: s.inDays(14),
    }),
    expect: "refuse",
  },
  {
    code: "POE-SUB-014",
    screen: "assess",
    group: "submission",
    title: "Return part of a portfolio",
    personas: ["assessor"],
    purpose:
      "Accept some items and return others in one step. The learner gets a message for each returned item.",
    fields: [
      F.portfolio(),
      F.rows("items", "Items", [
        F.evidence(),
        F.pick("decision", "Decision", ["accept", "return", "reject"]),
        F.text("comment", "Comment", { required: false }),
      ]),
    ],
    build: (v, x) => ({ items: v.items, portfolioState: x.portfolio(v.portfolioId).state }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      items: [{ evidenceId: s.evidence, decision: "accept" }],
    }),
    expect: "refuse",
  },
  {
    code: "POE-SUB-015",
    screen: "assess",
    group: "submission",
    title: "Compare two versions",
    personas: ["learner", "assessor", "verifier", "trainer", "coordinator"],
    purpose:
      "Shows what was added, removed or changed between the last submission and the portfolio now.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const r = receiptOf(x, v.portfolioId)[0];
      const prev = r
        ? r.snapshot.items.map((i: any) => ({
            evidenceId: i.evidenceId,
            sha256: i.sha256,
            folioRef: i.folioRef,
          }))
        : [];
      return {
        previous: prev,
        current: itemsOf(x, v.portfolioId).map((i) => ({
          evidenceId: i.evidenceId,
          sha256: i.sha256,
          folioRef: i.folioRef,
        })),
      };
    },
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-SUB-017",
    screen: "assign",
    group: "deadlines",
    title: "Deadlines and overdue work",
    personas: ["learner", "assessor", "trainer", "verifier", "coordinator", "admin"],
    purpose:
      "Which portfolios are overdue, due soon or on track, counting any extension that was granted.",
    fields: [F.num("dueSoonDays", "Due soon means within (days)", { min: 1, max: 60, initial: 7 })],
    build: (v, x) => ({
      items: visiblePortfolios(x.c)
        .filter((p) => (p as PortfolioDoc).dueAt)
        .map((p) => ({
          portfolioId: p.id,
          dueAt: (p as PortfolioDoc).dueAt!,
          state: p.state,
          extensionUntil: x.rec("extension", p.id)?.doc.newDue,
        })),
      asOf: at(x),
      dueSoonDays: v.dueSoonDays,
    }),
    summarise: (o) =>
      sum(
        o.length
          ? `${o.filter((r: any) => r.status === "overdue").length} overdue, ${o.filter((r: any) => r.status === "due_soon").length} due soon.`
          : "No portfolio has a deadline.",
        o.some((r: any) => r.status === "overdue") ? "warning" : "success",
        undefined,
        o.length
          ? [
              {
                title: "Portfolios",
                items: o.map(
                  (r: any) =>
                    `${r.portfolioId}: ${r.status.replace("_", " ")} (due ${String(r.effectiveDue).slice(0, 10)})`,
                ),
              },
            ]
          : [],
      ),
    sample: () => ({ dueSoonDays: 7 }),
  },
  {
    code: "POE-SUB-018",
    screen: "assign",
    group: "deadlines",
    title: "Grant a deadline extension",
    personas: ["coordinator", "admin"],
    purpose:
      "Limits the number and length of extensions. The new deadline is kept and used by the overdue view.",
    fields: [
      F.portfolio(),
      F.date("requestedUntil", "New deadline"),
      F.area("reason", "Reason", { min: 10 }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const prior = x.recs("extension-log", (d) => d.portfolioId === p.id).length;
      return {
        currentDue: String((p as PortfolioDoc).dueAt ?? `${days(x, 0)}`).slice(0, 10),
        requestedUntil: v.requestedUntil,
        reason: v.reason,
        priorExtensions: prior,
        maxExtensions: 2,
        maxDaysPerExtension: 30,
        learnerId: p.learnerId,
      };
    },
    save: (o, v, x) => {
      x.putRec("extension", v.portfolioId, {
        portfolioId: v.portfolioId,
        newDue: o.extension.newDue,
      });
      x.putRec("extension-log", `${v.portfolioId}:${o.extension.extensionNo}`, {
        portfolioId: v.portfolioId,
        ...o.extension,
      });
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      requestedUntil: s.inDays(10),
      reason: "Learner was unwell for a week",
    }),
  },
  {
    code: "POE-SUB-019",
    screen: "assign",
    group: "deadlines",
    title: "Record a submission exception",
    personas: ["coordinator", "admin"],
    purpose:
      "For late submission, a missing evidence type, an unaccepted format or a technical failure, with conditions.",
    fields: [
      F.learner(),
      F.pick("kind", "Kind", [
        "late_submission",
        "missing_evidence_type",
        "format_not_accepted",
        "technical_failure",
      ]),
      F.area("reason", "Reason", { min: 10 }),
      F.date("requestedUntil", "Until", { required: false }),
    ],
    build: (v, x) => ({
      exception: {
        learnerId: v.learnerId,
        kind: v.kind,
        reason: v.reason,
        supportingRefs: [],
        requestedUntil: v.requestedUntil,
      },
      decisionMaker: { id: x.actorId },
      priorExceptions: x.recs("exception", (d) => d.learnerId === v.learnerId).length,
      maxExceptions: 3,
    }),
    save: (o, v, x) => {
      x.putRec("exception", `${v.learnerId}:${x.now.getTime()}`, o.record);
    },
    sample: (s) => ({
      learnerId: s.learner,
      kind: "technical_failure",
      reason: "The upload failed three times in the lab",
    }),
  },
  {
    code: "POE-SUB-020",
    screen: "assess",
    group: "submission",
    title: "Write the outcome message to the learner",
    personas: ["assessor", "coordinator"],
    purpose:
      "Plain language, no internal reasoning, appeal rights when the outcome is adverse, and “provisional” where it applies.",
    fields: [
      F.portfolio(),
      F.pick("outcome", "Outcome", [
        "competent",
        "not_yet_competent",
        "returned_for_more_evidence",
      ]),
      F.area("feedbackSummary", "Summary for the learner", { required: false }),
      F.yes("provisional", "This is provisional"),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        learnerId: p.learnerId,
        notice: {
          portfolioId: p.id,
          learnerName: x.nameOf(p.learnerId),
          outcome: v.outcome,
          unitTitles: x
            .units()
            .filter((u) => (p.unitIds ?? []).includes(u.id))
            .map((u) => u.title),
          feedbackSummary: v.feedbackSummary,
          nextStepsUrl: "/feedback",
          appealDeadline: days(x, 14),
          provisional: !!v.provisional,
        },
      };
    },
    summarise: (o) =>
      sum(
        "Message is ready.",
        "success",
        [
          ["To", o.to],
          ["Subject", o.subject],
        ],
        [{ title: "Message", items: String(o.body).split("\n").filter(Boolean).slice(0, 8) }],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      outcome: "competent",
      feedbackSummary: "Well done on accurate measuring.",
    }),
  },
  {
    code: "POE-SUB-023",
    screen: "assess",
    group: "submission",
    title: "Final readiness review",
    personas: ["coordinator", "assessor"],
    purpose: "Every blocker must be fixed or waived with a reason by someone other than you.",
    fields: [
      F.rows(
        "blockers",
        "Blockers",
        [F.text("id", "Id"), F.text("description", "What is blocking")],
        {
          required: false,
        },
      ),
      F.rows(
        "waivers",
        "Waivers",
        [
          F.text("blockerId", "Blocker id"),
          F.text("reason", "Reason"),
          F.staff({ id: "approvedBy", label: "Approved by" }),
        ],
        { required: false },
      ),
      F.learner(),
      F.yes("checklistConfirmed", "I went through the checklist"),
    ],
    build: (v, x) => ({
      blockers: v.blockers ?? [],
      waivers: v.waivers ?? [],
      reviewerId: x.actorId,
      learnerId: v.learnerId,
      checklistConfirmed: !!v.checklistConfirmed,
    }),
    sample: (s) => ({ learnerId: s.learner, checklistConfirmed: true }),
  },
  {
    code: "POE-REF-009",
    screen: "assess",
    group: "feedback",
    title: "Comment on a reflection",
    personas: ["assessor", "trainer", "verifier"],
    purpose:
      "Comments are added, never edited, and sit beside the learner’s own words without changing them.",
    fields: [
      F.learner(),
      F.text("reflectionVersionId", "Reflection version", { initial: "v1" }),
      F.area("text", "Your comment", { min: 5, max: 600 }),
      F.yes("locked", "The reflection is locked"),
    ],
    build: (v, x) => ({
      comments: x
        .recs(
          "reflection-comment",
          (d) => d.reflectionVersionId === `${v.learnerId}:${v.reflectionVersionId}`,
        )
        .map((r) => r.doc),
      reflectionVersionId: `${v.learnerId}:${v.reflectionVersionId}`,
      reflectionLocked: !!v.locked,
      text: v.text,
      id: `RC-${x.now.getTime()}`,
    }),
    save: (o, v, x) => {
      const c = o.comments[o.comments.length - 1];
      x.putRec("reflection-comment", c.id, { ...c, by: x.actorId, at: at(x) });
    },
    sample: (s) => ({
      learnerId: s.learner,
      reflectionVersionId: "v1",
      text: "Good thinking about the safety steps",
      locked: false,
    }),
    expect: "refuse",
  },
];
void days;
