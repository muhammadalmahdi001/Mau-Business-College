import { C } from "../../runtime/collections";
import { declarationSigned } from "../learner";
import { F4B, type LogDoc, type PlacementDoc } from "../f4b/store";
import * as F from "./fields";
import { at, days } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Continuous assessment tracking and evidence capture (describe, files, organise). */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const STAFF = ["trainer", "assessor", "coordinator"] as const;
const COMPETENT = ["competent", "c"];
const learnerOf = (x: X, v: any): string => v.learnerId ?? x.actorId;
const logsOf = (x: X, learnerId: string): LogDoc[] =>
  x.c.app.store.list<LogDoc>(F4B.log, (l) => l.learnerId === learnerId).map((r) => r.doc);
const placementOf = (x: X, learnerId: string): PlacementDoc | null =>
  x.c.app.store
    .list<PlacementDoc>(F4B.placement, (p) => p.learnerId === learnerId)
    .map((r) => r.doc)[0] ?? null;
const learnerOpt = (): any => F.learner({ required: false, help: "Leave empty for yourself" });
const dt = (d: string, t = "09:00") => `${d}T${t}:00Z`;

export const SPECS_B2: Feature[] = [
  /* ---------------------------------------------------------------- continuous assessment */
  {
    code: "POE-CONT-001",
    screen: "tracking",
    group: "events",
    title: "Record an assessment event",
    personas: ["trainer", "assessor"],
    purpose:
      "One record for each observation, test, practical task, visit or simulation, with attendance and tool.",
    fields: [
      F.learner(),
      F.unit(),
      F.pick("type", "Type", [
        "observation",
        "questioning",
        "written_test",
        "practical_task",
        "project_checkpoint",
        "workplace_visit",
        "simulation_task",
      ]),
      F.date("heldOn", "Held on"),
      F.criteria(),
      F.yes("summative", "Summative"),
      F.text("toolRef", "Tool used", { required: false }),
      F.yes("attended", "The learner attended"),
      F.text("reasonIfAbsent", "Reason for absence", { required: false }),
    ],
    build: (v, x) => ({
      event: {
        type: v.type,
        unitId: v.unitId,
        learnerId: v.learnerId,
        heldOn: v.heldOn,
        assessorId: x.actorId,
        criterionIds: v.criterionIds,
        summative: !!v.summative,
        toolRef: v.toolRef,
        attended: !!v.attended,
        reasonIfAbsent: v.reasonIfAbsent,
      },
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("cont-event", `${v.learnerId}:${v.heldOn}:${v.type}`, {
          learnerId: v.learnerId,
          unitId: v.unitId,
          type: v.type,
          heldOn: v.heldOn,
          status: o.status,
          summative: !!v.summative,
        });
    },
    sample: (s) => ({
      learnerId: s.learner,
      unitId: s.unit,
      type: "practical_task",
      heldOn: s.today,
      criterionIds: s.criteria.slice(0, 1),
      attended: true,
    }),
  },
  {
    code: "POE-CONT-006",
    screen: "tracking",
    group: "reassess",
    title: "Is a reassessment opportunity open?",
    personas: [...STAFF],
    purpose: "Attempts used, attempts allowed and the cooling-off period before the next try.",
    fields: [
      F.portfolio(),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 10, initial: 3 }),
      F.num("coolingOffDays", "Days between attempts", {
        required: false,
        min: 0,
        max: 60,
        initial: 7,
      }),
      F.yes("policyBlocked", "Policy blocks a retry"),
    ],
    build: (v, x) => ({
      attempts: x.decisions(v.portfolioId).map((d) => ({ at: d.decidedAt, outcome: d.outcome })),
      maxAttempts: v.maxAttempts,
      coolingOffDays: v.coolingOffDays,
      asOf: at(x),
      policyBlocked: !!v.policyBlocked,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, maxAttempts: 3, coolingOffDays: 7 }),
  },
  {
    code: "POE-CONT-009",
    screen: "tracking",
    group: "readiness",
    title: "Track workplace evidence needed",
    personas: [...ALL],
    purpose:
      "Hours, task types and supervisor-signed share from the work log, against what the placement requires.",
    fields: [
      learnerOpt(),
      F.num("minSignedPct", "Supervisor-signed share needed (%)", {
        min: 0,
        max: 100,
        initial: 60,
      }),
    ],
    build: (v, x) => {
      const id = learnerOf(x, v);
      const p = placementOf(x, id);
      return {
        requirements: {
          totalHours: p?.requiredHours ?? 0,
          requiredTaskTypes: p?.requiredTaskTypes ?? [],
          minSupervisorSignedPct: v.minSignedPct,
        },
        logs: logsOf(x, id).map((l) => ({
          hours: l.hours,
          taskTypes: l.taskCodes,
          supervisorSigned: !!l.signedOn,
        })),
      };
    },
    sample: () => ({ minSignedPct: 60 }),
  },
  {
    code: "POE-CONT-012",
    screen: "tracking",
    group: "events",
    title: "See a learner’s progress over time",
    personas: [...STAFF],
    purpose: "From trainer observations: improving, declining, flat, or stuck on a plateau.",
    fields: [
      F.rows("observations", "Observations", [
        F.date("on", "Date"),
        F.pick("level", "Level", ["not_yet", "developing", "mostly", "consistent"]),
      ]),
      F.num("plateauWindow", "Plateau window", { required: false, min: 2, max: 10 }),
    ],
    build: (v) => ({ observations: v.observations, plateauWindow: v.plateauWindow }),
    save: (_o, v, x) => {
      x.putRec("trainer-observations", `${x.actorId}:${x.now.getTime()}`, {
        observations: v.observations,
      });
    },
    sample: (s) => ({
      observations: [
        { on: s.inDays(-20), level: "developing" },
        { on: s.inDays(-10), level: "mostly" },
        { on: s.inDays(-1), level: "consistent" },
      ],
    }),
  },
  {
    code: "POE-CONT-014",
    screen: "tracking",
    group: "events",
    title: "Assessment attendance",
    personas: [...STAFF],
    purpose: "Attendance rate per learner and who is below the threshold.",
    fields: [
      F.num("thresholdPct", "Threshold (%)", { min: 1, max: 100, initial: 80 }),
      F.rows("sessions", "Sessions", [
        F.text("id", "Session"),
        F.learner(),
        F.pick("status", "Status", ["present", "late", "absent", "excused"]),
      ]),
    ],
    build: (v) => ({ sessions: v.sessions, thresholdPct: v.thresholdPct, lateCountsAs: 0.5 }),
    sample: (s) => ({
      thresholdPct: 80,
      sessions: [
        { id: "S1", learnerId: s.learner, status: "present" },
        { id: "S2", learnerId: s.learner, status: "late" },
      ],
    }),
  },
  {
    code: "POE-CONT-016",
    screen: "tracking",
    group: "reassess",
    title: "Unit completion review",
    personas: ["trainer", "assessor", "coordinator"],
    purpose:
      "A unit is ready for completion when its criteria are decided, evidence is enough and there are no open actions or returns.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.num("minEvidencePerCriterion", "Evidence per criterion", { min: 1, max: 5, initial: 1 }),
    ],
    build: (v, x) => {
      const ks = x.criteria(v.unitId);
      const ev = x.evidenceOf(v.portfolioId);
      return {
        criteria: ks.map((k) => ({
          id: k.id,
          code: k.code ?? k.id,
          required: k.mandatory !== false,
        })),
        decisions: x
          .decisions(v.portfolioId)
          .filter((d) => d.criterionId)
          .map((d) => ({ criterionId: d.criterionId!, outcome: d.outcome, status: d.status })),
        evidenceCoverage: Object.fromEntries(
          ks.map((k) => [
            k.id,
            ev.filter((e) => e.status === "accepted" && (e.criterionIds ?? []).includes(k.id))
              .length,
          ]),
        ),
        minEvidencePerCriterion: v.minEvidencePerCriterion,
        openActions: x.c.app.store.list<any>(
          C.correctiveAction,
          (a) => a.portfolioId === v.portfolioId && a.status === "open",
        ).length,
        openReturns: ev.filter((e) => e.status === "returned").length,
      };
    },
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit, minEvidencePerCriterion: 1 }),
  },
  {
    code: "POE-CONT-019",
    screen: "tracking",
    group: "readiness",
    title: "Configure readiness checks",
    personas: [...ALL],
    purpose:
      "Choose which checks count for readiness and their thresholds; each is tested against the facts of the portfolio.",
    fields: [
      F.portfolio(),
      F.rows("checks", "Checks", [
        F.pick("kind", "Check", [
          "min_coverage_pct",
          "no_open_returns",
          "declarations_signed",
          "practical_tasks_done",
          "min_workplace_hours",
        ]),
        F.num("threshold", "Threshold", { required: false, min: 0, max: 10000 }),
      ]),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ks = x.criteria();
      const ev = x.evidenceOf(p.id);
      const covered = ks.filter((k) =>
        ev.some((e) => e.status === "accepted" && (e.criterionIds ?? []).includes(k.id)),
      ).length;
      return {
        checks: v.checks.map((c: any, i: number) => ({
          id: `K${i + 1}`,
          label: String(c.kind).replace(/_/g, " "),
          kind: c.kind,
          threshold: c.threshold,
        })),
        facts: {
          coveragePct: ks.length ? Math.round((covered / ks.length) * 100) : 0,
          openReturns: ev.filter((e) => e.status === "returned").length,
          declarationsSigned: !!declarationSigned(x.c, p),
          practicalOutstanding: x.tasks().filter((t) => t.kind === "practical").length,
          workplaceHours: logsOf(x, p.learnerId).reduce((n, l) => n + l.hours, 0),
        },
      };
    },
    save: (_o, v, x) => {
      x.putRec("readiness-config", x.actorId, { checks: v.checks });
    },
    summarise: (o) =>
      yesNo(o.ready, "Ready.", "Not ready yet.", undefined, [
        {
          title: "Checks",
          items: o.results.map((r: any) => `${r.pass ? "✔" : "✘"} ${r.label}: ${r.detail}`),
        },
      ]),
    sample: (s) => ({
      portfolioId: s.portfolio,
      checks: [{ kind: "no_open_returns" }, { kind: "min_coverage_pct", threshold: 50 }],
    }),
  },

  /* ---------------------------------------------------------------- evidence capture: observed and recorded */
  {
    code: "POE-EVID-010",
    screen: "capture",
    group: "observed",
    title: "Trainer observation",
    personas: ["trainer"],
    purpose:
      "A trainer’s observation is supporting evidence. It never states competence; that is the assessor’s call.",
    fields: [
      F.unit(),
      F.date("observedOn", "Observed on"),
      F.criteria(),
      F.area("notes", "What you saw", { min: 20 }),
      F.yes("claimsCompetence", "I am stating the learner is competent"),
    ],
    build: (v, x) => ({
      trainerId: x.actorId,
      trainerUnits: x.units().map((u) => u.id),
      unitId: v.unitId,
      observedOn: v.observedOn,
      recordedOn: x.today,
      criterionIds: v.criterionIds,
      notes: v.notes,
      claimsCompetence: !!v.claimsCompetence,
    }),
    save: (o, v, x) => {
      if (o.valid)
        x.putRec("observed-evidence", `trainer:${x.now.getTime()}`, {
          by: x.actorId,
          unitId: v.unitId,
          observedOn: v.observedOn,
        });
    },
    sample: (s) => ({
      unitId: s.unit,
      observedOn: s.inDays(-1),
      criteria: s.criteria,
      criterionIds: s.criteria.slice(0, 1),
      notes:
        "Learner measured and marked three boards without help and checked each against the drawing.",
    }),
  },
  {
    code: "POE-EVID-011",
    screen: "capture",
    group: "observed",
    title: "Assessor observation",
    personas: ["assessor"],
    purpose:
      "Record what you observed per criterion. You must be authorised for the unit and declare no conflict.",
    fields: [
      F.learner(),
      F.yes("authorised", "I am authorised for this unit"),
      F.yes("conflict", "I have a conflict"),
      F.rows("criteria", "Criteria", [
        F.criterion(),
        F.yes("observed", "Observed"),
        F.pick("outcome", "Result", ["met", "not_met"], { required: false }),
        F.text("note", "Note", { required: false }),
      ]),
      F.yes("declaration", "I declare this is accurate"),
    ],
    build: (v, x) => ({
      assessorId: x.actorId,
      learnerId: v.learnerId,
      authorisedForUnit: !!v.authorised,
      criteria: v.criteria.map((c: any) => ({
        criterionId: c.criterionId,
        observed: !!c.observed,
        outcome: c.outcome,
        note: c.note,
      })),
      declaration: !!v.declaration,
      conflict: !!v.conflict,
    }),
    sample: (s) => ({
      learnerId: s.learner,
      authorised: true,
      criteria: [{ criterionId: s.criteria[0], observed: true, outcome: "met" }],
      declaration: true,
    }),
  },
  {
    code: "POE-EVID-012",
    screen: "capture",
    group: "observed",
    title: "Supervisor observation",
    personas: ["trainer"],
    purpose:
      "Supervisors report what they saw. They cannot rate competence, and their authorisation must be valid on that date.",
    fields: [
      F.text("employerId", "Employer"),
      F.date("authorisedFrom", "Authorised from"),
      F.date("observedOn", "Observed on"),
      F.lines("tasks", "Tasks seen"),
      F.num("hours", "Hours", { min: 0.5, max: 200 }),
      F.area("comment", "Comment", { min: 10 }),
      F.yes("ratesCompetence", "I am rating competence"),
    ],
    build: (v, x) => ({
      supervisor: { id: x.actorId, authorisedFrom: v.authorisedFrom, employerId: v.employerId },
      employerId: v.employerId,
      observedOn: v.observedOn,
      tasks: v.tasks,
      hours: v.hours,
      comment: v.comment,
      ratesCompetence: !!v.ratesCompetence,
    }),
    sample: (s) => ({
      employerId: "EMP1",
      authorisedFrom: s.inDays(-90),
      observedOn: s.inDays(-1),
      tasks: ["Cut boards to length"],
      hours: 6,
      comment: "Worked carefully and safely all day.",
    }),
    expect: "refuse",
  },
  /* ---------------------------------------------------------------- scripts and checklists */
  {
    code: "POE-EVID-015",
    screen: "capture",
    group: "scripts",
    title: "Capture a written script",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Page counts must match, the invigilator is named and, for blind marking, the marking code replaces the name.",
    fields: [
      F.learner(),
      F.text("candidateNo", "Candidate number"),
      F.text("paperCode", "Paper"),
      F.date("sittingDate", "Sitting date"),
      F.num("pagesDeclared", "Pages the learner wrote", { min: 1, max: 200 }),
      F.num("pagesScanned", "Pages scanned", { min: 1, max: 200 }),
      F.text("invigilator", "Invigilator"),
      F.text("sealNo", "Seal number", { required: false }),
      F.yes("blindMarking", "Blind marking"),
      F.yes("nameVisible", "The name shows on the scan"),
    ],
    build: (v, x) => ({
      script: {
        candidateNo: v.candidateNo,
        learnerId: v.learnerId,
        paperCode: v.paperCode,
        sittingDate: v.sittingDate,
        pagesDeclared: v.pagesDeclared,
        pagesScanned: v.pagesScanned,
        invigilator: v.invigilator,
        sealNo: v.sealNo,
      },
      blindMarking: !!v.blindMarking,
      nameVisibleOnScan: !!v.nameVisible,
      codeSecret: String(x.c.app.options.secret).slice(0, 32),
    }),
    sample: (s) => ({
      learnerId: s.learner,
      candidateNo: "C-001",
      paperCode: "W1",
      sittingDate: s.inDays(-3),
      pagesDeclared: 4,
      pagesScanned: 4,
      invigilator: "T. Trainer",
      blindMarking: true,
    }),
  },
  {
    code: "POE-EVID-016",
    screen: "capture",
    group: "scripts",
    title: "Completed observation checklist",
    personas: ["trainer", "assessor"],
    purpose: "Critical items must be “yes”. Non-critical items must reach a minimum share.",
    fields: [
      F.num("minNonCriticalPct", "Non-critical items needed (%)", {
        min: 0,
        max: 100,
        initial: 80,
      }),
      F.rows("items", "Checklist", [
        F.text("id", "Item"),
        F.yes("critical", "Critical"),
        F.pick("response", "Response", ["yes", "no", "na"]),
        F.text("comment", "Comment", { required: false }),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any) => ({
        id: i.id,
        critical: !!i.critical,
        response: i.response,
        comment: i.comment,
      })),
      minNonCriticalPct: v.minNonCriticalPct,
    }),
    sample: () => ({
      minNonCriticalPct: 80,
      items: [
        { id: "Wears eye protection", critical: true, response: "yes" },
        { id: "Clears the bench", response: "yes" },
      ],
    }),
  },
  {
    code: "POE-EVID-017",
    screen: "capture",
    group: "scripts",
    title: "Completed product checklist",
    personas: ["trainer", "assessor"],
    purpose:
      "Measured sizes against tolerance and visual checks. Missing measurements make it incomplete.",
    fields: [
      F.rows("items", "Items", [
        F.text("label", "Item"),
        F.num("nominal", "Drawing size", { required: false, min: 0, max: 100000 }),
        F.num("tolerance", "± tolerance", { required: false, min: 0, max: 1000 }),
        F.num("measured", "Measured", { required: false, min: 0, max: 100000 }),
        F.yes("visualOk", "Looks right"),
        F.yes("critical", "Critical"),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any, n: number) => ({
        id: `P${n + 1}`,
        label: i.label,
        nominal: i.nominal,
        tolerance: i.tolerance,
        measured: i.measured,
        visualOk: !!i.visualOk,
        critical: !!i.critical,
      })),
    }),
    sample: () => ({
      items: [
        { label: "Length", nominal: 600, tolerance: 1, measured: 600.4, critical: true },
        { label: "Finish", visualOk: true },
      ],
    }),
  },
  {
    code: "POE-EVID-018",
    screen: "capture",
    group: "scripts",
    title: "Marked script and feedback",
    personas: ["trainer", "assessor", "verifier"],
    purpose:
      "Marks add up, lost marks carry feedback, and a second mark is compared with the first.",
    fields: [
      F.num("recordedTotal", "Total written on the script", { required: false, min: 0, max: 1000 }),
      F.num("secondMarkTotal", "Second marker’s total", { required: false, min: 0, max: 1000 }),
      F.num("passMarkPct", "Pass mark (%)", { min: 1, max: 100, initial: 50 }),
      F.rows("questions", "Questions", [
        F.text("id", "Question"),
        F.num("max", "Out of", { min: 1, max: 100 }),
        F.num("awarded", "Awarded", { min: 0, max: 100 }),
        F.text("comment", "Feedback", { required: false }),
      ]),
    ],
    build: (v) => ({
      questions: v.questions,
      recordedTotal: v.recordedTotal,
      secondMarkTotal: v.secondMarkTotal,
      tolerancePct: 10,
      passMarkPct: v.passMarkPct,
    }),
    sample: () => ({
      passMarkPct: 50,
      recordedTotal: 15,
      questions: [
        { id: "Q1", max: 10, awarded: 8 },
        { id: "Q2", max: 10, awarded: 7, comment: "Missed the safety step" },
      ],
    }),
  },
  /* ---------------------------------------------------------------- lab and live sessions */
  {
    code: "POE-EVID-019",
    screen: "capture",
    group: "lab",
    title: "Bring in a lab activity as evidence",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Only approved activity kinds, long enough, by the right learner. It is always labelled as simulated and may need assessor review.",
    fields: [
      F.learner(),
      F.text("activityId", "Activity id"),
      F.text("kind", "Activity kind", { initial: "bookkeeping" }),
      F.when("startedAt", "Started"),
      F.when("completedAt", "Finished"),
      F.num("durationMin", "Minutes", { min: 1, max: 600 }),
      F.num("score", "Score", { required: false, min: 0, max: 100 }),
    ],
    build: (v, x) => ({
      activity: {
        id: v.activityId,
        kind: v.kind,
        learnerId: v.learnerId,
        startedAt: v.startedAt,
        completedAt: v.completedAt,
        durationMin: v.durationMin,
        score: v.score,
      },
      expectedLearnerId: v.learnerId,
      approvedKinds: x
        .recs("vbl-kind")
        .map((r) => ({
          kind: r.doc.kind,
          minDurationMin: r.doc.minDurationMin,
          requiresAssessorReview: !!r.doc.requiresAssessorReview,
        }))
        .concat([{ kind: "bookkeeping", minDurationMin: 10, requiresAssessorReview: true }]),
    }),
    sample: (s) => ({
      learnerId: s.learner,
      activityId: "VBL-1",
      kind: "bookkeeping",
      startedAt: dt(s.inDays(-2)),
      completedAt: dt(s.inDays(-2), "10:00"),
      durationMin: 60,
      score: 80,
    }),
  },
  {
    code: "POE-EVID-020",
    screen: "capture",
    group: "lab",
    title: "Accept simulator output",
    personas: ["trainer", "assessor", "coordinator"],
    purpose:
      "Only from approved simulators and versions, and never the sole evidence for criteria that need real work.",
    fields: [
      F.learner(),
      F.text("simulatorId", "Simulator"),
      F.text("toolVersion", "Version"),
      F.text("resultSha256", "Result fingerprint (SHA-256)"),
      F.text("rerunSha256", "Fingerprint after a rerun", { required: false }),
      F.when("ranAt", "Ran at"),
      F.lines("approved", "Approved versions of this simulator"),
      F.lines("claimed", "Criteria claimed"),
      F.lines("realWork", "Criteria needing real work", { required: false }),
    ],
    build: (v) => ({
      output: {
        simulatorId: v.simulatorId,
        toolVersion: v.toolVersion,
        parameters: {},
        resultSha256: v.resultSha256,
        ranAt: v.ranAt,
        learnerId: v.learnerId,
      },
      approvedTools: [{ simulatorId: v.simulatorId, versions: v.approved }],
      rerunResultSha256: v.rerunSha256,
      criteriaNeedingRealWork: v.realWork ?? [],
      criteriaClaimed: v.claimed,
    }),
    sample: (s) => ({
      learnerId: s.learner,
      simulatorId: "SIM-1",
      toolVersion: "2",
      resultSha256: "a".repeat(64),
      rerunSha256: "a".repeat(64),
      ranAt: dt(s.inDays(-1)),
      approved: ["2"],
      claimed: ["1.1"],
    }),
  },
  {
    code: "POE-EVID-021",
    screen: "capture",
    group: "lab",
    title: "Live-session practical evidence",
    personas: ["trainer", "assessor"],
    purpose:
      "A live session counts as evidence only if the mode is permitted, an assessor was present, everyone consented and the times make sense.",
    fields: [
      F.pick("mode", "How it was held", ["in_person", "video", "hybrid"]),
      F.when("scheduledStart", "Planned start"),
      F.when("scheduledEnd", "Planned end"),
      F.when("actualStart", "Started"),
      F.when("actualEnd", "Ended"),
      F.yes("assessorPresent", "An assessor was present"),
      F.yes("recorded", "It was recorded"),
      F.rows("participants", "Who took part", [
        F.text("id", "Person"),
        F.pick("role", "Role", ["learner", "assessor", "supervisor", "peer", "client"]),
        F.yes("consented", "Agreed to be recorded"),
      ]),
    ],
    build: (v, x) => ({
      permittedModes: ["in_person", "video", "hybrid"],
      session: {
        id: `LS-${x.now.getTime()}`,
        mode: v.mode,
        scheduledStart: v.scheduledStart,
        scheduledEnd: v.scheduledEnd,
        actualStart: v.actualStart,
        actualEnd: v.actualEnd,
        assessorPresent: !!v.assessorPresent,
        recorded: !!v.recorded,
        recordingSha256: v.recorded ? "b".repeat(64) : undefined,
        participants: v.participants.map((p: any) => ({
          id: p.id,
          role: p.role,
          consented: !!p.consented,
        })),
      },
    }),
    save: (o, _v, x) => {
      if (o.acceptable)
        x.putRec("live-session", `${x.now.getTime()}`, {
          by: x.actorId,
          durationMin: o.durationMin,
        });
    },
    sample: (s) => ({
      mode: "in_person",
      scheduledStart: dt(s.inDays(-1)),
      scheduledEnd: dt(s.inDays(-1), "11:00"),
      actualStart: dt(s.inDays(-1)),
      actualEnd: dt(s.inDays(-1), "10:50"),
      assessorPresent: true,
      participants: [
        { id: "L1", role: "learner", consented: true },
        { id: "A1", role: "assessor", consented: true },
      ],
    }),
  },
  /* ---------------------------------------------------------------- describe the evidence */
  {
    code: "POE-EVID-026",
    screen: "capture",
    group: "describe",
    title: "Title and describe evidence",
    personas: [...ALL],
    purpose: "A good title says what the evidence shows. “Photo” or “Work” is not enough.",
    fields: [F.text("title", "Title"), F.area("description", "Description", { min: 10 })],
    build: (v) => ({ title: v.title, description: v.description }),
    sample: () => ({
      title: "Frame joint cut at the bench",
      description: "Photo of the finished corner joint beside the drawing",
    }),
  },
  {
    code: "POE-EVID-028",
    screen: "capture",
    group: "describe",
    title: "Record the collection date",
    personas: [...ALL],
    purpose:
      "The date must make sense: not after upload, and inside the placement when it is workplace evidence.",
    fields: [
      F.date("collectedOn", "Collected on"),
      F.date("uploadedOn", "Uploaded on"),
      F.date("placementStart", "Placement start", { required: false }),
      F.date("placementEnd", "Placement end", { required: false }),
    ],
    build: (v) => ({
      collectedOn: v.collectedOn,
      uploadedOn: v.uploadedOn,
      workplace:
        v.placementStart && v.placementEnd
          ? { start: v.placementStart, end: v.placementEnd }
          : undefined,
    }),
    sample: (s) => ({ collectedOn: s.inDays(-3), uploadedOn: s.today }),
  },
  {
    code: "POE-EVID-029",
    screen: "capture",
    group: "describe",
    title: "Describe the activity and context",
    personas: [...ALL],
    purpose:
      "Each kind of evidence needs certain details (place and purpose for practical work, scenario for simulation …).",
    fields: [
      F.pick("kind", "Kind", ["practical", "project", "workplace", "simulation", "written"]),
      F.text("activity", "Activity"),
      F.text("location", "Where", { required: false }),
      F.text("purpose", "Why", { required: false }),
      F.text("toolsOrMethods", "Tools or methods", { required: false }),
      F.text("brief", "Brief", { required: false }),
      F.text("role", "Your role", { required: false }),
      F.text("outcome", "Outcome", { required: false }),
      F.text("employer", "Employer", { required: false }),
      F.text("supervisor", "Supervisor", { required: false }),
      F.text("task", "Task", { required: false }),
      F.text("scenario", "Scenario", { required: false }),
      F.text("platformActivityId", "Lab activity id", { required: false }),
      F.text("assessmentTask", "Assessment task", { required: false }),
      F.text("conditions", "Conditions", { required: false }),
    ],
    build: (v) => {
      const { kind, ...context } = v;
      return { kind, context };
    },
    sample: () => ({
      kind: "practical",
      activity: "Cut a joint",
      location: "Workshop 2",
      purpose: "Show accurate cutting",
      toolsOrMethods: "Tenon saw and square",
    }),
  },
  {
    code: "POE-EVID-030",
    screen: "capture",
    group: "describe",
    title: "Your part in team work",
    personas: [...ALL],
    purpose: "For team evidence, say what you did and who can confirm it.",
    fields: [
      F.yes("individual", "I did this alone"),
      F.num("teamSize", "Team size", { required: false, min: 2, max: 50 }),
      F.area("contributionStatement", "What I did", { required: false }),
      F.lines("teammates", "Teammates who confirm", { required: false }),
    ],
    build: (v) => ({
      individual: !!v.individual,
      teamSize: v.teamSize,
      contributionStatement: v.contributionStatement,
      teammateConfirmations: v.teammates,
    }),
    sample: () => ({
      individual: false,
      teamSize: 3,
      contributionStatement:
        "I measured and cut the four side pieces while the others prepared the base and the finish.",
      teammates: ["Brian", "Grace"],
    }),
  },
  {
    code: "POE-EVID-031",
    screen: "capture",
    group: "describe",
    title: "Who created this evidence?",
    personas: [...ALL],
    purpose:
      "Source and creator are kept with the evidence. When someone else uploaded it, that is recorded as their claim.",
    fields: [
      F.pick("source", "Source", [
        "learner",
        "trainer",
        "assessor",
        "supervisor",
        "third_party",
        "vbl",
        "system",
      ]),
      F.text("creatorName", "Creator name", { required: false }),
      F.text("creatorContact", "Creator contact", { required: false }),
      F.text("vblActivityId", "Lab activity id", { required: false }),
    ],
    build: (v, x) => ({
      source: v.source,
      creator: {
        id: v.source === "learner" ? x.actorId : undefined,
        name: v.creatorName,
        contact: v.creatorContact,
      },
      vblActivityId: v.vblActivityId,
      uploadedBy: x.actorId,
    }),
    sample: () => ({ source: "learner" }),
  },
  {
    code: "POE-EVID-032",
    screen: "capture",
    group: "describe",
    title: "How was the evidence collected?",
    personas: [...ALL],
    purpose: "Each kind of evidence allows certain collection methods.",
    fields: [
      F.pick("kind", "Kind", [
        "observation",
        "demonstration",
        "document",
        "photo",
        "video",
        "audio",
        "questioning",
        "third_party_report",
        "simulation_output",
        "work_sample",
      ]),
      F.text("method", "Method", { initial: "upload" }),
    ],
    build: (v) => ({ kind: v.kind, method: v.method }),
    sample: () => ({ kind: "photo", method: "upload" }),
  },
  {
    code: "POE-EVID-036",
    screen: "capture",
    group: "describe",
    title: "Accessible descriptions",
    personas: [...ALL],
    purpose: "Pictures need alternative text; recordings need a transcript or captions.",
    fields: [
      F.text("mime", "File type", { initial: "image/png" }),
      F.text("altText", "Alternative text", { required: false }),
      F.area("transcript", "Transcript", { required: false }),
      F.area("caption", "Captions", { required: false }),
    ],
    build: (v) => ({
      mime: v.mime,
      altText: v.altText,
      transcript: v.transcript,
      caption: v.caption,
    }),
    sample: () => ({
      mime: "image/png",
      altText: "A plank on a bench with pencil lines at 300 mm and 600 mm",
    }),
  },
  {
    code: "POE-EVID-043",
    screen: "capture",
    group: "describe",
    title: "Record who submitted and when",
    personas: [...ALL],
    purpose:
      "Submission time and the identity method are kept. A delegate submitting for a learner is recorded as such.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("identityMethod", "How identity was confirmed", [
        "session",
        "mfa",
        "supervisor_attested",
      ]),
      F.learner({ id: "delegateOf", label: "Submitting for", required: false }),
    ],
    build: (v, x) => ({
      evidenceId: v.evidenceId,
      submitterId: x.actorId,
      ownerId: v.delegateOf ?? x.evidence(v.evidenceId).learnerId,
      delegateOf: v.delegateOf,
      identityMethod: v.identityMethod,
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      identityMethod: "session",
    }),
    expect: "refuse",
  },
  /* ---------------------------------------------------------------- files and uploads */
  {
    code: "POE-EVID-037",
    screen: "capture",
    group: "files",
    title: "Check a file before uploading",
    personas: [...ALL],
    purpose: "Allowed types and the size limit, so a file is not turned away after a long upload.",
    fields: [
      F.text("fileName", "File name"),
      F.text("mime", "File type", { initial: "image/png" }),
      F.num("sizeBytes", "Size (bytes)", { min: 1, max: 5_000_000_000 }),
    ],
    build: (v) => ({ fileName: v.fileName, mime: v.mime, sizeBytes: v.sizeBytes }),
    sample: () => ({ fileName: "joint.png", mime: "image/png", sizeBytes: 800000 }),
  },
  {
    code: "POE-EVID-038",
    screen: "capture",
    group: "files",
    title: "Plan a resumable upload",
    personas: [...ALL],
    purpose:
      "How many pieces a big file is sent in, and what would be left if the connection dropped.",
    fields: [
      F.num("totalBytes", "File size (bytes)", { min: 1, max: 5_000_000_000 }),
      F.num("chunkSize", "Piece size (bytes)", { min: 65536, max: 16_777_216, initial: 1_048_576 }),
    ],
    build: (v, x) => ({
      op: "start",
      uploadId: `PLAN-${x.now.getTime()}`,
      totalBytes: v.totalBytes,
      chunkSize: v.chunkSize,
    }),
    sample: () => ({ totalBytes: 5_000_000, chunkSize: 1_048_576 }),
  },
  {
    code: "POE-EVID-039",
    screen: "capture",
    group: "files",
    title: "What to do after an upload fails",
    personas: [...ALL],
    purpose: "Plain guidance for each kind of failure and whether it can be recovered.",
    fields: [
      F.num("status", "Error number shown (for example 413)", {
        required: false,
        min: 100,
        max: 599,
      }),
      F.text("code", "Error code shown", { required: false }),
      F.text("message", "Message shown", { required: false }),
      F.num("attempt", "Attempt number", { required: false, min: 1, max: 20, initial: 1 }),
    ],
    build: (v) => ({
      op: "classify",
      status: v.status,
      code: v.code,
      message: v.message,
      attempt: v.attempt,
    }),
    sample: () => ({ status: 413, attempt: 1 }),
  },
  /* ---------------------------------------------------------------- organise and find */
  {
    code: "POE-EVID-034",
    screen: "capture",
    group: "organise",
    title: "Read annotations on evidence",
    personas: [...ALL],
    purpose: "Threads of notes, showing only what your role may see.",
    fields: [F.portfolio(), F.evidence()],
    build: (v, x) => ({
      annotations: x
        .recs("annotation", (d) => d.evidenceId === v.evidenceId)
        .map((r, i) => ({
          id: `A${i}`,
          authorId: r.doc.authorId ?? r.by,
          authorRole: "internal_assessor",
          visibility: r.doc.visibility === "internal" ? "staff" : "all",
          text: r.doc.text,
          at: r.at,
        })),
      viewerRole: x.c.actor.roles[0],
      viewerId: x.actorId,
    }),
    summarise: (o) =>
      sum(
        o.length ? `${o.length} note(s) you can see.` : "No notes yet.",
        "neutral",
        undefined,
        o.length ? [{ title: "Notes", items: o.map((a: any) => `${a.authorId}: ${a.text}`) }] : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence }),
  },
  {
    code: "POE-EVID-046",
    screen: "capture",
    group: "organise",
    title: "Group evidence by unit",
    personas: [...ALL],
    purpose: "Evidence grouped by the unit of the criteria it supports, in folio order.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      evidence: x.evidenceOf(v.portfolioId),
      criteriaUnit: Object.fromEntries(x.criteria().map((k) => [k.id, k.unitId])),
    }),
    summarise: (o) =>
      sum(`${o.length} unit group(s).`, "neutral", undefined, [
        {
          title: "Groups",
          items: o.map((g: any) => `${g.unitId}: ${g.evidenceIds.length} item(s)`),
        },
      ]),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-EVID-048",
    screen: "capture",
    group: "organise",
    title: "Search and filter evidence",
    personas: [...ALL],
    purpose: "By words, status, tag and dates, in pages.",
    fields: [
      F.portfolio(),
      F.text("text", "Words", { required: false }),
      F.many(
        "status",
        "Status",
        ["draft", "submitted", "accepted", "returned", "rejected", "withdrawn", "superseded"],
        { required: false },
      ),
      F.date("from", "From", { required: false }),
      F.date("to", "Up to", { required: false }),
    ],
    build: (v, x) => ({
      evidence: x.evidenceOf(v.portfolioId),
      q: { text: v.text, status: v.status, from: v.from, to: v.to, page: 1, pageSize: 20 },
    }),
    summarise: (o) =>
      sum(
        `${o.total} item(s) found.`,
        "neutral",
        undefined,
        o.items.length
          ? [{ title: "Results", items: o.items.map((e: any) => `${e.title} (${e.status})`) }]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-EVID-049",
    screen: "capture",
    group: "organise",
    title: "May this evidence be downloaded?",
    personas: [...ALL],
    purpose:
      "Depends on who you are, whether it is confidential and whether a redacted copy exists.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("action", "What you want to do", ["download", "preview"]),
      F.yes("confidential", "It is confidential"),
      F.yes("redacted", "A redacted copy exists"),
      F.text("purpose", "Purpose", { required: false }),
    ],
    build: (v, x) => ({
      evidence: {
        learnerId: x.evidence(v.evidenceId).learnerId,
        status: x.evidence(v.evidenceId).status,
        confidential: !!v.confidential,
        redactedVersionAvailable: !!v.redacted,
      },
      action: v.action,
      purpose: v.purpose,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence, action: "preview" }),
  },
];
void COMPETENT;
void days;
void sum;
