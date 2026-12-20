import * as F from "./fields";
import { sum, type Feature } from "./kit";

/* Recognition of prior learning and the Virtual Business Lab link. */

const dt = (d: string, t = "09:00") => `${d}T${t}:00Z`;
const CANDIDATE = ["learner", "assessor"] as const;

export const SPECS_D3: Feature[] = [
  /* ---------------------------------------------------------------- RPL */
  {
    code: "POE-RPL-002",
    screen: "rpl",
    group: "candidate",
    title: "Choose an RPL pathway",
    personas: [...CANDIDATE, "coordinator", "admin"],
    purpose:
      "Checks the pathway is offered for the qualification, you have enough experience and the number of units is within the cap.",
    fields: [
      F.text("policyRef", "Policy reference", { initial: "RPL-1" }),
      F.text("version", "Policy version", { initial: "1" }),
      F.date("effectiveFrom", "In force from"),
      F.rows("pathways", "Pathways offered", [
        F.pick("pathway", "Pathway", ["portfolio", "challenge_test", "hybrid"]),
        F.num("minExperienceMonths", "Months of experience needed", { min: 0, max: 240 }),
        F.num("maxUnitsPct", "Most units that may be credited (%)", { min: 1, max: 100 }),
        F.lines("qualificationIds", "Qualifications"),
      ]),
      F.pick("pathway", "Your pathway", ["portfolio", "challenge_test", "hybrid"]),
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
      F.num("totalUnits", "Units in the qualification", { min: 1, max: 100 }),
      F.num("unitsRequested", "Units you want credit for", { min: 1, max: 100 }),
      F.num("experienceMonths", "Your months of experience", { min: 0, max: 600 }),
    ],
    build: (v, x) => ({
      policy: {
        policyRef: v.policyRef,
        version: v.version,
        effectiveFrom: v.effectiveFrom,
        pathways: v.pathways,
      },
      pathway: v.pathway,
      qualificationId: v.qualificationId,
      totalUnits: v.totalUnits,
      unitsRequested: v.unitsRequested,
      experienceMonths: v.experienceMonths,
      asOf: x.today,
    }),
    sample: (s) => ({
      policyRef: "RPL-1",
      version: "1",
      effectiveFrom: s.inDays(-200),
      pathways: [
        {
          pathway: "portfolio",
          minExperienceMonths: 12,
          maxUnitsPct: 60,
          qualificationIds: ["Q1"],
        },
      ],
      pathway: "portfolio",
      qualificationId: "Q1",
      totalUnits: 10,
      unitsRequested: 4,
      experienceMonths: 30,
    }),
  },
  {
    code: "POE-RPL-003",
    screen: "rpl",
    group: "candidate",
    title: "Declare your prior learning",
    personas: [...CANDIDATE],
    purpose: "Say which units you claim and why, confirm it is true and that it will be checked.",
    fields: [
      F.lines("eligible", "Units you could claim (codes)"),
      F.rows("units", "Your claims", [
        F.text("unitCode", "Unit code"),
        F.text("claim", "Why you claim it"),
        F.num("yearsExperience", "Years of experience", { min: 0, max: 60 }),
      ]),
      F.yes("truthStatement", "I declare this is true"),
      F.yes("understandsVerification", "I understand it will be verified"),
    ],
    build: (v, x) => ({
      declaration: {
        candidateId: x.actorId,
        units: v.units,
        truthStatement: !!v.truthStatement,
        understandsVerification: !!v.understandsVerification,
        declaredOn: x.today,
      },
      eligibleUnitCodes: v.eligible,
    }),
    save: (o, _v, x) => {
      if (o.valid)
        x.putRec("rpl-declaration", x.actorId, {
          claimedUnits: o.claimedUnits,
          declaredOn: x.today,
        });
    },
    sample: () => ({
      eligible: ["U-101"],
      units: [{ unitCode: "U-101", claim: "Eight years as a joiner", yearsExperience: 8 }],
      truthStatement: true,
      understandsVerification: true,
    }),
  },
  {
    code: "POE-RPL-005",
    screen: "rpl",
    group: "candidate",
    title: "Check prior-learning documents",
    personas: [...CANDIDATE],
    purpose:
      "Certificates and records: issuer verified, original sighted, not expired and not too old.",
    fields: [
      F.num("maxAgeYears", "Oldest accepted (years)", {
        required: false,
        min: 1,
        max: 40,
        initial: 10,
      }),
      F.rows("documents", "Documents", [
        F.text("id", "Id"),
        F.pick("kind", "Kind", ["certificate", "transcript", "training_record", "licence"]),
        F.text("issuer", "Issuer"),
        F.date("issuedOn", "Issued"),
        F.date("expiresOn", "Expires", { required: false }),
        F.yes("originalSighted", "Original seen"),
        F.yes("issuerVerified", "Issuer verified"),
        F.lines("relevantUnitCodes", "Units it supports"),
      ]),
    ],
    build: (v, x) => ({
      documents: v.documents.map((d: any) => ({
        ...d,
        originalSighted: !!d.originalSighted,
        issuerVerified: !!d.issuerVerified,
      })),
      asOf: x.today,
      maxAgeYears: v.maxAgeYears,
    }),
    sample: (s) => ({
      documents: [
        {
          id: "D1",
          kind: "certificate",
          issuer: "KNEC",
          issuedOn: s.inDays(-900),
          originalSighted: true,
          issuerVerified: true,
          relevantUnitCodes: ["U-101"],
        },
      ],
    }),
  },
  {
    code: "POE-RPL-006",
    screen: "rpl",
    group: "candidate",
    title: "Screen work samples",
    personas: [...CANDIDATE],
    purpose:
      "Dated, recent, with an authenticity statement and, where made for others, a referee who can confirm it.",
    fields: [
      F.num("maxAgeYears", "Oldest accepted (years)", { min: 1, max: 40, initial: 5 }),
      F.rows("samples", "Work samples", [
        F.text("id", "Id"),
        F.text("title", "Title"),
        F.date("producedOn", "Produced on"),
        F.pick("producedFor", "Made for", ["employer", "client", "self_employed", "volunteer"]),
        F.yes("authenticityStatement", "I confirm it is mine"),
        F.text("refereeName", "Referee", { required: false }),
        F.text("refereeContact", "Referee contact", { required: false }),
        F.criterion({ id: "criterionIds", label: "Criteria", multi: true }),
        F.num("sizeBytes", "Size (bytes)", { min: 1, max: 500_000_000, initial: 500000 }),
      ]),
    ],
    build: (v, x) => ({
      samples: v.samples.map((s: any) => ({
        id: s.id,
        title: s.title,
        producedOn: s.producedOn,
        producedFor: s.producedFor,
        authenticityStatement: !!s.authenticityStatement,
        referee: s.refereeName
          ? { name: s.refereeName, contact: s.refereeContact ?? "" }
          : undefined,
        criterionIds: s.criterionIds,
        sizeBytes: s.sizeBytes,
      })),
      asOf: x.today,
      maxAgeYears: v.maxAgeYears,
    }),
    sample: (s) => ({
      maxAgeYears: 5,
      samples: [
        {
          id: "WS1",
          title: "Kitchen cabinet",
          producedOn: s.inDays(-300),
          producedFor: "client",
          authenticityStatement: true,
          refereeName: "M. Wanjiru",
          refereeContact: "0700 000 000",
          criterionIds: s.criteria.slice(0, 1),
          sizeBytes: 800000,
        },
      ],
    }),
  },
  {
    code: "POE-RPL-007",
    screen: "rpl",
    group: "candidate",
    title: "Map prior evidence to criteria",
    personas: [...CANDIDATE, "coordinator"],
    purpose:
      "Old evidence does not cover a criterion. Certificate-only coverage still needs a challenge test or an interview.",
    fields: [
      F.unit(),
      F.num("maxAgeYears", "Oldest accepted (years)", { min: 1, max: 40, initial: 5 }),
      F.rows("mappings", "Evidence", [
        F.text("evidenceId", "Evidence"),
        F.criterion({ dependsOn: "unitId" }),
        F.date("evidenceDate", "Date"),
        F.pick("kind", "Kind", ["work_sample", "certificate", "reference", "training_record"]),
      ]),
    ],
    build: (v, x) => ({
      criterionIds: x.criteria(v.unitId).map((k) => k.id),
      mappings: v.mappings,
      asOf: x.today,
      maxAgeYears: v.maxAgeYears,
    }),
    sample: (s) => ({
      unitId: s.unit,
      maxAgeYears: 5,
      mappings: [
        {
          evidenceId: "WS1",
          criterionId: s.criteria[0],
          evidenceDate: s.inDays(-100),
          kind: "work_sample",
        },
      ],
    }),
  },
  {
    code: "POE-RPL-009",
    screen: "rpl",
    group: "assess",
    title: "Record an RPL interview",
    personas: ["assessor"],
    purpose:
      "Times, consent to record, an interpreter if needed, and which criteria the learner answered satisfactorily.",
    fields: [
      F.learner(),
      F.when("startedAt", "Started"),
      F.when("endedAt", "Ended"),
      F.yes("recordingConsent", "The learner agreed to a recording"),
      F.yes("interpreterNeeded", "An interpreter was needed"),
      F.text("interpreterId", "Interpreter", { required: false }),
      F.num("minDurationMin", "Shortest acceptable interview (minutes)", {
        min: 5,
        max: 120,
        initial: 20,
      }),
      F.rows("questions", "Criteria discussed", [
        F.criterion(),
        F.yes("asked", "Asked"),
        F.yes("satisfactory", "Satisfactory"),
      ]),
    ],
    build: (v, x) => ({
      interview: {
        learnerId: v.learnerId,
        assessorId: x.actorId,
        startedAt: v.startedAt,
        endedAt: v.endedAt,
        recordingConsent: !!v.recordingConsent,
        interpreterNeeded: !!v.interpreterNeeded,
        interpreterId: v.interpreterId,
        questions: v.questions.map((q: any) => ({
          criterionId: q.criterionId,
          asked: !!q.asked,
          satisfactory: !!q.satisfactory,
        })),
      },
      criterionIds: v.questions.map((q: any) => q.criterionId),
      minDurationMin: v.minDurationMin,
    }),
    sample: (s) => ({
      learnerId: s.learner,
      startedAt: dt(s.inDays(-1)),
      endedAt: dt(s.inDays(-1), "09:45"),
      minDurationMin: 20,
      questions: [{ criterionId: s.criteria[0], asked: true, satisfactory: true }],
    }),
  },
  {
    code: "POE-RPL-010",
    screen: "rpl",
    group: "assess",
    title: "Challenge test",
    personas: ["assessor"],
    purpose:
      "Observed against the criteria, in an approved venue, with identity confirmed. Gaps remain gaps.",
    fields: [
      F.learner(),
      F.text("unitCode", "Unit code"),
      F.area("taskDescription", "Task"),
      F.yes("venueApproved", "Venue is approved"),
      F.yes("identityConfirmed", "Identity confirmed"),
      F.num("durationMin", "Minutes", { min: 5, max: 480, initial: 90 }),
      F.rows("criteria", "Criteria", [
        F.criterion(),
        F.pick("observedOutcome", "Result", ["met", "not_met", "not_observed"]),
      ]),
    ],
    build: (v, x) => ({
      challenge: {
        unitCode: v.unitCode,
        taskDescription: v.taskDescription,
        venueApproved: !!v.venueApproved,
        assessorId: x.actorId,
        learnerId: v.learnerId,
        criteria: v.criteria,
        durationMin: v.durationMin,
        identityConfirmed: !!v.identityConfirmed,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      unitCode: "U-101",
      taskDescription: "Mark out and cut a frame joint",
      venueApproved: true,
      identityConfirmed: true,
      durationMin: 90,
      criteria: [{ criterionId: s.criteria[0], observedOutcome: "met" }],
    }),
  },
  {
    code: "POE-RPL-011",
    screen: "rpl",
    group: "assess",
    title: "Verify prior evidence",
    personas: ["assessor", "verifier"],
    purpose:
      "Each item needs enough independent checks: original seen, referee confirmed, issuer verified, interview or practical.",
    fields: [
      F.num("minIndependentChecks", "Independent checks needed", {
        required: false,
        min: 1,
        max: 5,
        initial: 2,
      }),
      F.rows("items", "Evidence", [
        F.text("evidenceId", "Evidence"),
        F.many(
          "passed",
          "Checks passed",
          [
            "original_sighted",
            "referee_confirmed",
            "issuer_verified",
            "interview_confirmed",
            "practical_demonstrated",
          ],
          { required: false },
        ),
        F.many(
          "failed",
          "Checks failed",
          [
            "original_sighted",
            "referee_confirmed",
            "issuer_verified",
            "interview_confirmed",
            "practical_demonstrated",
          ],
          { required: false },
        ),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any) => ({
        evidenceId: i.evidenceId,
        checks: [
          ...(i.passed ?? []).map((m: string) => ({ method: m, passed: true })),
          ...(i.failed ?? []).map((m: string) => ({ method: m, passed: false })),
        ],
      })),
      minIndependentChecks: v.minIndependentChecks,
    }),
    sample: () => ({
      minIndependentChecks: 2,
      items: [{ evidenceId: "WS1", passed: ["original_sighted", "referee_confirmed"] }],
    }),
  },
  {
    code: "POE-RPL-012",
    screen: "rpl",
    group: "decide",
    title: "Recommend credit",
    personas: ["assessor"],
    purpose:
      "Full credit, partial credit (with named gaps and a training plan) or no support. This is a recommendation, not the decision.",
    fields: [
      F.learner(),
      F.unit({ id: "full", label: "Full credit for", multi: true, required: false }),
      F.unit({ id: "none", label: "Not supported", multi: true, required: false }),
      F.rows(
        "partial",
        "Partial credit",
        [
          F.unit(),
          F.criterion({ id: "gaps", label: "Gap criteria", multi: true, dependsOn: "unitId" }),
        ],
        { required: false },
      ),
      F.area("rationale", "Rationale", { min: 15 }),
      F.area("trainingPlan", "Training plan for the gaps", { required: false }),
    ],
    build: (v, x) => ({
      recommendation: {
        learnerId: v.learnerId,
        unitsRecommendedForCredit: v.full ?? [],
        unitsPartial: (v.partial ?? []).map((p: any) => ({
          unitId: p.unitId,
          gapCriterionIds: p.gaps,
        })),
        unitsNotSupported: v.none ?? [],
        rationale: v.rationale,
        trainingPlan: v.trainingPlan,
      },
      allUnitIds: x.units().map((u) => u.id),
    }),
    sample: (s) => ({
      learnerId: s.learner,
      full: [s.unit],
      rationale: "Documents, work samples and interview all support this unit",
    }),
  },
  {
    code: "POE-RPL-013",
    screen: "rpl",
    group: "decide",
    title: "Record the RPL decision",
    personas: ["coordinator", "verifier", "admin"],
    purpose:
      "Made by an authorised person other than the assessor. Units still waiting on an outside check cannot be granted.",
    fields: [
      F.learner(),
      F.assessor(),
      F.lines("recommended", "Units the assessor recommended"),
      F.lines("externalPending", "Units waiting for an outside check", { required: false }),
      F.lines("granted", "Units granted", { required: false }),
      F.lines("refused", "Units refused", { required: false }),
      F.area("rationale", "Rationale", { min: 10 }),
    ],
    build: (v) => ({
      rpl: {
        learnerId: v.learnerId,
        assessorId: v.assessorId,
        recommendedUnits: v.recommended,
        externalPendingUnits: v.externalPending ?? [],
      },
      decision: {
        grantedUnits: v.granted ?? [],
        refusedUnits: v.refused ?? [],
        rationale: v.rationale,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      assessorId: s.assessor,
      recommended: ["U-101"],
      granted: ["U-101"],
      rationale: "The assessor’s recommendation is supported by the evidence",
    }),
  },
  {
    code: "POE-RPL-014",
    screen: "rpl",
    group: "decide",
    title: "Plan supplementary assessment for the gaps",
    personas: ["assessor", "coordinator"],
    purpose:
      "Only for the gap criteria, one method each, dated after the decision and within the attempt limit.",
    fields: [
      F.date("decisionDate", "Decision date"),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 5, initial: 2 }),
      F.num("maxDaysFromDecision", "Within (days of the decision)", {
        min: 7,
        max: 365,
        initial: 90,
      }),
      F.criterion({ id: "gapCriterionIds", label: "Gap criteria", multi: true }),
      F.rows("plan", "Plan", [
        F.criterion(),
        F.pick("method", "Method", [
          "practical_task",
          "oral_questions",
          "written_task",
          "workplace_observation",
        ]),
        F.date("dueOn", "Due"),
        F.num("attemptNo", "Attempt", { min: 1, max: 5, initial: 1 }),
      ]),
    ],
    build: (v) => ({
      gapCriterionIds: v.gapCriterionIds,
      plan: v.plan,
      decisionDate: v.decisionDate,
      maxAttempts: v.maxAttempts,
      maxDaysFromDecision: v.maxDaysFromDecision,
    }),
    sample: (s) => ({
      decisionDate: s.today,
      maxAttempts: 2,
      maxDaysFromDecision: 90,
      gapCriterionIds: s.criteria.slice(0, 1),
      plan: [
        { criterionId: s.criteria[0], method: "practical_task", dueOn: s.inDays(30), attemptNo: 1 },
      ],
    }),
  },

  /* ---------------------------------------------------------------- Virtual Business Lab */
  {
    code: "POE-VBL-001",
    screen: "vbl",
    group: "connect",
    title: "Document the lab interface",
    personas: ["coordinator", "admin"],
    purpose:
      "Record what the subsystem reads from each lab activity, check a sample, or see the current status of the link.",
    fields: [
      F.pick("op", "What to do", [
        ["status", "Show status"],
        ["document", "Document the interface"],
        ["verify", "Verify with a registration number"],
        ["sync", "Synchronise now"],
      ]),
      F.text("documentedBy", "Documented by", { required: false }),
      F.text("documentVersion", "Document version", { required: false }),
      F.text("registrationNo", "Registration number", { required: false }),
      F.portfolio({ required: false }),
    ],
    build: (v) => {
      if (v.op === "document")
        return { op: "document", documentedBy: v.documentedBy, documentVersion: v.documentVersion };
      if (v.op === "verify") return { op: "verify", registrationNo: v.registrationNo };
      if (v.op === "sync") return { op: "sync", portfolioId: v.portfolioId };
      return { op: "status" };
    },
    sample: () => ({ op: "status" }),
  },
  {
    code: "POE-VBL-002",
    screen: "vbl",
    group: "link",
    title: "Link lab activities to criteria",
    personas: ["coordinator", "admin", "assessor"],
    purpose:
      "Which activity kinds count for which criteria, and which required criteria have no link or rest only on simulation.",
    fields: [
      F.unit(),
      F.rows("links", "Links", [
        F.text("activityKind", "Activity kind"),
        F.criterion({ id: "criterionIds", label: "Criteria", multi: true, dependsOn: "unitId" }),
        F.text("approvedBy", "Approved by", { required: false }),
        F.yes("requiresAssessorReview", "Needs assessor review"),
      ]),
    ],
    build: (v, x) => ({
      links: v.links.map((l: any) => ({
        ...l,
        requiresAssessorReview: !!l.requiresAssessorReview,
      })),
      criteria: x
        .criteria(v.unitId)
        .map((k) => ({ id: k.id, code: k.code ?? k.id, required: k.mandatory !== false })),
    }),
    save: (o, v, x) => {
      if (o.valid)
        for (const l of v.links)
          x.putRec("vbl-kind", l.activityKind, {
            kind: l.activityKind,
            minDurationMin: 10,
            requiresAssessorReview: !!l.requiresAssessorReview,
          });
    },
    sample: (s) => ({
      unitId: s.unit,
      links: [
        {
          activityKind: "bookkeeping",
          criterionIds: s.criteria.slice(0, 1),
          approvedBy: "C1",
          requiresAssessorReview: true,
        },
      ],
    }),
  },
  {
    code: "POE-VBL-003",
    screen: "vbl",
    group: "connect",
    title: "Import completed activities",
    personas: ["coordinator", "admin", "trainer"],
    purpose: "Only approved kinds, and no activity brought in twice.",
    fields: [
      F.lines("approvedKinds", "Approved kinds"),
      F.lines("alreadyIngested", "Already imported (ids)", { required: false }),
      F.rows("incoming", "Incoming", [
        F.text("activityId", "Activity"),
        F.learner(),
        F.date("completedAt", "Completed"),
        F.text("kind", "Kind"),
      ]),
    ],
    build: (v) => ({
      incoming: v.incoming,
      alreadyIngested: v.alreadyIngested ?? [],
      approvedKinds: v.approvedKinds,
    }),
    sample: (s) => ({
      approvedKinds: ["bookkeeping"],
      incoming: [
        { activityId: "A1", learnerId: s.learner, completedAt: s.inDays(-1), kind: "bookkeeping" },
      ],
    }),
  },
  {
    code: "POE-VBL-004",
    screen: "vbl",
    group: "link",
    title: "Link a business document",
    personas: ["learner", "trainer", "assessor", "admin"],
    purpose:
      "A document made in the lab becomes evidence only if it is yours, of an approved type, correctly numbered and unchanged.",
    fields: [
      F.learner(),
      F.text("docId", "Document"),
      F.text("docType", "Type", { initial: "invoice" }),
      F.text("docNumber", "Number", { initial: "INV-001" }),
      F.date("createdAt", "Created"),
      F.text("contentSha256", "Fingerprint (SHA-256)"),
      F.text("numberPattern", "Number pattern", { initial: "^INV-\\d+$" }),
      F.lines("requiredFields", "Fields it must have", { required: false }),
      F.criterion({ id: "criterionIds", label: "Criteria it can support", multi: true }),
    ],
    build: (v) => ({
      doc: {
        id: v.docId,
        docType: v.docType,
        docNumber: v.docNumber,
        learnerId: v.learnerId,
        createdAt: v.createdAt,
        contentSha256: v.contentSha256,
        simulated: true,
        fields: {},
      },
      expectedLearnerId: v.learnerId,
      approvedTypes: [
        {
          docType: v.docType,
          numberPattern: v.numberPattern,
          requiredFields: v.requiredFields ?? [],
          criterionIds: v.criterionIds,
        },
      ],
      recomputedSha256: v.contentSha256,
    }),
    sample: (s) => ({
      learnerId: s.learner,
      docId: "D1",
      docType: "invoice",
      docNumber: "INV-001",
      createdAt: s.inDays(-1),
      contentSha256: "c".repeat(64),
      numberPattern: "^INV-\\d+$",
      criterionIds: s.criteria.slice(0, 1),
    }),
  },
  {
    code: "POE-VBL-005",
    screen: "vbl",
    group: "link",
    title: "Check a trial balance",
    personas: [...CANDIDATE, "trainer"],
    purpose: "Debits must equal credits and every posting must use a known account.",
    fields: [
      F.rows("accounts", "Accounts", [
        F.text("code", "Code"),
        F.pick("type", "Type", ["asset", "liability", "equity", "income", "expense"]),
      ]),
      F.rows("postings", "Postings", [
        F.text("id", "Id"),
        F.text("account", "Account"),
        F.num("debit", "Debit", { min: 0, max: 1e9, initial: 0 }),
        F.num("credit", "Credit", { min: 0, max: 1e9, initial: 0 }),
      ]),
    ],
    build: (v) => ({ accounts: v.accounts, postings: v.postings }),
    sample: () => ({
      accounts: [
        { code: "1000", type: "asset" },
        { code: "3000", type: "equity" },
      ],
      postings: [
        { id: "P1", account: "1000", debit: 500, credit: 0 },
        { id: "P2", account: "3000", debit: 0, credit: 500 },
      ],
    }),
  },
  {
    code: "POE-VBL-006",
    screen: "vbl",
    group: "link",
    title: "Evidence from a simulated meeting",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Suggests communication and teamwork evidence from what each learner actually did. Chairs and secretaries are held to their duties.",
    fields: [
      F.num("durationMin", "Meeting length (minutes)", { min: 5, max: 240, initial: 30 }),
      F.num("agendaItems", "Agenda items", { min: 0, max: 30, initial: 3 }),
      F.yes("minutesRecorded", "Minutes were recorded"),
      F.num("minContributions", "Contributions expected of each person", {
        min: 0,
        max: 20,
        initial: 2,
      }),
      F.num("minActions", "Actions expected of the secretary and chair", {
        min: 0,
        max: 20,
        initial: 1,
      }),
      F.num("minDurationMin", "Shortest valid meeting (minutes)", {
        min: 5,
        max: 120,
        initial: 15,
      }),
      F.rows("participants", "Participants", [
        F.learner(),
        F.pick("role", "Role", ["chair", "secretary", "member"]),
        F.num("contributions", "Contributions", { min: 0, max: 100 }),
        F.num("actionsTaken", "Actions taken", { min: 0, max: 50 }),
        F.yes("minutesWritten", "Wrote the minutes"),
      ]),
    ],
    build: (v, x) => ({
      meeting: {
        id: `MTG-${x.now.getTime()}`,
        durationMin: v.durationMin,
        agendaItems: v.agendaItems,
        minutesRecorded: !!v.minutesRecorded,
        participants: v.participants.map((p: any) => ({
          ...p,
          minutesWritten: !!p.minutesWritten,
        })),
      },
      minContributions: v.minContributions,
      minActions: v.minActions,
      minDurationMin: v.minDurationMin,
    }),
    sample: (s) => ({
      durationMin: 30,
      agendaItems: 3,
      minutesRecorded: true,
      minContributions: 2,
      minActions: 1,
      minDurationMin: 15,
      participants: [
        { learnerId: s.learner, role: "chair", contributions: 6, actionsTaken: 2 },
        {
          learnerId: s.learner2,
          role: "secretary",
          contributions: 3,
          actionsTaken: 1,
          minutesWritten: true,
        },
      ],
    }),
  },
  {
    code: "POE-VBL-007",
    screen: "vbl",
    group: "link",
    title: "Evidence from a presentation or report",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Length limits, rubric scores and which criteria the work suggests it meets. An assessor still reviews it.",
    fields: [
      F.pick("kind", "Kind", ["presentation", "report"]),
      F.num("durationMin", "Minutes", { required: false, min: 1, max: 240 }),
      F.num("wordCount", "Words", { required: false, min: 1, max: 100000 }),
      F.num("passFraction", "Pass fraction (0–1)", { min: 0.1, max: 1, initial: 0.6 }),
      F.num("minDurationMin", "Shortest allowed (min)", { required: false, min: 1, max: 240 }),
      F.num("maxDurationMin", "Longest allowed (min)", { required: false, min: 1, max: 240 }),
      F.num("minWords", "Fewest words", { required: false, min: 1, max: 100000 }),
      F.num("maxWords", "Most words", { required: false, min: 1, max: 100000 }),
      F.yes("assessorReviewed", "An assessor has reviewed it"),
      F.rows("rubric", "Rubric", [
        F.criterion(),
        F.num("score", "Score", { min: 0, max: 100 }),
        F.num("max", "Out of", { min: 1, max: 100 }),
      ]),
    ],
    build: (v) => ({
      kind: v.kind,
      durationMin: v.durationMin,
      wordCount: v.wordCount,
      rubric: v.rubric,
      passFraction: v.passFraction,
      limits: {
        minDurationMin: v.minDurationMin,
        maxDurationMin: v.maxDurationMin,
        minWords: v.minWords,
        maxWords: v.maxWords,
      },
      assessorReviewed: !!v.assessorReviewed,
    }),
    sample: (s) => ({
      kind: "presentation",
      durationMin: 8,
      passFraction: 0.6,
      minDurationMin: 5,
      maxDurationMin: 10,
      rubric: [{ criterionId: s.criteria[0], score: 8, max: 10 }],
    }),
  },
  {
    code: "POE-VBL-008",
    screen: "vbl",
    group: "competence",
    title: "Link a role-play to a task",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "The scenario must be the approved one and an assessor must have observed it. A role-play alone never proves competence.",
    fields: [
      F.learner(),
      F.text("taskId", "Task"),
      F.text("scenarioHash", "Scenario fingerprint"),
      F.text("role", "Learner’s role"),
      F.text("counterpartRole", "Other role"),
      F.yes("observerIsAssessor", "The observer was an assessor"),
      F.yes("recorded", "It was recorded"),
      F.lines("approvedRoles", "Roles in the approved scenario"),
      F.rows("scores", "Criteria", [F.criterion(), F.yes("met", "Met")]),
    ],
    build: (v, x) => ({
      record: {
        id: `RP-${x.now.getTime()}`,
        taskId: v.taskId,
        learnerId: v.learnerId,
        role: v.role,
        counterpartRole: v.counterpartRole,
        observerId: x.actorId,
        observerIsAssessor: !!v.observerIsAssessor,
        recorded: !!v.recorded,
        scenarioHash: v.scenarioHash,
        scores: v.scores.map((s: any) => ({ criterionId: s.criterionId, met: !!s.met })),
      },
      approvedTasks: [
        {
          taskId: v.taskId,
          scenarioHash: v.scenarioHash,
          roles: v.approvedRoles,
          criterionIds: v.scores.map((s: any) => s.criterionId),
        },
      ],
    }),
    sample: (s) => ({
      learnerId: s.learner,
      taskId: "T-RP1",
      scenarioHash: "d".repeat(16),
      role: "sales",
      counterpartRole: "customer",
      observerIsAssessor: true,
      approvedRoles: ["sales", "customer"],
      scores: [{ criterionId: s.criteria[0], met: true }],
    }),
  },
  {
    code: "POE-VBL-009",
    screen: "vbl",
    group: "link",
    title: "Customer-service simulation",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Response time, resolution, satisfaction and script deviations against thresholds, as indicators for the criteria.",
    fields: [
      F.criterion({ id: "criterionIds", label: "Criteria it supports", multi: true }),
      F.num("maxFirstResponseSec", "Slowest first reply (s)", { min: 1, max: 600, initial: 60 }),
      F.num("minResolvedPct", "Fewest resolved (%)", { min: 0, max: 100, initial: 70 }),
      F.num("minAvgSatisfaction", "Lowest satisfaction (1–5)", { min: 1, max: 5, initial: 3.5 }),
      F.num("maxDeviationsPerInteraction", "Most script deviations each", {
        min: 0,
        max: 10,
        initial: 1,
      }),
      F.num("minInteractions", "Fewest interactions", { min: 1, max: 100, initial: 2 }),
      F.rows("interactions", "Interactions", [
        F.text("id", "Id"),
        F.num("firstResponseSec", "First reply (s)", { min: 0, max: 3600 }),
        F.yes("resolved", "Resolved"),
        F.num("satisfaction", "Satisfaction", { required: false, min: 1, max: 5 }),
        F.yes("escalatedCorrectly", "Escalated correctly"),
        F.num("scriptDeviations", "Deviations", { min: 0, max: 20, initial: 0 }),
      ]),
    ],
    build: (v) => ({
      interactions: v.interactions.map((i: any) => ({
        ...i,
        resolved: !!i.resolved,
        escalatedCorrectly: !!i.escalatedCorrectly,
      })),
      thresholds: {
        maxFirstResponseSec: v.maxFirstResponseSec,
        minResolvedPct: v.minResolvedPct,
        minAvgSatisfaction: v.minAvgSatisfaction,
        maxDeviationsPerInteraction: v.maxDeviationsPerInteraction,
        minInteractions: v.minInteractions,
      },
      criterionIds: v.criterionIds,
    }),
    sample: (s) => ({
      criterionIds: s.criteria.slice(0, 1),
      maxFirstResponseSec: 60,
      minResolvedPct: 70,
      minAvgSatisfaction: 3.5,
      maxDeviationsPerInteraction: 1,
      minInteractions: 2,
      interactions: [
        { id: "I1", firstResponseSec: 30, resolved: true, satisfaction: 5, scriptDeviations: 0 },
        { id: "I2", firstResponseSec: 45, resolved: true, satisfaction: 4, scriptDeviations: 1 },
      ],
    }),
  },
  {
    code: "POE-VBL-010",
    screen: "vbl",
    group: "link",
    title: "Check a stock exercise",
    personas: [...CANDIDATE, "trainer"],
    purpose:
      "Closing stock must equal opening plus purchases minus issues, and purchases need a matching order.",
    fields: [
      F.rows("items", "Stock", [
        F.text("sku", "Item"),
        F.num("opening", "Opening", { min: 0, max: 1e6 }),
        F.num("purchases", "Bought", { min: 0, max: 1e6 }),
        F.num("issues", "Issued", { min: 0, max: 1e6 }),
        F.num("closing", "Closing", { min: 0, max: 1e6 }),
        F.num("unitCost", "Unit cost", { required: false, min: 0, max: 1e6 }),
      ]),
      F.rows(
        "orders",
        "Orders",
        [
          F.text("id", "Order"),
          F.text("sku", "Item"),
          F.num("qtyOrdered", "Ordered", { min: 0, max: 1e6 }),
          F.num("qtyReceived", "Received", { min: 0, max: 1e6 }),
        ],
        { required: false },
      ),
    ],
    build: (v) => ({ items: v.items, orders: v.orders ?? [] }),
    sample: () => ({
      items: [{ sku: "SCREW", opening: 100, purchases: 50, issues: 30, closing: 120, unitCost: 2 }],
      orders: [{ id: "O1", sku: "SCREW", qtyOrdered: 50, qtyReceived: 50 }],
    }),
  },
  {
    code: "POE-VBL-011",
    screen: "vbl",
    group: "link",
    title: "Check a bank reconciliation",
    personas: [...CANDIDATE, "trainer"],
    purpose:
      "Matches bank lines to book lines within a few days and shows what is unmatched and whether the balances reconcile.",
    fields: [
      F.num("openingBank", "Opening bank balance", { min: -1e9, max: 1e9 }),
      F.num("openingBook", "Opening book balance", { min: -1e9, max: 1e9 }),
      F.num("toleranceDays", "Days apart allowed", {
        required: false,
        min: 0,
        max: 10,
        initial: 3,
      }),
      F.rows("bank", "Bank lines", [
        F.text("id", "Id"),
        F.date("date", "Date"),
        F.num("amount", "Amount", { min: -1e9, max: 1e9 }),
      ]),
      F.rows("book", "Book lines", [
        F.text("id", "Id"),
        F.date("date", "Date"),
        F.num("amount", "Amount", { min: -1e9, max: 1e9 }),
      ]),
    ],
    build: (v) => ({
      bank: v.bank,
      book: v.book,
      openingBank: v.openingBank,
      openingBook: v.openingBook,
      toleranceDays: v.toleranceDays,
    }),
    sample: (s) => ({
      openingBank: 1000,
      openingBook: 1000,
      toleranceDays: 3,
      bank: [{ id: "B1", date: s.today, amount: 200 }],
      book: [{ id: "K1", date: s.today, amount: 200 }],
    }),
  },
  {
    code: "POE-VBL-012",
    screen: "vbl",
    group: "competence",
    title: "Link a lab practical demonstration",
    personas: ["trainer", "assessor", "admin"],
    purpose:
      "Counts as a demonstration only if an assessor watched it live and every critical step was correct.",
    fields: [
      F.learner(),
      F.text("taskId", "Task"),
      F.when("performedAt", "Performed at"),
      F.assessor(),
      F.yes("assessorObservedLive", "The assessor watched it live"),
      F.yes("checklistComplete", "The checklist is complete"),
      F.text("recordingSha256", "Recording fingerprint", { required: false }),
      F.rows("steps", "Steps", [
        F.text("id", "Step"),
        F.yes("correct", "Correct"),
        F.yes("critical", "Critical"),
      ]),
    ],
    build: (v) => ({
      approvedTaskIds: [v.taskId],
      expectedLearnerId: v.learnerId,
      demo: {
        id: `DEMO-${v.taskId}`,
        learnerId: v.learnerId,
        taskId: v.taskId,
        performedAt: v.performedAt,
        assessorId: v.assessorId,
        assessorObservedLive: !!v.assessorObservedLive,
        recordingSha256: v.recordingSha256,
        checklistComplete: !!v.checklistComplete,
        steps: v.steps.map((s: any) => ({
          id: s.id,
          correct: !!s.correct,
          critical: !!s.critical,
        })),
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      taskId: "T1",
      performedAt: dt(s.inDays(-1)),
      assessorId: s.assessor,
      assessorObservedLive: true,
      checklistComplete: true,
      steps: [{ id: "S1", correct: true, critical: true }],
    }),
  },
  {
    code: "POE-VBL-013",
    screen: "vbl",
    group: "connect",
    title: "Check a lab source identifier",
    personas: ["coordinator", "admin", "trainer", "assessor"],
    purpose:
      "A source id must match the agreed pattern and come from a known system; the canonical form is what is stored.",
    fields: [
      F.text("system", "System", { initial: "vbl" }),
      F.text("activityId", "Activity id"),
      F.learner(),
      F.date("completedAt", "Completed"),
      F.text("version", "Version", { required: false }),
      F.text("idPattern", "Id pattern", { initial: "^[A-Z0-9-]+$" }),
      F.lines("knownSystems", "Known systems"),
    ],
    build: (v) => ({
      source: {
        system: v.system,
        activityId: v.activityId,
        learnerId: v.learnerId,
        completedAt: v.completedAt,
        version: v.version,
      },
      idPattern: v.idPattern,
      knownSystems: v.knownSystems,
    }),
    sample: (s) => ({
      system: "vbl",
      activityId: "ACT-1",
      learnerId: s.learner,
      completedAt: s.inDays(-1),
      idPattern: "^[A-Z0-9-]+$",
      knownSystems: ["vbl"],
    }),
  },
  {
    code: "POE-VBL-016",
    screen: "vbl",
    group: "competence",
    title: "Does a lab result count as competence?",
    personas: ["assessor", "trainer", "coordinator", "admin"],
    purpose:
      "Where a task needs demonstrated competence, an automatic pass counts only as supporting until an assessor has reviewed it.",
    fields: [
      F.learner(),
      F.rows("results", "Lab results", [
        F.text("activityId", "Activity"),
        F.text("taskId", "Task"),
        F.num("autoScore", "Automatic score", { min: 0, max: 100 }),
        F.yes("autoPass", "Automatic pass"),
      ]),
      F.rows("policies", "Task policies", [
        F.text("taskId", "Task"),
        F.yes("requiresDemonstratedCompetence", "Needs demonstrated competence"),
        F.yes("assessorReviewed", "Assessor reviewed"),
        F.text("reviewedBy", "Reviewed by", { required: false }),
      ]),
    ],
    build: (v) => ({
      learnerId: v.learnerId,
      results: v.results.map((r: any) => ({ ...r, autoPass: !!r.autoPass })),
      policies: v.policies.map((p: any) => ({
        ...p,
        requiresDemonstratedCompetence: !!p.requiresDemonstratedCompetence,
        assessorReviewed: !!p.assessorReviewed,
      })),
    }),
    summarise: (o) =>
      sum(`${o.decisions.length} result(s) classified.`, "neutral", undefined, [
        {
          title: "Outcome",
          items: o.decisions.map(
            (d: any) =>
              `${d.activityId}: ${String(d.status).replace(/_/g, " ")}${d.mayCountAsCompetence ? " (counts)" : ""}`,
          ),
        },
      ]),
    sample: (s) => ({
      learnerId: s.learner,
      results: [{ activityId: "A1", taskId: "T1", autoScore: 90, autoPass: true }],
      policies: [{ taskId: "T1", requiresDemonstratedCompetence: true }],
    }),
  },
  {
    code: "POE-VBL-018",
    screen: "vbl",
    group: "connect",
    title: "Accept an exported lab bundle",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks the bundle’s fingerprint, rejects unapproved kinds and skips anything already imported.",
    fields: [
      F.learner(),
      F.lines("approvedKinds", "Approved kinds"),
      F.lines("alreadyIngested", "Already imported", { required: false }),
      F.text("exportedBy", "Exported by"),
      F.when("exportedAt", "Exported at"),
      F.rows("items", "Items", [
        F.text("activityId", "Activity"),
        F.text("payloadSha256", "Fingerprint"),
        F.date("completedAt", "Completed"),
        F.text("kind", "Kind"),
      ]),
    ],
    build: (v) => ({
      bundle: {
        learnerId: v.learnerId,
        items: v.items,
        exportedAt: v.exportedAt,
        exportedBy: v.exportedBy,
      },
      approvedKinds: v.approvedKinds,
      alreadyIngested: v.alreadyIngested ?? [],
    }),
    sample: (s) => ({
      learnerId: s.learner,
      approvedKinds: ["bookkeeping"],
      exportedBy: "lab",
      exportedAt: dt(s.today),
      items: [
        {
          activityId: "A1",
          payloadSha256: "e".repeat(64),
          completedAt: s.inDays(-1),
          kind: "bookkeeping",
        },
      ],
    }),
  },
];
