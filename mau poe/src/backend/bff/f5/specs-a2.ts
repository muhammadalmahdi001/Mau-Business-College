import { invalid } from "../../core/service";
import { appendLink, type ChainLink } from "../../core/chain";
import * as F from "./fields";
import { at, days, portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Assessor review queue, part two (annotations, interviews, declarations, recommendations) and evidence quality. */

const ASSESSOR = ["assessor"] as const;
const COMPETENT = ["competent", "c"];
const decisionRows = (x: X, portfolioId: string) =>
  x.decisions(portfolioId).filter((d) => d.criterionId);
const evidenceFacts = (x: X, ids: string[]) => ids.map((id) => x.evidence(id));

export const SPECS_A2: Feature[] = [
  {
    code: "POE-ASSR-015",
    screen: "assess",
    group: "records",
    title: "Annotate evidence",
    personas: [...ASSESSOR],
    purpose:
      "Pin a note to a page, a part of a picture or a moment in a recording. Anchors outside the evidence are refused.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.area("text", "Your note", { max: 800 }),
      F.pick("visibility", "Who can read it", [
        ["learner_visible", "The learner and staff"],
        ["internal", "Staff only"],
      ]),
      F.num("page", "Page", { required: false, min: 1 }),
      F.num("startSec", "From (seconds)", { required: false, min: 0 }),
      F.num("endSec", "To (seconds)", { required: false, min: 0 }),
      F.lines("region", "Region of a picture: left, top, width, height", {
        required: false,
        help: "Four numbers from 0 to 1, one per line",
      }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      const kind = (
        ["document", "image", "audio", "video"].includes(e.kind)
          ? e.kind
          : e.mime.startsWith("image/")
            ? "image"
            : "document"
      ) as string;
      const prev = x.recs("annotation", (d) => d.evidenceId === e.id).length;
      return {
        evidence: {
          id: e.id,
          kind,
          status: e.status,
          pageCount: kind === "document" ? 50 : undefined,
          durationSec: kind === "audio" || kind === "video" ? 3600 : undefined,
        },
        text: v.text,
        visibility: v.visibility,
        anchor: {
          page: v.page,
          startSec: v.startSec,
          endSec: v.endSec,
          region:
            v.region?.length === 4
              ? {
                  x: Number(v.region[0]),
                  y: Number(v.region[1]),
                  w: Number(v.region[2]),
                  h: Number(v.region[3]),
                }
              : undefined,
        },
        previousVersion: prev || undefined,
      };
    },
    save: (o, _v, x) => {
      x.putRec(
        "annotation",
        `${o.record.evidenceId}:${o.record.version}:${x.now.getTime()}`,
        o.record,
      );
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      text: "The mark-out line is clear here",
      visibility: "learner_visible",
      region: ["0.1", "0.1", "0.5", "0.4"],
    }),
  },
  {
    code: "POE-ASSR-016",
    screen: "assess",
    group: "feedback",
    title: "Check your feedback before you send it",
    personas: [...ASSESSOR, "trainer"],
    purpose:
      "Feedback should be specific, tied to criteria and, if the learner is not yet competent, say what to do next.",
    fields: [
      F.area("text", "Feedback", { min: 20 }),
      F.pick("kind", "Kind", ["formative", "summative"]),
      F.criterion({
        id: "criterionRefs",
        label: "Criteria it refers to",
        multi: true,
        required: false,
      }),
      F.lines("nextSteps", "Next steps", { required: false }),
      F.yes("notYet", "The outcome is not yet competent"),
    ],
    build: (v) => ({
      text: v.text,
      kind: v.kind,
      criterionRefs: v.criterionRefs ?? [],
      nextSteps: v.nextSteps ?? [],
      outcomeIsCompetent: !v.notYet,
      minWords: 10,
    }),
    summarise: (o) =>
      yesNo(
        o.acceptable,
        `Good to send (${o.status}).`,
        "Not ready to send yet.",
        [
          ["Words", String(o.wordCount)],
          ["Words per sentence", String(o.wordsPerSentence)],
        ],
        o.problems.length ? [{ title: "To fix", items: o.problems }] : [],
      ),
    sample: (s) => ({
      text: "You measured the plank accurately and marked the line clearly. Check the square against the edge next time.",
      kind: "formative",
      criterionRefs: s.criteria.slice(0, 1),
      nextSteps: ["Re-mark the second line"],
    }),
  },
  {
    code: "POE-ASSR-017",
    screen: "assess",
    group: "records",
    title: "Record an assessment interview",
    personas: [...ASSESSOR],
    purpose:
      "Keeps a record of the interview, the criteria discussed and whether the learner has seen it.",
    fields: [
      F.learner(),
      F.date("heldOn", "Held on"),
      F.pick("mode", "How", ["in_person", "phone", "video"]),
      F.num("durationMin", "Minutes", { min: 5, max: 240, initial: 20 }),
      F.yes("identityConfirmed", "I confirmed who the learner is"),
      F.rows("topics", "Topics", [
        F.criterion(),
        F.text("summary", "What was said"),
        F.yes("satisfactory", "Answer was satisfactory"),
      ]),
      F.yes("learnerAcknowledged", "The learner has seen this record"),
    ],
    build: (v) => ({
      learnerId: v.learnerId,
      heldOn: v.heldOn,
      mode: v.mode,
      durationMin: v.durationMin,
      identityConfirmed: !!v.identityConfirmed,
      topics: (v.topics as any[]).map((t) => ({
        criterionId: t.criterionId,
        summary: t.summary,
        satisfactory: !!t.satisfactory,
      })),
      learnerAcknowledged: !!v.learnerAcknowledged,
    }),
    save: (o, v, x) => {
      x.putRec("interview", `${v.learnerId}:${v.heldOn}`, o.record);
    },
    summarise: (o) =>
      sum(
        "Interview recorded.",
        "success",
        [["Satisfactory criteria", String(o.record.satisfactoryCriteria.length)]],
        o.record.furtherNeeded.length
          ? [{ title: "Still needed", items: o.record.furtherNeeded }]
          : [],
      ),
    sample: (s) => ({
      learnerId: s.learner,
      heldOn: s.today,
      mode: "in_person",
      durationMin: 20,
      identityConfirmed: true,
      topics: [
        {
          criterionId: s.criteria[0],
          summary:
            "Explained clearly how to check that a marked line is square using the try square and the edge",
          satisfactory: true,
        },
      ],
      learnerAcknowledged: true,
    }),
  },
  {
    code: "POE-ASSR-018",
    screen: "assess",
    group: "records",
    title: "Sign an assessor declaration",
    personas: [...ASSESSOR],
    purpose:
      "Declare that you are impartial, have reviewed authenticity, or have a conflict of interest. A conflict means you must be reassigned.",
    fields: [
      F.learner(),
      F.pick("type", "Declaration", [
        ["impartiality", "I am impartial"],
        ["authenticity_reviewed", "I have reviewed authenticity"],
        ["conflict_of_interest", "I have a conflict of interest"],
      ]),
      F.area("statement", "Statement", { min: 20 }),
      F.yes("hasConflict", "There is a conflict"),
      F.text("conflictDetails", "Details of the conflict", { required: false }),
    ],
    build: (v, x) => ({
      declaration: {
        type: v.type,
        statement: v.statement,
        learnerId: v.learnerId,
        hasConflict: !!v.hasConflict,
        conflictDetails: v.conflictDetails,
      },
      assessorId: x.actorId,
    }),
    save: (o, v, x) => {
      x.putRec("declaration", `${x.actorId}:${v.learnerId}:${v.type}`, o.record);
      if (o.record.hasConflict) {
        const cur = x.rec("coi", x.actorId)?.doc.mustRecuse ?? [];
        x.putRec("coi", x.actorId, {
          assessorId: x.actorId,
          declaredOn: x.today,
          mustRecuse: [...new Set([...cur, v.learnerId])],
        });
      }
    },
    summarise: (o) =>
      sum(
        o.record.reassignRequired
          ? "Recorded. You must be reassigned for this learner."
          : "Declaration recorded.",
        o.record.reassignRequired ? "warning" : "success",
      ),
    sample: (s) => ({
      learnerId: s.learner,
      type: "impartiality",
      statement: "I have no relationship with this learner",
    }),
  },
  {
    code: "POE-ASSR-019",
    screen: "assess",
    group: "recommend",
    title: "Recommend reassessment",
    personas: [...ASSESSOR],
    purpose:
      "When criteria are not yet met, recommends which to reassess and on what conditions, within the attempts allowed.",
    fields: [
      F.portfolio(),
      F.num("attemptsUsed", "Attempts used", { min: 0, max: 10 }),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 10, initial: 3 }),
      F.yes("remediationDone", "The learner has finished the agreed extra work"),
    ],
    build: (v, x) => ({
      decisions: decisionRows(x, v.portfolioId).map((d) => ({
        criterionId: d.criterionId!,
        outcome: d.outcome,
      })),
      attemptsUsed: v.attemptsUsed,
      maxAttempts: v.maxAttempts,
      competentValues: COMPETENT,
      remediationDone: !!v.remediationDone,
    }),
    summarise: (o) =>
      o.recommendation
        ? sum(
            `Reassess ${o.recommendation.scope.length} criteria (attempt ${o.recommendation.attemptNo}).`,
            "warning",
            [["Last attempt", o.recommendation.lastAttempt ? "Yes" : "No"]],
            o.recommendation.conditions.length
              ? [{ title: "Conditions", items: o.recommendation.conditions }]
              : [],
          )
        : sum(o.reason || "No reassessment is needed.", "success"),
    sample: (s) => ({ portfolioId: s.portfolio, attemptsUsed: 0, maxAttempts: 3 }),
  },
  {
    code: "POE-ASSR-020",
    screen: "assess",
    group: "recommend",
    title: "Recommend a unit outcome",
    personas: [...ASSESSOR],
    purpose:
      "Derived only from your criterion decisions: any not-yet-competent or undecided required criterion blocks “competent”.",
    fields: [F.portfolio(), F.unit()],
    build: (v, x) => {
      const ks = x.criteria(v.unitId);
      return {
        requiredCriterionIds: ks.filter((k) => k.mandatory !== false).map((k) => k.id),
        decisions: decisionRows(x, v.portfolioId).map((d) => ({
          criterionId: d.criterionId!,
          outcome: d.outcome,
          status: d.status,
        })),
        competentValues: COMPETENT,
      };
    },
    summarise: (o) =>
      sum(
        o.recommendation.replace(/_/g, " ").replace(/^./, (s: string) => s.toUpperCase()) + ".",
        o.recommendation === "competent" ? "success" : "warning",
        undefined,
        o.reasons.length ? [{ title: "Reasons", items: o.reasons }] : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit }),
  },
  {
    code: "POE-ASSR-021",
    screen: "assess",
    group: "recommend",
    title: "Record a not-yet-competent outcome",
    personas: [...ASSESSOR],
    purpose:
      "Names the gaps, gives feedback, and sets a realistic reassessment plan with attempts remaining.",
    fields: [
      F.rows("gaps", "Gaps", [F.criterion(), F.text("description", "What is missing")]),
      F.area("feedback", "Feedback to the learner", { min: 20 }),
      F.area("plan", "Reassessment plan", { min: 10 }),
      F.date("earliestOn", "Earliest reassessment"),
      F.num("attemptNo", "This is attempt", { min: 1, max: 10, initial: 1 }),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 10, initial: 3 }),
    ],
    build: (v, x) => ({
      outcome: "not_yet_competent",
      notYetValues: ["not_yet_competent", "nyc"],
      gaps: v.gaps,
      feedback: v.feedback,
      reassessment: {
        plan: v.plan,
        earliestOn: v.earliestOn,
        attemptNo: v.attemptNo,
        maxAttempts: v.maxAttempts,
      },
      asOf: x.today,
    }),
    sample: (s) => ({
      gaps: [{ criterionId: s.criteria[0], description: "Marks are not square to the edge" }],
      feedback:
        "The measurements are right but the lines are not square. Practise with the try square.",
      plan: "Practise marking out, then repeat the task at the bench",
      earliestOn: s.inDays(7),
      attemptNo: 1,
      maxAttempts: 3,
    }),
  },
  {
    code: "POE-ASSR-029",
    screen: "assess",
    group: "feedback",
    title: "Acknowledge feedback",
    personas: ["learner"],
    purpose:
      "Tell your assessor you have read the feedback and whether you agree. If you disagree you are told how to appeal.",
    fields: [
      F.portfolio(),
      F.pick("agree", "Do you agree?", [
        ["yes", "Yes, I agree"],
        ["no", "No, I disagree"],
      ]),
      F.text("comment", "Comment", { required: false }),
    ],
    build: (v, x) => ({
      feedback: {
        id: `FB-${v.portfolioId}`,
        learnerId: x.actorId,
        issuedAt: new Date(x.now.getTime() - 86_400_000).toISOString(),
      },
      response: { agree: v.agree === "yes", comment: v.comment },
    }),
    summarise: (o) =>
      sum(
        "Thank you. Your answer is recorded.",
        "success",
        undefined,
        o.appealAdvised
          ? [{ title: "Next", items: ["You can appeal this decision from the Appeals page."] }]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, agree: "yes" }),
  },
  {
    code: "POE-ASSR-030",
    screen: "assess",
    group: "recommend",
    title: "Recommend, then hand to an authorised decider",
    personas: [...ASSESSOR, "verifier", "coordinator"],
    purpose:
      "Your output is a recommendation. Promoting it to a final decision needs someone else where policy requires.",
    fields: [
      F.portfolio(),
      F.pick("outcome", "Recommended outcome", ["competent", "not_yet_competent"]),
      F.area("rationale", "Rationale", { min: 10 }),
      F.evidenceMany({ required: false }),
      F.yes("promote", "Promote to final"),
      F.yes("independent", "Policy needs an independent approver"),
    ],
    build: (v, x) => ({
      decision: {
        id: `REC-${v.portfolioId}-${x.now.getTime()}`,
        portfolioId: v.portfolioId,
        outcome: v.outcome,
        decidedBy: x.actorId,
        decidedAt: at(x),
        rationale: v.rationale,
        evidenceIds: v.evidenceIds ?? [],
        status: "recommended",
      },
      promote: !!v.promote,
      requireIndependentApproval: !!v.independent,
    }),
    summarise: (o) =>
      sum(
        o.status === "final" ? "Promoted to a final decision." : "Saved as a recommendation.",
        "success",
        [["Status", o.status]],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      outcome: "competent",
      rationale: "All criteria met on accepted evidence",
    }),
  },

  /* ---------------------------------------------------------------- evidence quality */
  {
    code: "POE-QUAL-001",
    screen: "quality",
    group: "judge",
    title: "Check validity against the criteria",
    personas: ["trainer", "assessor"],
    purpose:
      "For each criterion: which items count, which are set aside and why (wrong kind, too old, simulated, not individual).",
    fields: [F.portfolio(), F.date("asOf", "As at", { required: false })],
    build: (v) => ({
      portfolioId: v.portfolioId,
      asOf: v.asOf ? `${v.asOf}T00:00:00Z` : undefined,
    }),
    summarise: (o) =>
      sum(
        `${o.validPct}% of criteria have valid evidence.`,
        o.validPct === 100 ? "success" : "warning",
        undefined,
        [
          {
            title: "By criterion",
            items: o.criteria.map(
              (k: any) =>
                `${k.criterionId}: ${k.valid ? "valid" : `needs ${k.needs} more`}${k.setAside.length ? ` (${k.setAside.length} set aside)` : ""}`,
            ),
          },
        ],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-QUAL-002",
    screen: "quality",
    group: "judge",
    title: "Check there is enough evidence",
    personas: ["trainer", "assessor"],
    purpose:
      "Per criterion: enough items, from enough different sources, and at least one observed where required.",
    fields: [
      F.portfolio(),
      F.rows("rules", "What each criterion needs", [
        F.criterion(),
        F.num("minItems", "At least", { min: 1, max: 10, initial: 1 }),
        F.num("minDistinctSources", "From different sources", { required: false, min: 1, max: 5 }),
        F.yes("requireObservedItem", "One must be observed"),
      ]),
    ],
    build: (v, x) => ({
      rules: (v.rules as any[]).map((r) => ({
        criterionId: r.criterionId,
        minItems: r.minItems,
        minDistinctSources: r.minDistinctSources,
        requireObservedItem: !!r.requireObservedItem,
      })),
      evidence: x.evidenceOf(v.portfolioId),
      observedKinds: ["video", "observation"],
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      rules: [{ criterionId: s.criteria[0], minItems: 1 }],
    }),
  },
  {
    code: "POE-QUAL-003",
    screen: "quality",
    group: "judge",
    title: "Check evidence is recent enough",
    personas: ["assessor"],
    purpose: "Age of each item against the time limit, with different limits per kind if you want.",
    fields: [
      F.portfolio(),
      F.num("maxAgeDays", "Maximum age (days)", { min: 1, max: 3650, initial: 365 }),
    ],
    build: (v, x) => ({
      evidence: x.evidenceOf(v.portfolioId),
      maxAgeDays: v.maxAgeDays,
      asOf: at(x),
    }),
    summarise: (o) =>
      sum(
        `${o.filter((r: any) => r.current).length} of ${o.length} item(s) are current.`,
        o.some((r: any) => r.expired) ? "warning" : "success",
        undefined,
        o.length
          ? [
              {
                title: "Items",
                items: o.map(
                  (r: any) => `${r.evidenceId}: ${r.ageDays} days old (limit ${r.limitDays})`,
                ),
              },
            ]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, maxAgeDays: 365 }),
  },
  {
    code: "POE-QUAL-004",
    screen: "quality",
    group: "authenticity",
    title: "Check authenticity signals",
    personas: ["assessor"],
    purpose:
      "An advisory score from independent signals (duplicate files, dates that do not fit, unexpected uploader). It never rejects anything.",
    fields: [F.portfolio(), F.evidence()],
    build: (v) => ({ evidenceId: v.evidenceId }),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence }),
    expect: "refuse",
  },
  {
    code: "POE-QUAL-005",
    screen: "quality",
    group: "judge",
    title: "Record your reasoning",
    personas: ["assessor"],
    purpose:
      "For each of validity, sufficiency, authenticity and currency, say pass or fail and why, then your overall call. Inconsistent calls are flagged.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("overall", "Overall", ["accept", "return", "reject"]),
      ...(["validity", "sufficiency", "authenticity", "currency"] as const).flatMap((d) => [
        F.yes(`${d}Pass`, `${d[0].toUpperCase()}${d.slice(1)}: passes`),
        F.text(`${d}Why`, `${d[0].toUpperCase()}${d.slice(1)}: reasoning`, { min: 5 }),
      ]),
    ],
    build: (v) => ({
      evidenceId: v.evidenceId,
      overall: v.overall,
      judgements: Object.fromEntries(
        (["validity", "sufficiency", "authenticity", "currency"] as const).map((d) => [
          d,
          { pass: !!v[`${d}Pass`], reasoning: v[`${d}Why`] },
        ]),
      ),
    }),
    save: (o, _v, x) => {
      x.putRec("quality-reasoning", `${o.record.evidenceId}:${x.now.getTime()}`, o.record);
    },
    summarise: (o) =>
      yesNo(
        o.consistent,
        "Recorded. Your reasoning is consistent.",
        "Recorded, but your calls do not match your overall decision.",
        undefined,
        o.problems.length ? [{ title: "Check", items: o.problems }] : [],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      overall: "accept",
      validityPass: true,
      validityWhy: "Shows the task",
      sufficiencyPass: true,
      sufficiencyWhy: "Two views",
      authenticityPass: true,
      authenticityWhy: "Seen being made",
      currencyPass: true,
      currencyWhy: "This term",
    }),
  },
  {
    code: "POE-QUAL-006",
    screen: "quality",
    group: "judge",
    title: "Use an evidence-quality checklist",
    personas: ["assessor"],
    purpose: "Weighted checklist with mandatory items and a pass mark.",
    fields: [
      F.rows("answers", "Checklist", [
        F.text("label", "Check"),
        F.yes("mandatory", "Mandatory"),
        F.num("weight", "Weight", { min: 1, max: 10, initial: 1 }),
        F.pick("answer", "Answer", ["yes", "no"]),
      ]),
      F.num("passMarkPct", "Pass mark (%)", { min: 1, max: 100, initial: 70 }),
    ],
    build: (v) => {
      const rows = v.answers as any[];
      return {
        checklist: rows.map((r, i) => ({
          id: `q${i}`,
          label: r.label,
          mandatory: !!r.mandatory,
          weight: r.weight,
        })),
        answers: Object.fromEntries(rows.map((r, i) => [`q${i}`, r.answer === "yes"])),
        passMarkPct: v.passMarkPct,
      };
    },
    sample: () => ({
      answers: [
        { label: "Clear photo", mandatory: true, weight: 2, answer: "yes" },
        { label: "Dated", weight: 1, answer: "yes" },
      ],
      passMarkPct: 70,
    }),
  },
  {
    code: "POE-QUAL-007",
    screen: "quality",
    group: "authenticity",
    title: "Verify authenticity by hand",
    personas: ["assessor"],
    purpose:
      "Record how you verified an item (sighted the original, interviewed the learner …). The strength depends on the methods used.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.many("methods", "How you checked", [
        "original_sighted",
        "learner_interview",
        "witness_confirmation",
        "hash_match",
        "supervisor_confirmation",
        "work_demonstrated_again",
      ]),
      F.pick("outcome", "Outcome", ["verified", "not_verified", "inconclusive"]),
      F.area("notes", "Notes", { min: 5 }),
    ],
    build: (v, x) => ({
      evidenceId: v.evidenceId,
      uploaderId: x.evidence(v.evidenceId).learnerId,
      methods: v.methods,
      outcome: v.outcome,
      notes: v.notes,
    }),
    save: (o, _v, x) => {
      x.putRec("authenticity", o.record.evidenceId, o.record);
    },
    summarise: (o) =>
      sum(
        `Recorded: ${o.record.outcome.replace("_", " ")} (${o.record.strength} check).`,
        o.record.outcome === "verified" ? "success" : "warning",
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      methods: ["original_sighted"],
      outcome: "verified",
      notes: "Saw the piece at the bench",
    }),
  },
  {
    code: "POE-QUAL-008",
    screen: "quality",
    group: "authenticity",
    title: "Confirm a learner’s identity",
    personas: ["assessor"],
    purpose:
      "Record how identity was confirmed. Document numbers are masked and only the last four characters are kept.",
    fields: [
      F.learner(),
      F.rows("checks", "Checks made", [
        F.pick("method", "Method", [
          "national_id_sighted",
          "student_card_sighted",
          "host_biometric",
          "supervisor_attestation",
          "known_to_assessor",
        ]),
        F.text("documentNo", "Document number", { required: false }),
      ]),
      F.yes("highStakes", "This is for a final or high-stakes assessment"),
    ],
    build: (v) => ({ learnerId: v.learnerId, checks: v.checks, highStakes: !!v.highStakes }),
    save: (o, _v, x) => {
      x.putRec("identity-check", o.record.learnerId, o.record);
    },
    sample: (s) => ({
      learnerId: s.learner,
      checks: [{ method: "student_card_sighted", documentNo: "R-0001" }],
      highStakes: false,
    }),
  },
  {
    code: "POE-QUAL-011",
    screen: "quality",
    group: "authenticity",
    title: "Check the dates and file type agree",
    personas: ["assessor"],
    purpose:
      "Looks for dates that do not fit (collected after upload, outside the placement) and file types that do not match what was declared.",
    fields: [
      F.date("declaredCollectedAt", "Declared collection date"),
      F.date("fileCreatedAt", "File created", { required: false }),
      F.date("uploadedAt", "Uploaded"),
      F.text("declaredMime", "Declared type", { initial: "image/png" }),
      F.text("sniffedMime", "Detected type", { required: false }),
      F.date("placementStart", "Placement start", { required: false }),
      F.date("placementEnd", "Placement end", { required: false }),
    ],
    build: (v) => ({ ...v }),
    summarise: (o) =>
      yesNo(
        !o.requiresHumanReview,
        "No inconsistencies found.",
        "Please look at these.",
        undefined,
        o.findings.length
          ? [
              {
                title: "Findings",
                items: o.findings.map((f: any) => `${f.severity}: ${f.message}`),
              },
            ]
          : [],
      ),
    sample: (s) => ({
      declaredCollectedAt: s.inDays(-3),
      uploadedAt: s.inDays(-2),
      declaredMime: "image/png",
      sniffedMime: "image/png",
    }),
  },
  {
    code: "POE-QUAL-012",
    screen: "quality",
    group: "provenance",
    title: "Trace where evidence came from",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Follow the chain from whoever made it to this portfolio, and check the file never changed on the way.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.rows("chain", "Who held it", [
        F.text("from", "From"),
        F.text("to", "To"),
        F.datetime0("at", "When"),
        F.pick("action", "What happened", [
          "created",
          "transferred",
          "uploaded",
          "copied",
          "imported",
        ]),
      ]),
    ],
    build: (v, x) => {
      const sha = x.evidence(v.evidenceId).sha256;
      return {
        evidenceId: v.evidenceId,
        chain: (v.chain as any[]).map((s, i) => ({
          step: i + 1,
          from: s.from,
          to: s.to,
          at: s.at,
          action: s.action,
          sha256: sha,
        })),
        expectedSha256: sha,
      };
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      chain: [
        { from: "learner", to: "phone", at: `${s.inDays(-3)}T08:00:00Z`, action: "created" },
        { from: "phone", to: "portfolio", at: `${s.inDays(-2)}T08:00:00Z`, action: "uploaded" },
      ],
    }),
  },
  {
    code: "POE-QUAL-013",
    screen: "quality",
    group: "provenance",
    title: "Say whether it was your own work or a team’s",
    personas: ["learner", "trainer", "assessor"],
    purpose:
      "Individual work: confirm you did it alone. Team work: name everyone, their share (totalling 100%) and what each did.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("mode", "Who made it", [
        ["individual", "I made it on my own"],
        ["team", "A team made it"],
      ]),
      F.rows(
        "contributors",
        "Team members",
        [
          F.text("name", "Name"),
          F.text("role", "Role"),
          F.num("sharePct", "Share (%)", { min: 1, max: 100 }),
          F.text("statement", "What this person did", { max: 400 }),
        ],
        { required: false },
      ),
    ],
    build: (v) => ({
      evidenceId: v.evidenceId,
      individual: v.mode === "individual",
      confirmSoleAuthorship: v.mode === "individual",
      contributors: v.contributors,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence, mode: "individual" }),
  },
  {
    code: "POE-QUAL-014",
    screen: "quality",
    group: "provenance",
    title: "Find team work without a contribution statement",
    personas: ["assessor", "trainer", "learner", "coordinator"],
    purpose: "Lists team-produced items that still lack a statement of the learner’s own part.",
    fields: [F.portfolio()],
    build: (v, x) => ({ evidence: x.evidenceOf(v.portfolioId) }),
    summarise: (o) =>
      yesNo(
        !o.length,
        "Every team item has a contribution statement.",
        `${o.length} item(s) need a statement.`,
        undefined,
        o.length ? [{ title: "Missing", items: o.map((r: any) => r.evidenceId) }] : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-QUAL-015",
    screen: "quality",
    group: "provenance",
    title: "Supervisor confirmation",
    personas: ["trainer"],
    purpose:
      "A workplace supervisor confirms what the learner did, the hours supervised, and that the learner was present and performed the tasks.",
    fields: [
      F.date("authorisedFrom", "You were authorised from"),
      F.date("placementStart", "Placement start"),
      F.date("placementEnd", "Placement end"),
      F.date("confirmedOn", "Confirmed on"),
      F.lines("tasks", "Tasks the learner did"),
      F.num("hours", "Hours supervised", { min: 1, max: 400 }),
      F.area("statement", "Your statement", { min: 20 }),
      F.yes("present", "The learner was present and did these tasks"),
    ],
    build: (v, x) => ({
      supervisor: { id: x.actorId, authorisedFrom: v.authorisedFrom },
      placement: { start: v.placementStart, end: v.placementEnd },
      confirmation: {
        confirmedOn: v.confirmedOn,
        tasks: v.tasks,
        hoursSupervised: v.hours,
        statement: v.statement,
        learnerPresentAndPerformed: !!v.present,
      },
    }),
    sample: (s) => ({
      authorisedFrom: s.inDays(-90),
      placementStart: s.inDays(-60),
      placementEnd: s.inDays(30),
      confirmedOn: s.inDays(-1),
      tasks: ["Measured and marked boards"],
      hours: 24,
      statement: "Amina worked at the bench under my supervision all week",
      present: true,
    }),
    expect: "refuse",
  },
  {
    code: "POE-QUAL-016",
    screen: "quality",
    group: "authenticity",
    title: "Question the learner to confirm understanding",
    personas: ["assessor"],
    purpose:
      "Rate answers against the model answer. Enough satisfactory answers confirm the learner understands their own work.",
    fields: [
      F.rows("questions", "Questions", [
        F.criterion(),
        F.num("points", "Model-answer points", { min: 1, max: 10 }),
        F.num("covered", "Points the learner covered", { min: 0, max: 10 }),
        F.pick("rating", "Your rating", ["satisfactory", "partial", "unsatisfactory"]),
      ]),
      F.num("satisfactoryPct", "Satisfactory needed (%)", { min: 1, max: 100, initial: 70 }),
    ],
    build: (v) => ({
      questions: (v.questions as any[]).map((q, i) => ({
        id: `Q${i + 1}`,
        criterionId: q.criterionId,
        modelAnswerPoints: Array.from({ length: q.points }, (_, k) => `point ${k + 1}`),
        pointsCovered: q.covered,
        rating: q.rating,
      })),
      minQuestions: 1,
      satisfactoryPct: v.satisfactoryPct,
    }),
    sample: (s) => ({
      questions: [{ criterionId: s.criteria[0], points: 4, covered: 4, rating: "satisfactory" }],
      satisfactoryPct: 70,
    }),
  },
  {
    code: "POE-QUAL-017",
    screen: "quality",
    group: "authenticity",
    title: "Ask for a follow-up demonstration",
    personas: ["assessor"],
    purpose: "When evidence is not enough, ask the learner to show it again, with fair notice.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.unit(),
      F.criteria(),
      F.area("reason", "Why", { min: 10 }),
      F.date("dueOn", "Date", { required: false }),
    ],
    build: (v, x) => ({
      evidenceId: v.evidenceId,
      criterionIds: v.criterionIds,
      reason: v.reason,
      requestedOn: x.today,
      dueOn: v.dueOn,
      minNoticeWorkingDays: 3,
      priorRequests: x.recs("followup", (d) => d.evidenceId === v.evidenceId).length,
      maxRequests: 3,
    }),
    save: (o, _v, x) => {
      x.putRec("followup", `${o.request.evidenceId}:${o.request.requestNo}`, o.request);
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      unitId: s.unit,
      criterionIds: s.criteria.slice(0, 1),
      reason: "Show the joint being cut again",
      dueOn: s.inDays(14),
    }),
  },
  {
    code: "POE-QUAL-018",
    screen: "quality",
    group: "authenticity",
    title: "Handle an authenticity concern",
    personas: ["assessor"],
    purpose:
      "A concern is an inquiry, never a finding. Raise it, look into it, then resolve it or refer it under policy.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("to", "Next step", [
        ["under_inquiry", "Raise a concern and start looking into it"],
        ["resolved", "Resolve it"],
        ["referred", "Refer it under policy"],
      ]),
      F.pick(
        "resolution",
        "Resolution",
        ["concern_not_substantiated", "clarified_no_issue", "substantiated_refer_to_policy"],
        { required: false },
      ),
      F.area("note", "Note", { min: 5 }),
    ],
    build: (v, x) => {
      const cur = x.rec("concern", v.evidenceId)?.doc as any;
      if (!cur || ["resolved", "referred"].includes(cur.status)) {
        if (v.to !== "under_inquiry")
          throw invalid("Raise the concern and start looking into it first");
        return {
          concern: {
            id: `CN-${v.evidenceId}`,
            status: "raised",
            log: [{ at: at(x), by: x.actorId, to: "raised", note: "Concern raised" }],
          },
          to: "under_inquiry",
          note: v.note,
        };
      }
      return { concern: cur, to: v.to, resolution: v.resolution, note: v.note };
    },
    save: (o, v, x) => {
      x.putRec("concern", v.evidenceId, o);
    },
    summarise: (o) =>
      sum(
        `Concern is now ${o.status.replace("_", " ")}.`,
        o.status === "resolved" ? "success" : "warning",
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      to: "under_inquiry",
      note: "The file date does not match the task date",
    }),
  },
  {
    code: "POE-QUAL-020",
    screen: "quality",
    group: "remedy",
    title: "Record why evidence is rejected",
    personas: ["assessor"],
    purpose:
      "Controlled reason code and explanation, with what the learner could do to put it right.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("reasonCode", "Reason", [
        "not_authentic",
        "not_valid",
        "insufficient",
        "not_current",
        "unreadable",
        "wrong_mapping",
        "duplicate",
        "other",
      ]),
      F.area("explanation", "Explanation", { min: 15 }),
      F.text("remediation", "What could put it right", { required: false }),
    ],
    build: (v) => ({
      evidenceId: v.evidenceId,
      reasonCode: v.reasonCode,
      explanation: v.explanation,
      remediation: v.remediation,
    }),
    save: (o, _v, x) => {
      x.putRec("rejection", o.rejection.evidenceId, o.rejection);
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      reasonCode: "unreadable",
      explanation: "The photo is too dark to see the marks",
      remediation: "Take it again in daylight",
    }),
  },
  {
    code: "POE-QUAL-021",
    screen: "quality",
    group: "remedy",
    title: "Remediation tasks",
    personas: ["learner", "assessor", "trainer"],
    purpose:
      "Small tasks that put weak evidence right. Update their status and see which are overdue.",
    fields: [
      F.rows("tasks", "Tasks", [
        F.text("title", "Task"),
        F.date("dueOn", "Due on"),
        F.pick("status", "Status", ["open", "in_progress", "done", "cancelled"]),
      ]),
    ],
    build: (v, x) => ({
      tasks: (v.tasks as any[]).map((t, i) => ({
        id: `T${i + 1}`,
        title: t.title,
        dueOn: t.dueOn,
        status: t.status,
        assigneeId: x.actorId,
      })),
      asOf: x.today,
    }),
    sample: (s) => ({ tasks: [{ title: "Retake the photo", dueOn: s.inDays(5), status: "open" }] }),
  },
  {
    code: "POE-QUAL-022",
    screen: "quality",
    group: "remedy",
    title: "Set a revalidation date",
    personas: ["learner", "trainer", "assessor", "coordinator"],
    purpose:
      "For evidence that goes stale (first-aid certificate, safety induction), record when it must be renewed.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.date("revalidateOn", "Renew by"),
      F.text("reason", "Why", { min: 5, initial: "Certificate expires" }),
    ],
    build: (v) => ({
      op: "set",
      evidenceId: v.evidenceId,
      revalidateOn: v.revalidateOn,
      reason: v.reason,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      revalidateOn: s.inDays(200),
      reason: "Certificate expires",
    }),
  },
  {
    code: "POE-QUAL-023",
    screen: "quality",
    group: "remedy",
    title: "Is this evidence still current?",
    personas: ["learner", "trainer", "assessor", "coordinator"],
    purpose:
      "Shows whether an item is current, expiring, expired or replaced, and which decisions relied on it.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.num("expiringWithinDays", "Warn within (days)", {
        required: false,
        min: 1,
        max: 365,
        initial: 30,
      }),
    ],
    build: (v) => ({
      op: "effective",
      evidenceId: v.evidenceId,
      expiringWithinDays: v.expiringWithinDays,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence }),
  },
  {
    code: "POE-QUAL-025",
    screen: "quality",
    group: "remedy",
    title: "Evidence-quality decision history",
    personas: ["trainer", "assessor", "verifier"],
    purpose:
      "An append-only, tamper-evident list of quality decisions per item, with an optional new entry.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick(
        "status",
        "New entry",
        ["none", "passed", "passed_with_warnings", "failed", "overridden"],
        {
          required: false,
        },
      ),
      F.text("basis", "Basis", { required: false }),
      F.text("overrideReason", "Override reason", { required: false }),
    ],
    build: (v, x) => {
      const chain = (x.rec("quality-chain", v.evidenceId)?.doc.chain ?? []) as Array<
        ChainLink<any>
      >;
      const next =
        v.status && v.status !== "none"
          ? {
              evidenceId: v.evidenceId,
              status: v.status,
              checkedBy: x.actorId,
              basis: v.basis ?? "",
              overrideReason: v.overrideReason,
            }
          : undefined;
      return { history: chain, next };
    },
    save: (o, v, x) => {
      if (o.appended) {
        const chain = (x.rec("quality-chain", v.evidenceId)?.doc.chain ?? []) as any[];
        x.putRec("quality-chain", v.evidenceId, { chain: [...chain, o.appended] });
      }
    },
    summarise: (o) =>
      yesNo(
        o.chainValid,
        `History is intact (${o.entries} entries, now ${String(o.current).replace(/_/g, " ")}).`,
        `History was altered at entry ${o.brokenAt}.`,
        [["Status flips", String(o.flips)]],
      ),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      status: "passed",
      basis: "Checked against the criteria",
    }),
  },
  {
    code: "POE-QUAL-026",
    screen: "quality",
    group: "remedy",
    title: "Override an automatic flag",
    personas: ["assessor"],
    purpose: "Dismiss or uphold a flag raised by an automatic check, with your reason on record.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.text("automatedFlag", "The flag", { initial: "duplicate_file" }),
      F.pick("override", "Your decision", [
        ["dismiss", "Dismiss the flag"],
        ["uphold", "Uphold the flag"],
      ]),
      F.area("reason", "Reason", { min: 10 }),
    ],
    build: (v) => ({
      evidenceId: v.evidenceId,
      automatedFlag: v.automatedFlag,
      override: v.override,
      reason: v.reason,
    }),
    save: (o, _v, x) => {
      x.putRec("flag-override", `${o.override.evidenceId}:${o.override.automatedFlag}`, o.override);
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      automatedFlag: "duplicate_file",
      override: "dismiss",
      reason: "Different photo of the same piece",
    }),
  },
  {
    code: "POE-QUAL-027",
    screen: "quality",
    group: "judge",
    title: "Apply an awarding body’s acceptance rules",
    personas: ["assessor"],
    purpose:
      "Test every item against the body’s allowed kinds, age limit, and rules on team work and simulation.",
    fields: [
      F.portfolio(),
      F.text("bodyId", "Awarding body", { initial: "TVETA" }),
      F.many("allowedKinds", "Allowed kinds", ["image", "video", "document", "audio"]),
      F.num("maxAgeDays", "Maximum age (days)", { min: 1, max: 3650, initial: 365 }),
      F.yes("requireIndividualOrStatement", "Team work needs a statement"),
      F.yes("allowSimulated", "Simulated evidence is allowed"),
    ],
    build: (v, x) => ({
      rules: {
        bodyId: v.bodyId,
        allowedKinds: v.allowedKinds,
        maxAgeDays: v.maxAgeDays,
        requireIndividualOrStatement: !!v.requireIndividualOrStatement,
        allowSimulated: !!v.allowSimulated,
      },
      evidence: x.evidenceOf(v.portfolioId),
      asOf: at(x),
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      bodyId: "TVETA",
      allowedKinds: ["image", "document", "video"],
      maxAgeDays: 365,
      allowSimulated: true,
    }),
  },
  {
    code: "POE-QUAL-029",
    screen: "quality",
    group: "authenticity",
    title: "Verify a signed source",
    personas: ["assessor", "verifier"],
    purpose:
      "Checks an HMAC-signed payload from an outside system. With no key on file the answer is “unverifiable”, never “verified”.",
    fields: [
      F.text("sourceId", "Source id"),
      F.area("payload", "Payload"),
      F.when("issuedAt", "Issued"),
      F.text("nonce", "Nonce"),
      F.text("signature", "Signature"),
    ],
    build: (v, x) => ({
      signed: {
        sourceId: v.sourceId,
        payload: v.payload,
        issuedAt: v.issuedAt,
        nonce: v.nonce,
        signature: v.signature,
      },
      keys: Object.fromEntries(
        x
          .recs("source-key", (d) => d.sourceId === v.sourceId)
          .map((r) => [r.doc.sourceId as string, r.doc.key as string]),
      ),
      seenNonces: x.recs("nonce").map((r) => r.doc.nonce as string),
      maxSkewMin: 10,
    }),
    save: (o, v, x) => {
      if (o.nonceToRecord)
        x.putRec("nonce", o.nonceToRecord, { nonce: o.nonceToRecord, sourceId: v.sourceId });
    },
    sample: (s) => ({
      sourceId: "vbl",
      payload: '{"activity":"A1"}',
      issuedAt: `${s.today}T08:00:00Z`,
      nonce: "n-1",
      signature: "abc",
    }),
  },
];
void evidenceFacts;
void portfolioCriteria;
void days;
