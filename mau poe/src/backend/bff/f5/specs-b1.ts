import { createHash } from "node:crypto";
import { invalid } from "../../core/service";
import * as F from "./fields";
import { at, days } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Assessment planning: plans, context, methods, tool control, matrices, records and adjustments. */

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const TP = ["trainer", "assessor", "coordinator", "verifier", "admin"] as const;
const METHODS = [
  "observation",
  "questioning",
  "written",
  "practical",
  "project",
  "product_review",
  "third_party_report",
  "portfolio",
  "workplace",
  "simulation",
];
const TASK_METHODS = [
  "observation",
  "product",
  "questioning",
  "third_party",
  "portfolio",
  "simulation",
];
const tool = (x: X, id: string) => {
  const r = x.rec("tool", id);
  if (!r) throw invalid("That tool was not found");
  return r.doc as any;
};
const toolInput = (t: any) => ({
  id: t.id,
  version: t.version,
  status: t.status,
  authorId: t.authorId,
  validatedBy: t.validatedBy,
  approvedBy: t.approvedBy,
});
const dateTime = (d: string, t = "09:00") => `${d}T${t}:00Z`;

export const SPECS_B1: Feature[] = [
  {
    code: "POE-ASMT-001",
    screen: "plan",
    group: "plans",
    title: "Create an assessment plan for a unit",
    personas: [...TP],
    purpose:
      "Every required criterion is assessed, at least two methods are used and at least one task is summative. A good plan is saved for the unit.",
    fields: [
      F.unit(),
      F.text("title", "Plan name"),
      F.text("curriculumVersion", "Curriculum version", { initial: "1" }),
      F.rows("tasks", "Tasks", [
        F.text("id", "Task id"),
        F.pick("method", "Method", METHODS),
        F.criteria({ dependsOn: "unitId" }),
        F.yes("summative", "Summative"),
      ]),
    ],
    build: (v, x) => ({
      plan: {
        unitId: v.unitId,
        curriculumVersion: v.curriculumVersion,
        tasks: v.tasks.map((t: any) => ({
          id: t.id,
          method: t.method,
          criterionIds: t.criterionIds,
          summative: !!t.summative,
        })),
      },
      criteria: x
        .criteria(v.unitId)
        .map((k) => ({ id: k.id, code: k.code ?? k.id, required: k.mandatory !== false })),
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("plan", v.unitId, {
          id: v.unitId,
          title: v.title,
          unitId: v.unitId,
          curriculumVersion: v.curriculumVersion,
          tasks: v.tasks,
          approvedOn: null,
        });
    },
    summarise: (o) =>
      yesNo(
        o.valid,
        "Plan is sound and has been saved.",
        "The plan needs work.",
        [["Methods used", o.methodsUsed.join(", ")]],
        [
          ...(o.problems.length ? [{ title: "To fix", items: o.problems }] : []),
          ...(o.uncovered.length ? [{ title: "Criteria not assessed", items: o.uncovered }] : []),
        ],
      ),
    sample: (s) => ({
      unitId: s.unit,
      title: "Measure and mark plan",
      curriculumVersion: "1",
      tasks: [
        { id: "t1", method: "observation", criterionIds: s.criteria, summative: true },
        { id: "t2", method: "questioning", criterionIds: s.criteria.slice(0, 1) },
      ],
    }),
  },
  {
    code: "POE-ASMT-002",
    screen: "plan",
    group: "plans",
    title: "Tie a plan to a curriculum version",
    personas: [...TP],
    purpose:
      "A plan may only be used while its curriculum version is in force on the assessment date.",
    fields: [
      F.unit(),
      F.text("curriculumVersion", "Curriculum version", { initial: "1" }),
      F.text("status", "Version status", { initial: "current" }),
      F.date("effectiveFrom", "In force from"),
      F.date("effectiveTo", "In force until", { required: false }),
      F.date("assessmentDate", "Assessment date"),
    ],
    build: (v, x) => ({
      plan: {
        id: v.unitId,
        curriculumVersion: v.curriculumVersion,
        approvedOn: x.rec("plan", v.unitId)?.doc.approvedOn ?? undefined,
      },
      curriculum: {
        version: v.curriculumVersion,
        status: v.status,
        effectiveFrom: v.effectiveFrom,
        effectiveTo: v.effectiveTo,
      },
      assessmentDate: v.assessmentDate,
    }),
    sample: (s) => ({
      unitId: s.unit,
      curriculumVersion: "1",
      status: "current",
      effectiveFrom: s.inDays(-300),
      assessmentDate: s.today,
    }),
  },
  {
    code: "POE-ASMT-003",
    screen: "plan",
    group: "context",
    title: "Record the assessment context",
    personas: ["trainer", "assessor"],
    purpose: "Setting, purpose, supervision and which conditions of the standard are met.",
    fields: [
      F.text("unitCode", "Unit code"),
      F.pick("setting", "Setting", ["workshop", "classroom", "workplace", "simulation", "online"]),
      F.pick("purpose", "Purpose", ["formative", "summative", "reassessment", "rpl"]),
      F.area("scenario", "Scenario", { min: 10 }),
      F.lines("resources", "Resources provided", { required: false }),
      F.pick("supervision", "Supervision", ["direct", "indirect", "remote"]),
      F.num("durationMin", "Minutes", { min: 5, max: 960, initial: 90 }),
      F.lines("required", "Conditions the standard requires", { required: false }),
      F.lines("met", "Conditions met", { required: false }),
    ],
    build: (v) => ({
      context: {
        unitCode: v.unitCode,
        setting: v.setting,
        purpose: v.purpose,
        scenario: v.scenario,
        resourcesProvided: v.resources ?? [],
        supervision: v.supervision,
        durationMin: v.durationMin,
        conditionsFromStandard: v.required ?? [],
        conditionsMet: v.met ?? [],
      },
    }),
    sample: () => ({
      unitCode: "U-101",
      setting: "workshop",
      purpose: "summative",
      scenario: "Mark out and cut a frame joint at the bench",
      supervision: "direct",
      durationMin: 90,
    }),
  },
  {
    code: "POE-ASMT-004",
    screen: "plan",
    group: "context",
    title: "Write instructions for learners",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Instructions must be clear, say what to hand in, how long, what help is allowed and what happens if you need to try again.",
    fields: [
      F.text("taskTitle", "Task title"),
      F.area("whatToDo", "What to do", { min: 20 }),
      F.lines("whatToSubmit", "What to hand in"),
      F.lines("assessedCriteria", "Criteria assessed"),
      F.num("timeAllowedMin", "Minutes allowed", { min: 5, max: 960, initial: 60 }),
      F.lines("resourcesAllowed", "Resources allowed", { required: false }),
      F.pick("aiPolicy", "Use of AI tools", [
        "prohibited",
        "permitted_with_disclosure",
        "permitted",
      ]),
      F.text("reassessmentInfo", "If you need to try again"),
      F.text("adjustmentsInfo", "Adjustments available"),
      F.date("dueOn", "Due on", { required: false }),
    ],
    build: (v) => ({
      instructions: {
        taskTitle: v.taskTitle,
        whatToDo: v.whatToDo,
        whatToSubmit: v.whatToSubmit,
        assessedCriteria: v.assessedCriteria,
        timeAllowedMin: v.timeAllowedMin,
        resourcesAllowed: v.resourcesAllowed ?? [],
        aiPolicy: v.aiPolicy,
        reassessmentInfo: v.reassessmentInfo,
        adjustmentsInfo: v.adjustmentsInfo,
        dueOn: v.dueOn,
      },
    }),
    sample: () => ({
      taskTitle: "Mark out a frame",
      whatToDo: "Mark out and cut the joint shown on the drawing, then photograph each step.",
      whatToSubmit: ["Three photos", "The finished piece"],
      assessedCriteria: ["1.1", "1.2"],
      timeAllowedMin: 90,
      aiPolicy: "prohibited",
      reassessmentInfo: "You may try again after feedback.",
      adjustmentsInfo: "Ask your trainer for extra time.",
    }),
  },
  {
    code: "POE-ASMT-005",
    screen: "plan",
    group: "context",
    title: "Write the assessor guide",
    personas: ["trainer", "assessor", "verifier", "admin"],
    purpose:
      "What to look for per criterion, critical aspects, safety briefing and benchmark answers. Mark it confidential if it holds answers.",
    fields: [
      F.task(),
      F.unit(),
      F.rows("look", "What to look for", [
        F.criterion({ dependsOn: "unitId" }),
        F.lines("indicators", "Indicators"),
      ]),
      F.lines("criticalAspects", "Critical aspects", { required: false }),
      F.text("safetyBriefing", "Safety briefing"),
      F.yes("confidential", "Mark confidential"),
    ],
    build: (v) => ({
      guide: {
        taskId: v.taskId,
        evidenceToLookFor: v.look.map((l: any) => ({
          criterionId: l.criterionId,
          indicators: l.indicators,
        })),
        criticalAspects: v.criticalAspects ?? [],
        confidentialMarked: !!v.confidential,
        safetyBriefing: v.safetyBriefing,
      },
      criterionIds: v.look.map((l: any) => l.criterionId),
    }),
    sample: (s) => ({
      taskId: "__task__",
      unitId: s.unit,
      look: [{ criterionId: s.criteria[0], indicators: ["Marks are within 1 mm"] }],
      safetyBriefing: "Eye protection and sharp tool handling",
      confidential: true,
    }),
  },
  {
    code: "POE-ASMT-006",
    screen: "plan",
    group: "context",
    title: "Check resources and conditions",
    personas: ["trainer", "assessor", "coordinator"],
    purpose:
      "Enough of each resource for the cohort, using only declared substitutes and never unsafe items.",
    fields: [
      F.num("learners", "Learners", { min: 1, max: 500, initial: 12 }),
      F.rows("resources", "Resources", [
        F.text("key", "Item"),
        F.num("perLearner", "Needed per learner", { min: 0.1, max: 50, initial: 1 }),
        F.num("have", "We have", { min: 0, max: 5000 }),
        F.pick("condition", "Condition", ["serviceable", "needs_repair", "unsafe"]),
        F.yes("safetyCritical", "Safety critical"),
      ]),
    ],
    build: (v) => ({
      required: v.resources.map((r: any) => ({
        key: r.key,
        label: r.key,
        quantityPerLearner: r.perLearner,
        safetyCritical: !!r.safetyCritical,
      })),
      provided: v.resources.map((r: any) => ({
        key: r.key,
        quantity: r.have,
        condition: r.condition,
      })),
      learners: v.learners,
    }),
    sample: () => ({
      learners: 12,
      resources: [{ key: "try square", perLearner: 1, have: 12, condition: "serviceable" }],
    }),
  },
  {
    code: "POE-ASMT-007",
    screen: "plan",
    group: "plans",
    title: "Map tasks to criteria",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Define a task against criteria of one unit, check which criteria no task assesses, or retire a task.",
    fields: [
      F.pick("op", "What to do", [
        ["coverage", "Check coverage"],
        ["define", "Define a task"],
        ["retire", "Retire a task"],
      ]),
      F.unit(),
      F.text("id", "Task id", { required: false }),
      F.text("title", "Task title", { required: false }),
      F.pick("method", "Method", TASK_METHODS, { required: false }),
      F.pick("kind", "Kind", ["practical", "knowledge"], { required: false }),
      F.criteria({ required: false }),
      F.text("reason", "Why retire", { required: false }),
    ],
    build: (v) =>
      v.op === "define"
        ? {
            op: "define",
            task: {
              id: v.id,
              title: v.title,
              unitId: v.unitId,
              criterionIds: v.criterionIds ?? [],
              method: v.method ?? "observation",
              kind: v.kind ?? "practical",
            },
          }
        : v.op === "retire"
          ? { op: "retire", id: v.id, reason: v.reason ?? "" }
          : { op: "coverage", unitId: v.unitId },
    sample: (s) => ({ op: "coverage", unitId: s.unit }),
  },
  {
    code: "POE-ASMT-008",
    screen: "plan",
    group: "methods",
    title: "Which methods does a unit need?",
    personas: ["assessor", "coordinator", "verifier", "admin"],
    purpose:
      "Compares the unit’s tasks with the methods the awarding body requires, and says what is missing.",
    fields: [
      F.unit(),
      F.many("required", "Methods required", TASK_METHODS),
      F.num("minDistinctMethods", "At least this many different methods", {
        min: 1,
        max: 6,
        initial: 2,
      }),
      F.yes("practicalMustBeObserved", "Practical criteria must be observed"),
    ],
    build: (v) => ({
      requirements: [
        {
          unitId: v.unitId,
          required: v.required,
          minDistinctMethods: v.minDistinctMethods,
          practicalMustBeObserved: !!v.practicalMustBeObserved,
        },
      ],
      unitId: v.unitId,
    }),
    sample: (s) => ({ unitId: s.unit, required: ["observation"], minDistinctMethods: 1 }),
  },
  {
    code: "POE-ASMT-009",
    screen: "plan",
    group: "methods",
    title: "Plan observations",
    personas: ["trainer", "assessor"],
    purpose:
      "Enough observations, by qualified observers who are not the learner, spaced out and covering every criterion.",
    fields: [
      F.learner(),
      F.unit(),
      F.criteria({ id: "allCriteria", label: "Criteria to cover" }),
      F.num("minObservations", "At least", { min: 1, max: 10, initial: 2 }),
      F.num("minGapDays", "Days apart", { required: false, min: 0, max: 60 }),
      F.rows("observations", "Observations", [
        F.date("date", "Date"),
        F.assessor({ id: "observerId", label: "Observer" }),
        F.criteria(),
        F.pick("setting", "Setting", ["workplace", "workshop", "simulated"]),
      ]),
    ],
    build: (v, x) => ({
      learnerId: v.learnerId,
      observations: v.observations.map((o: any, i: number) => ({
        id: `O${i + 1}`,
        date: o.date,
        observerId: o.observerId,
        criterionIds: o.criterionIds,
        setting: o.setting,
      })),
      criterionIds: v.allCriteria,
      minObservations: v.minObservations,
      minGapDays: v.minGapDays,
      qualifiedObserverIds: x.c.app.store.list<any>("poe.staff").map((r) => r.doc.id),
    }),
    sample: (s) => ({
      learnerId: s.learner,
      unitId: s.unit,
      allCriteria: s.criteria,
      minObservations: 1,
      observations: [
        {
          date: s.inDays(5),
          observerId: s.assessor,
          criterionIds: s.criteria,
          setting: "workshop",
        },
      ],
    }),
  },
  {
    code: "POE-ASMT-010",
    screen: "plan",
    group: "methods",
    title: "Score an oral questioning session",
    personas: ["assessor"],
    purpose:
      "Compares answers with model-answer points. Probes and interpreter use must be recorded. The output only recommends.",
    fields: [
      F.learner(),
      F.num("maxProbes", "Most probes per question", { min: 0, max: 5, initial: 2 }),
      F.num("minPointsPct", "Points needed (%)", { min: 10, max: 100, initial: 70 }),
      F.yes("interpreterUsed", "An interpreter was used"),
      F.text("interpreterId", "Interpreter", { required: false }),
      F.rows("questions", "Questions", [
        F.criterion(),
        F.num("probes", "Probes used", { min: 0, max: 10, initial: 0 }),
        F.num("points", "Model points", { min: 1, max: 10, initial: 4 }),
        F.num("hit", "Points hit", { min: 0, max: 10 }),
      ]),
    ],
    build: (v, x) => ({
      sessionId: `OS-${x.now.getTime()}`,
      assessorId: x.actorId,
      learnerId: v.learnerId,
      questions: v.questions.map((q: any, i: number) => ({
        questionId: `Q${i + 1}`,
        criterionId: q.criterionId,
        asked: true,
        probesUsed: q.probes,
        pointsHit: Array.from({ length: q.hit }, (_, k) => `p${k + 1}`),
        modelPoints: Array.from({ length: q.points }, (_, k) => `p${k + 1}`),
      })),
      maxProbesPerQuestion: v.maxProbes,
      interpreterUsed: !!v.interpreterUsed,
      interpreterId: v.interpreterId,
      minPointsPct: v.minPointsPct,
    }),
    sample: (s) => ({
      learnerId: s.learner,
      maxProbes: 2,
      minPointsPct: 70,
      questions: [{ criterionId: s.criteria[0], probes: 0, points: 4, hit: 4 }],
    }),
  },
  {
    code: "POE-ASMT-011",
    screen: "plan",
    group: "methods",
    title: "Mark a written test (two markers)",
    personas: ["trainer", "assessor"],
    purpose: "Totals, the pass mark and the difference between two markers.",
    fields: [
      F.rows("questions", "Marks", [
        F.text("id", "Question"),
        F.num("max", "Out of", { min: 1, max: 100 }),
        F.num("marker1", "Marker 1", { min: 0, max: 100 }),
        F.num("marker2", "Marker 2", { required: false, min: 0, max: 100 }),
      ]),
      F.num("passMarkPct", "Pass mark (%)", { min: 1, max: 100, initial: 50 }),
      F.num("maxVariancePct", "Most the markers may differ (%)", {
        required: false,
        min: 1,
        max: 50,
      }),
    ],
    build: (v) => ({
      questions: v.questions.map((q: any) => ({ id: q.id, max: q.max })),
      marker1: Object.fromEntries(v.questions.map((q: any) => [q.id, q.marker1])),
      marker2: v.questions.every((q: any) => q.marker2 !== undefined)
        ? Object.fromEntries(v.questions.map((q: any) => [q.id, q.marker2]))
        : undefined,
      passMarkPct: v.passMarkPct,
      maxVariancePct: v.maxVariancePct,
    }),
    sample: () => ({
      questions: [
        { id: "Q1", max: 10, marker1: 7, marker2: 8 },
        { id: "Q2", max: 10, marker1: 6, marker2: 6 },
      ],
      passMarkPct: 50,
      maxVariancePct: 15,
    }),
  },
  {
    code: "POE-ASMT-012",
    screen: "plan",
    group: "methods",
    title: "Evaluate a practical demonstration",
    personas: ["assessor"],
    purpose:
      "Every critical step must be performed correctly. Order and time are reported separately.",
    fields: [
      F.num("timeLimitMin", "Time limit (min)", { required: false, min: 1, max: 600 }),
      F.rows("steps", "Steps", [
        F.text("label", "Step"),
        F.yes("critical", "Critical"),
        F.yes("performed", "Performed"),
        F.yes("correct", "Correct"),
      ]),
    ],
    build: (v, x) => ({
      steps: v.steps.map((s: any, i: number) => ({
        id: `S${i + 1}`,
        label: s.label,
        order: i + 1,
        critical: !!s.critical,
        performed: !!s.performed,
        correct: !!s.correct,
        performedAtOrder: s.performed ? i + 1 : undefined,
        startedAt: at(x),
        endedAt: at(x),
      })),
      timeLimitMin: v.timeLimitMin,
    }),
    sample: () => ({
      steps: [
        { label: "Mark out", critical: true, performed: true, correct: true },
        { label: "Cut", critical: true, performed: true, correct: true },
      ],
    }),
  },
  {
    code: "POE-ASMT-013",
    screen: "plan",
    group: "methods",
    title: "Track a project’s milestones",
    personas: ["trainer", "assessor", "learner", "coordinator"],
    purpose:
      "Weights must total 100, dates must run in order and a finished milestone needs evidence and a sign-off.",
    fields: [
      F.date("projectEnd", "Project ends"),
      F.rows("milestones", "Milestones", [
        F.text("title", "Milestone"),
        F.date("dueOn", "Due"),
        F.num("weightPct", "Weight (%)", { min: 1, max: 100 }),
        F.date("completedOn", "Finished on", { required: false }),
        F.text("signedOffBy", "Signed off by", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      milestones: v.milestones.map((m: any, i: number) => ({
        id: `M${i + 1}`,
        title: m.title,
        dueOn: m.dueOn,
        weightPct: m.weightPct,
        completedOn: m.completedOn,
        signedOffBy: m.signedOffBy,
      })),
      asOf: x.today,
      projectEnd: v.projectEnd,
    }),
    sample: (s) => ({
      projectEnd: s.inDays(60),
      milestones: [
        { title: "Design", dueOn: s.inDays(10), weightPct: 40 },
        { title: "Build", dueOn: s.inDays(40), weightPct: 60 },
      ],
    }),
  },
  {
    code: "POE-ASMT-014",
    screen: "plan",
    group: "methods",
    title: "Review a finished product",
    personas: ["trainer", "assessor"],
    purpose:
      "Measurements against the drawing and finish checks. An unmeasured size makes the review incomplete, not a pass.",
    fields: [
      F.rows("dimensions", "Measurements", [
        F.text("label", "Dimension"),
        F.num("nominal", "Drawing size", { min: 0, max: 100000 }),
        F.num("tolerance", "± tolerance", { min: 0, max: 1000 }),
        F.num("measured", "Measured", { required: false, min: 0, max: 100000 }),
        F.text("unit", "Unit", { initial: "mm" }),
      ]),
      F.rows(
        "finish",
        "Finish checks",
        [F.text("label", "Check"), F.yes("passed", "Passed"), F.yes("critical", "Critical")],
        { required: false },
      ),
    ],
    build: (v) => ({
      dimensions: v.dimensions.map((d: any, i: number) => ({ id: `D${i + 1}`, ...d })),
      finishChecks: (v.finish ?? []).map((f: any, i: number) => ({
        id: `F${i + 1}`,
        label: f.label,
        passed: !!f.passed,
        critical: !!f.critical,
      })),
    }),
    sample: () => ({
      dimensions: [{ label: "Length", nominal: 600, tolerance: 1, measured: 600.5, unit: "mm" }],
      finish: [{ label: "Sanded smooth", passed: true }],
    }),
  },
  {
    code: "POE-ASMT-015",
    screen: "plan",
    group: "methods",
    title: "Take a third-party report",
    personas: ["trainer", "assessor"],
    purpose:
      "Reports from employers or others: who wrote it, how they know the learner, the period seen and a declaration.",
    fields: [
      F.learner(),
      F.text("authorName", "Written by"),
      F.text("authorRole", "Their role"),
      F.text("relationship", "Relationship to the learner"),
      F.text("contact", "Contact"),
      F.yes("contactVerified", "Contact verified"),
      F.date("from", "Observed from"),
      F.date("to", "Observed to"),
      F.criteria({ id: "criteriaAddressed", label: "Criteria addressed" }),
      F.area("narrative", "What they saw", { min: 30 }),
      F.yes("declaration", "The author signed a declaration"),
    ],
    build: (v) => ({
      learnerId: v.learnerId,
      report: {
        authorName: v.authorName,
        authorRole: v.authorRole,
        relationshipToLearner: v.relationship,
        contact: v.contact,
        contactVerified: !!v.contactVerified,
        periodObserved: { from: v.from, to: v.to },
        criteriaAddressed: v.criteriaAddressed,
        narrative: v.narrative,
        declaration: !!v.declaration,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      authorName: "J. Otieno",
      authorRole: "Workshop owner",
      relationship: "Employer",
      contact: "jo@example.test",
      contactVerified: true,
      from: s.inDays(-30),
      to: s.inDays(-2),
      criteriaAddressed: s.criteria.slice(0, 1),
      narrative: "Amina measured and marked boards accurately every day she was with us.",
      declaration: true,
    }),
  },
  {
    code: "POE-ASMT-016",
    screen: "plan",
    group: "methods",
    title: "Is the portfolio a sound basis for judging?",
    personas: ["assessor", "verifier", "coordinator"],
    purpose:
      "Enough items, enough kinds, enough direct evidence, and whether an authentication interview is needed.",
    fields: [
      F.portfolio(),
      F.num("minItems", "At least", { min: 1, max: 50, initial: 3 }),
      F.num("minDistinctKinds", "Different kinds", { min: 1, max: 6, initial: 2 }),
      F.num("minDirectPct", "Direct evidence (%)", { min: 0, max: 100, initial: 50 }),
      F.num("interviewAbovePct", "Interview if unauthenticated above (%)", {
        min: 0,
        max: 100,
        initial: 30,
      }),
    ],
    build: (v, x) => ({
      items: x.evidenceOf(v.portfolioId).map((e) => ({
        id: e.id,
        criterionIds: e.criterionIds ?? [],
        kind: e.kind,
        direct: e.source !== "learner",
        authenticated: e.status === "accepted",
      })),
      criterionIds: x.criteria().map((k) => k.id),
      rule: {
        minItems: v.minItems,
        minDistinctKinds: v.minDistinctKinds,
        minDirectPct: v.minDirectPct,
        requireAuthenticationInterviewAbovePct: v.interviewAbovePct,
      },
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      minItems: 1,
      minDistinctKinds: 1,
      minDirectPct: 0,
      interviewAbovePct: 90,
    }),
  },
  {
    code: "POE-ASMT-017",
    screen: "plan",
    group: "methods",
    title: "Is the workplace ready for assessment?",
    personas: ["trainer", "assessor", "coordinator"],
    purpose:
      "Approvals, signed agreements, safety induction, planned visits and how much evidence the assessor has not seen.",
    fields: [
      F.learner(),
      F.assessor(),
      F.yes("employerApproved", "Employer approved"),
      F.yes("supervisorAuthorised", "Supervisor authorised"),
      F.yes("learnerAgreementSigned", "Learner agreement signed"),
      F.yes("employerAgreementSigned", "Employer agreement signed"),
      F.date("threeWayMeetingOn", "Three-way meeting", { required: false }),
      F.num("plannedVisits", "Visits planned", { min: 0, max: 20 }),
      F.num("minVisits", "Visits needed", { min: 0, max: 20, initial: 2 }),
      F.num("supervisorItems", "Items from the supervisor", { min: 0, max: 100 }),
      F.num("assessorItems", "Items the assessor saw", { min: 0, max: 100 }),
      F.num("maxSupervisorOnlyPct", "Most that may rest on the supervisor (%)", {
        min: 0,
        max: 100,
        initial: 50,
      }),
      F.yes("safetyInductionDone", "Safety induction done"),
    ],
    build: (v) => ({
      plan: {
        learnerId: v.learnerId,
        assessorId: v.assessorId,
        employerApproved: !!v.employerApproved,
        supervisorAuthorised: !!v.supervisorAuthorised,
        learnerAgreementSigned: !!v.learnerAgreementSigned,
        employerAgreementSigned: !!v.employerAgreementSigned,
        threeWayMeetingOn: v.threeWayMeetingOn,
        plannedVisits: v.plannedVisits,
        minVisits: v.minVisits,
        supervisorEvidenceItems: v.supervisorItems,
        assessorObservedItems: v.assessorItems,
        maxSupervisorOnlySharePct: v.maxSupervisorOnlyPct,
        safetyInductionDone: !!v.safetyInductionDone,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      assessorId: s.assessor,
      employerApproved: true,
      supervisorAuthorised: true,
      learnerAgreementSigned: true,
      employerAgreementSigned: true,
      plannedVisits: 2,
      minVisits: 2,
      supervisorItems: 2,
      assessorItems: 3,
      maxSupervisorOnlyPct: 60,
      safetyInductionDone: true,
    }),
  },
  {
    code: "POE-ASMT-018",
    screen: "plan",
    group: "methods",
    title: "May simulation be used?",
    personas: ["assessor", "coordinator", "verifier", "admin"],
    purpose:
      "Policy permission, criteria that need real work, the share limit and a realism checklist.",
    fields: [
      F.text("unitCode", "Unit code"),
      F.yes("permitted", "Policy permits simulation"),
      F.num("maxSimulatedPct", "Most that may be simulated (%)", { min: 0, max: 100, initial: 30 }),
      F.lines("realism", "Realism checklist", { required: false }),
      F.lines("realWork", "Criteria that need real work", { required: false }),
      F.lines("criteria", "All criteria"),
      F.lines("planned", "Criteria to simulate", { required: false }),
      F.lines("confirmed", "Realism items confirmed", { required: false }),
      F.yes("onSite", "An assessor will be on site"),
    ],
    build: (v) => ({
      policy: {
        unitCode: v.unitCode,
        simulationPermitted: !!v.permitted,
        maxSimulatedPct: v.maxSimulatedPct,
        realismChecklist: v.realism ?? [],
        requiresRealWorkCriteria: v.realWork ?? [],
      },
      criteria: v.criteria,
      plannedSimulated: v.planned ?? [],
      realismConfirmed: v.confirmed ?? [],
      assessorOnSite: !!v.onSite,
    }),
    sample: () => ({
      unitCode: "U-101",
      permitted: true,
      maxSimulatedPct: 50,
      criteria: ["1.1", "1.2"],
      planned: ["1.1"],
      onSite: true,
    }),
  },
  {
    code: "POE-ASMT-019",
    screen: "plan",
    group: "tools",
    title: "Version an assessment tool",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "A changed tool becomes a new draft version. Unchanged content keeps its version. Retired tools cannot be versioned.",
    fields: [
      F.text("title", "Tool name"),
      F.area("content", "Tool content", { max: 8000 }),
      F.text("toolId", "Existing tool id (leave empty for a new tool)", { required: false }),
    ],
    build: (v, x) => {
      const old = v.toolId ? tool(x, v.toolId) : null;
      return {
        tool: old
          ? {
              id: old.id,
              version: old.version,
              status: old.status === "approved" || old.status === "retired" ? old.status : "draft",
              contentSha256: old.contentSha256,
            }
          : {
              id: `TL-${sha(v.title).slice(0, 6)}`,
              version: 0,
              status: "draft",
              contentSha256: "",
            },
        newContentSha256: sha(v.content),
      };
    },
    save: (o, v, x) => {
      const prev = x.rec("tool", o.next.id)?.doc ?? {};
      x.putRec("tool", o.next.id, {
        ...prev,
        id: o.next.id,
        title: v.title,
        version: Math.max(1, o.next.version),
        status: "draft",
        contentSha256: o.next.contentSha256,
        authorId: prev.authorId ?? x.actorId,
        lastReviewedOn: x.today,
        uses: prev.uses ?? 0,
      });
    },
    summarise: (o) =>
      sum(
        o.changed
          ? `Saved as version ${Math.max(1, o.next.version)} (draft).`
          : "No change, version kept.",
        "success",
        [["Tool", o.next.id]],
      ),
    sample: () => ({
      title: "Mark-out checklist",
      content: "Check 1: lines square. Check 2: within 1 mm.",
    }),
  },
  {
    code: "POE-ASMT-020",
    screen: "plan",
    group: "tools",
    title: "Approve an assessment tool",
    personas: ["verifier", "assessor", "coordinator", "admin"],
    purpose:
      "Draft → validation → approved → retired. The author, the validator and the approver must be three different people.",
    fields: [
      F.toolRec(),
      F.pick("to", "Move to", ["in_validation", "approved", "draft", "retired"]),
      F.text("note", "Note", { required: false }),
    ],
    build: (v, x) => ({ tool: toolInput(tool(x, v.toolId)), to: v.to, note: v.note }),
    save: (o, v, x) => {
      const t = tool(x, v.toolId);
      x.putRec("tool", v.toolId, {
        ...t,
        status: o.status,
        validatedBy: o.validatedBy ?? t.validatedBy,
        approvedBy: o.approvedBy ?? t.approvedBy,
      });
    },
    summarise: (o) => sum(`Tool is now ${String(o.status).replace("_", " ")}.`, "success"),
    sample: () => ({ toolId: "__tool__", to: "in_validation" }),
    expect: "refuse",
  },
  {
    code: "POE-ASMT-021",
    screen: "plan",
    group: "tools",
    title: "Validate a tool against the four principles",
    personas: ["verifier", "admin"],
    purpose: "Rate validity, reliability, fairness and flexibility. Weak ratings produce actions.",
    fields: [
      F.toolRec(),
      ...(["validity", "reliability", "fairness", "flexibility"] as const).flatMap((p) => [
        F.pick(`${p}Rating`, `${p[0].toUpperCase()}${p.slice(1)}`, ["met", "partly", "not_met"]),
        F.text(`${p}Comment`, `${p[0].toUpperCase()}${p.slice(1)}: comment`, { required: false }),
      ]),
    ],
    build: (v, x) => {
      const t = tool(x, v.toolId);
      return {
        toolId: t.id,
        toolVersion: t.version,
        authorId: t.authorId,
        ratings: Object.fromEntries(
          (["validity", "reliability", "fairness", "flexibility"] as const).map((p) => [
            p,
            { rating: v[`${p}Rating`], comment: v[`${p}Comment`] ?? "" },
          ]),
        ),
      };
    },
    save: (o, v, x) => {
      const t = tool(x, v.toolId);
      x.putRec("tool-validation", `${t.id}:${t.version}`, o.record);
    },
    sample: () => ({
      toolId: "__tool__",
      validityRating: "met",
      reliabilityRating: "met",
      fairnessRating: "met",
      flexibilityRating: "met",
    }),
    expect: "refuse",
  },
  {
    code: "POE-ASMT-022",
    screen: "plan",
    group: "tools",
    title: "Check a pilot test",
    personas: ["verifier", "trainer", "admin"],
    purpose:
      "Facility and discrimination for each question after a pilot, flagging questions that are too easy, too hard or do not separate strong from weak.",
    fields: [
      F.lines("items", "Question ids"),
      F.rows("responses", "Pilot responses", [
        F.text("learnerId", "Learner"),
        F.lines("correct", "Questions answered correctly"),
      ]),
      F.num("minDiscrimination", "Least discrimination", {
        required: false,
        min: 0,
        max: 1,
        initial: 0.2,
      }),
    ],
    build: (v) => ({
      items: v.items,
      responses: v.responses.map((r: any) => ({
        learnerId: r.learnerId,
        correct: Object.fromEntries(v.items.map((i: string) => [i, (r.correct ?? []).includes(i)])),
      })),
      facilityRange: [0.2, 0.9],
      minDiscrimination: v.minDiscrimination,
    }),
    sample: () => ({
      items: ["Q1", "Q2"],
      responses: [
        { learnerId: "a", correct: ["Q1", "Q2"] },
        { learnerId: "b", correct: ["Q1"] },
        { learnerId: "c", correct: [] },
        { learnerId: "d", correct: ["Q1", "Q2"] },
      ],
    }),
  },
  {
    code: "POE-ASMT-023",
    screen: "plan",
    group: "matrices",
    title: "Evidence matrix",
    personas: ["trainer", "assessor", "verifier", "admin"],
    purpose: "Which task and method produces evidence for which criterion, with gaps shown.",
    fields: [F.unit()],
    build: (v, x) => ({
      tasks: x
        .tasks(v.unitId)
        .map((t) => ({ id: t.id, method: t.method ?? t.kind, criterionIds: t.criterionIds ?? [] })),
      criteria: x.criteria(v.unitId).map((k) => ({ id: k.id, code: k.code ?? k.id })),
    }),
    sample: (s) => ({ unitId: s.unit }),
  },
  {
    code: "POE-ASMT-024",
    screen: "plan",
    group: "matrices",
    title: "Assessment-method matrix",
    personas: ["assessor", "coordinator", "verifier", "admin"],
    purpose: "Share of each method in a unit, flagging any method that carries too much.",
    fields: [
      F.unit(),
      F.num("maxSharePct", "No method above (%)", {
        required: false,
        min: 10,
        max: 100,
        initial: 70,
      }),
    ],
    build: (v) => ({ unitId: v.unitId, maxSharePct: v.maxSharePct, format: "json" }),
    sample: (s) => ({ unitId: s.unit, maxSharePct: 70 }),
  },
  {
    code: "POE-ASMT-025",
    screen: "plan",
    group: "matrices",
    title: "Weight the criteria",
    personas: ["assessor", "coordinator", "admin"],
    purpose: "Where the standard weights criteria, weights must add up to the expected total.",
    fields: [
      F.unit(),
      F.rows("weights", "Weights", [
        F.criterion({ dependsOn: "unitId" }),
        F.num("weight", "Weight", { min: 0, max: 100 }),
      ]),
      F.num("expectedTotal", "Should total", { min: 1, max: 1000, initial: 100 }),
      F.num("tolerance", "Allowed difference", { required: false, min: 0, max: 10, initial: 0 }),
    ],
    build: (v) => ({
      criteria: v.weights.map((w: any) => ({ id: w.criterionId, weight: w.weight })),
      expectedTotal: v.expectedTotal,
      tolerance: v.tolerance,
    }),
    sample: (s) => ({
      unitId: s.unit,
      weights: [
        { criterionId: s.criteria[0], weight: 60 },
        { criterionId: s.criteria[1] ?? s.criteria[0], weight: 40 },
      ],
      expectedTotal: 100,
    }),
  },
  {
    code: "POE-ASMT-026",
    screen: "plan",
    group: "matrices",
    title: "Build an assessor checklist",
    personas: ["trainer", "assessor", "admin"],
    purpose: "A checklist built from the unit’s criteria, critical aspects and conditions.",
    fields: [
      F.unit(),
      F.lines("criticalAspects", "Critical aspects", { required: false }),
      F.lines("conditions", "Conditions", { required: false }),
    ],
    build: (v, x) => ({
      criteria: x.criteria(v.unitId).map((k) => ({ id: k.id, code: k.code ?? k.id, text: k.text })),
      criticalAspects: v.criticalAspects,
      conditions: v.conditions,
    }),
    sample: (s) => ({ unitId: s.unit, criticalAspects: ["Works safely"] }),
  },
  {
    code: "POE-ASMT-027",
    screen: "plan",
    group: "records",
    title: "Record an observation",
    personas: ["assessor", "trainer"],
    purpose: "Times, setting, a note for every gap, and both signatures.",
    fields: [
      F.learner(),
      F.when("startedAt", "Started"),
      F.when("endedAt", "Ended"),
      F.text("setting", "Setting", { initial: "workshop" }),
      F.rows("items", "Criteria", [
        F.criterion(),
        F.pick("result", "Result", ["observed", "not_observed", "not_applicable"]),
        F.text("note", "Note", { required: false }),
      ]),
      F.yes("observerSigned", "I signed this record"),
      F.yes("learnerAcknowledged", "The learner has seen it"),
    ],
    build: (v, x) => ({
      record: {
        id: `OBS-${x.now.getTime()}`,
        learnerId: v.learnerId,
        observerId: x.actorId,
        startedAt: v.startedAt,
        endedAt: v.endedAt,
        setting: v.setting,
        items: v.items.map((i: any) => ({
          criterionId: i.criterionId,
          result: i.result,
          note: i.note,
        })),
        observerSigned: !!v.observerSigned,
        learnerAcknowledged: !!v.learnerAcknowledged,
      },
      criterionIds: v.items.map((i: any) => i.criterionId),
    }),
    save: (_o, v, x) => {
      x.putRec("observation", `${v.learnerId}:${x.now.getTime()}`, {
        learnerId: v.learnerId,
        startedAt: v.startedAt,
        items: v.items,
      });
    },
    sample: (s) => ({
      learnerId: s.learner,
      startedAt: dateTime(s.inDays(-1)),
      endedAt: dateTime(s.inDays(-1), "11:00"),
      setting: "workshop",
      items: [{ criterionId: s.criteria[0], result: "observed" }],
      observerSigned: true,
      learnerAcknowledged: true,
    }),
  },
  {
    code: "POE-ASMT-028",
    screen: "plan",
    group: "records",
    title: "Score a product checklist",
    personas: ["assessor", "trainer"],
    purpose: "Every critical item must be met. A miss needs an explanatory note.",
    fields: [
      F.num("thresholdPct", "Pass mark (%)", { min: 1, max: 100, initial: 70 }),
      F.rows("items", "Checklist", [
        F.text("label", "Item"),
        F.yes("critical", "Critical"),
        F.num("weight", "Weight", { min: 1, max: 10, initial: 1 }),
        F.yes("met", "Met"),
        F.text("note", "Note", { required: false }),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any, n: number) => ({
        id: `I${n + 1}`,
        label: i.label,
        critical: !!i.critical,
        weight: i.weight,
        met: !!i.met,
        note: i.note,
      })),
      thresholdPct: v.thresholdPct,
    }),
    sample: () => ({
      thresholdPct: 70,
      items: [
        { label: "Joint is tight", critical: true, weight: 2, met: true },
        { label: "Surface is smooth", weight: 1, met: true },
      ],
    }),
  },
  {
    code: "POE-ASMT-029",
    screen: "plan",
    group: "records",
    title: "Prepare oral questions",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Enough questions per criterion, with model answers, and a good share of open questions.",
    fields: [
      F.unit(),
      F.num("minQuestionsPerCriterion", "Questions per criterion", { min: 1, max: 5, initial: 1 }),
      F.rows("questions", "Questions", [
        F.criterion({ dependsOn: "unitId" }),
        F.text("text", "Question"),
        F.pick("type", "Type", ["open", "scenario", "closed"]),
        F.lines("points", "Model answer points"),
        F.pick("difficulty", "Difficulty", ["basic", "intermediate", "advanced"], {
          required: false,
        }),
      ]),
    ],
    build: (v, x) => ({
      questions: v.questions.map((q: any, i: number) => ({
        id: `Q${i + 1}`,
        criterionId: q.criterionId,
        text: q.text,
        type: q.type,
        modelAnswerPoints: q.points ?? [],
        difficulty: q.difficulty,
      })),
      minQuestionsPerCriterion: v.minQuestionsPerCriterion,
      criterionIds: x.criteria(v.unitId).map((k) => k.id),
    }),
    sample: (s) => ({
      unitId: s.unit,
      minQuestionsPerCriterion: 1,
      questions: [
        {
          criterionId: s.criteria[0],
          text: "How do you check a line is square?",
          type: "open",
          points: ["Use a try square", "Check against the edge"],
        },
      ],
    }),
  },
  {
    code: "POE-ASMT-030",
    screen: "plan",
    group: "records",
    title: "Sufficiency checklist (valid, authentic, current, sufficient)",
    personas: ["trainer", "assessor", "verifier"],
    purpose:
      "Per criterion, are the four tests met? Produces readiness for judgement, never a competence decision.",
    fields: [
      F.unit(),
      F.rows("checks", "Checks", [
        F.criterion({ dependsOn: "unitId" }),
        F.yes("valid", "Valid"),
        F.yes("authentic", "Authentic"),
        F.yes("current", "Current"),
        F.yes("sufficient", "Sufficient"),
        F.text("note", "Note", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      checks: v.checks.map((c: any) => ({
        criterionId: c.criterionId,
        valid: !!c.valid,
        authentic: !!c.authentic,
        current: !!c.current,
        sufficient: !!c.sufficient,
        note: c.note,
      })),
      criterionIds: x.criteria(v.unitId).map((k) => k.id),
    }),
    sample: (s) => ({
      unitId: s.unit,
      checks: [
        {
          criterionId: s.criteria[0],
          valid: true,
          authentic: true,
          current: true,
          sufficient: true,
        },
      ],
    }),
  },
  {
    code: "POE-ASMT-031",
    screen: "plan",
    group: "records",
    title: "Check task feedback",
    personas: ["trainer", "assessor"],
    purpose:
      "Formative feedback must not state an outcome. Summative feedback is labelled provisional until confirmed.",
    fields: [
      F.area("text", "Feedback", { min: 15 }),
      F.criterion({ id: "criterionIds", label: "Criteria", multi: true, required: false }),
      F.yes("outcomeStated", "The feedback states an outcome"),
      F.yes("summative", "This is summative feedback"),
    ],
    build: (v) => ({
      feedback: {
        text: v.text,
        criterionIds: v.criterionIds ?? [],
        outcomeStated: !!v.outcomeStated,
      },
      summative: !!v.summative,
    }),
    sample: () => ({
      text: "Your measurements are accurate. Try checking the angle with the square before cutting.",
    }),
  },
  {
    code: "POE-ASMT-032",
    screen: "plan",
    group: "records",
    title: "Check the assessment timetable",
    personas: ["trainer", "assessor", "coordinator"],
    purpose: "No assessor, venue or learner is double-booked and no venue is over capacity.",
    fields: [
      F.rows("slots", "Sessions", [
        F.text("id", "Id"),
        F.when("start", "Start"),
        F.when("end", "End"),
        F.lines("learnerIds", "Learners"),
        F.assessor(),
        F.text("venueId", "Venue"),
        F.num("venueCapacity", "Venue capacity", { required: false, min: 1, max: 500 }),
      ]),
    ],
    build: (v) => ({ slots: v.slots }),
    sample: (s) => ({
      slots: [
        {
          id: "S1",
          start: dateTime(s.inDays(3)),
          end: dateTime(s.inDays(3), "11:00"),
          learnerIds: ["L1"],
          assessorId: s.assessor,
          venueId: "WS1",
          venueCapacity: 10,
        },
      ],
    }),
  },
  {
    code: "POE-ASMT-033",
    screen: "plan",
    group: "formative",
    title: "Check a reasonable adjustment",
    personas: ["assessor", "coordinator", "admin"],
    purpose:
      "Whether an adjustment applies on the assessment date, and which parts of the record stay restricted.",
    fields: [
      F.text("type", "Type of adjustment"),
      F.area("description", "What changes", { min: 10 }),
      F.staff({ id: "approvedBy", label: "Approved by", required: false }),
      F.date("validFrom", "Valid from"),
      F.date("validTo", "Valid until", { required: false }),
      F.yes("altersStandard", "It changes the standard being assessed"),
      F.date("assessmentDate", "Assessment date"),
    ],
    build: (v) => ({
      adjustment: {
        type: v.type,
        description: v.description,
        approvedBy: v.approvedBy,
        validFrom: v.validFrom,
        validTo: v.validTo,
        alteresStandard: !!v.altersStandard,
      },
      assessmentDate: v.assessmentDate,
    }),
    sample: (s) => ({
      type: "extra_time",
      description: "Fifteen extra minutes for the written test",
      approvedBy: "C1",
      validFrom: s.inDays(-10),
      assessmentDate: s.today,
    }),
  },
  {
    code: "POE-ASMT-035",
    screen: "plan",
    group: "formative",
    title: "Keep practice assessment out of decisions",
    personas: ["trainer", "assessor", "verifier", "coordinator", "admin"],
    purpose: "A formative record may never be used as a decision. Summative records may.",
    fields: [
      F.pick("type", "Record type", ["formative", "summative"]),
      F.text("outcome", "Outcome", { required: false }),
      F.yes("feedbackOnly", "Feedback only"),
      F.yes("asDecision", "I want to use it as a decision"),
    ],
    build: (v) => ({
      record: { type: v.type, outcome: v.outcome, feedbackOnly: !!v.feedbackOnly },
      asDecision: !!v.asDecision,
    }),
    summarise: (o) =>
      yesNo(o.allowed, "This can be used.", "This cannot be used as a decision.", undefined, [
        { title: "Why", items: [o.reason] },
      ]),
    sample: () => ({ type: "summative", outcome: "competent", asDecision: true }),
  },
  {
    code: "POE-ASMT-036",
    screen: "plan",
    group: "tools",
    title: "Review or retire tools",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Which tools are due for review, overdue, or should be retired because they are unused or their curriculum has ended.",
    fields: [F.num("reviewEveryMonths", "Review every (months)", { min: 1, max: 60, initial: 12 })],
    build: (v, x) => ({
      tools: x.recs("tool").map((r) => ({
        id: r.doc.id,
        version: r.doc.version,
        status: r.doc.status,
        lastReviewedOn: r.doc.lastReviewedOn ?? x.today,
        usesLast12Months: r.doc.uses ?? 0,
      })),
      reviewEveryMonths: v.reviewEveryMonths,
      asOf: x.today,
    }),
    summarise: (o) =>
      sum(
        o.length
          ? `${o.filter((t: any) => t.action !== "ok").length} of ${o.length} tool(s) need attention.`
          : "No tools are registered yet.",
        o.some((t: any) => t.action !== "ok") ? "warning" : "success",
        undefined,
        o.length
          ? [
              {
                title: "Tools",
                items: o.map((t: any) => `${t.id}: ${t.action.replace(/_/g, " ")} (${t.reason})`),
              },
            ]
          : [],
      ),
    sample: () => ({ reviewEveryMonths: 12 }),
  },
  {
    code: "POE-ASMT-038",
    screen: "plan",
    group: "tools",
    title: "Record the tool used for each decision",
    personas: ["assessor", "coordinator", "verifier", "admin"],
    purpose:
      "Every decision must name the approved tool it used. Register a tool, approve it (a different person), link it to a decision, or audit.",
    fields: [
      F.pick("op", "What to do", [
        ["audit", "Audit decisions"],
        ["register", "Register a tool"],
        ["approve", "Approve a tool"],
        ["link", "Link a tool to a decision"],
      ]),
      F.text("id", "Tool id", { required: false }),
      F.text("name", "Name", { required: false }),
      F.text("version", "Version", { required: false }),
      F.pick("method", "Method", METHODS, { required: false }),
      F.portfolio({ required: false }),
      F.decision({ required: false }),
    ],
    build: (v) =>
      v.op === "register"
        ? {
            op: "register",
            tool: {
              id: v.id,
              name: v.name,
              version: v.version ?? "1",
              method: v.method ?? "observation",
            },
          }
        : v.op === "approve"
          ? { op: "approve", id: v.id }
          : v.op === "link"
            ? { op: "link", decisionId: v.decisionId, toolId: v.id }
            : { op: "audit", portfolioId: v.portfolioId },
    sample: () => ({ op: "audit" }),
  },
];
void days;
