import * as F from "./fields";
import { sum, yesNo, type Feature } from "./kit";

/* Batch F11 (fourth part): NITA trade testing and assessment support. One screen, five groups. Every list the person
 * would once have typed as JSON is now a table with labelled columns; every value the service can compute from the
 * table (numbers for steps, ids for rows) is computed here, not asked for. */

const STAFF = ["coordinator", "admin", "assessor", "trainer", "verifier"] as const;
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const slug = (t: string) =>
  t
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const csv = (t: unknown): string[] =>
  String(t ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const PASS = [
  ["ok", "Yes"],
  ["not_ok", "No"],
  ["na", "Not applicable"],
  ["unchecked", "Not checked"],
] as Array<[string, string]>;

export const SPECS_E4: Feature[] = [
  /* ------------------------------------------------------------ set up */
  {
    code: "POE-NITA-001",
    screen: "nita",
    group: "setup",
    title: "NITA assessment-body profile",
    personas: ["admin", "coordinator"],
    purpose:
      "Sets out the NITA standards, editions and outcome words this college uses, keeps them apart from other bodies, and decides whether an approval claim may be shown.",
    fields: [
      F.text("bodyId", "Awarding body code", { initial: "NITA" }),
      F.text("displayName", "Name shown to users", { initial: "NITA" }),
      F.text("outcomeVocabularyId", "Outcome words in use", {
        help: "Must differ from other bodies’ outcome words.",
      }),
      F.rows("sources", "Standards this profile follows", [
        F.text("ref", "Standard reference"),
        F.text("edition", "Edition"),
      ]),
      F.yes("verified", "This profile has been checked against NITA’s own documents"),
      F.text("testingCentreApprovalRef", "NITA testing-centre approval reference", {
        required: false,
        help: "Leave empty if the college has none. No approval may then be claimed.",
      }),
      F.lines("publicClaims", "Claims you make in public", { required: false }),
      F.rows(
        "otherBodies",
        "Other bodies in this system",
        [F.text("bodyId", "Body code"), F.text("outcomeVocabularyId", "Their outcome words")],
        { required: false },
      ),
    ],
    build: (v) => ({
      profile: {
        bodyId: v.bodyId,
        displayName: v.displayName,
        sources: v.sources.map((s: any) => ({ ref: s.ref, edition: s.edition })),
        outcomeVocabularyId: v.outcomeVocabularyId,
        verified: !!v.verified,
        approvals: { testingCentreApprovalRef: v.testingCentreApprovalRef || undefined },
        publicClaims: v.publicClaims ?? [],
      },
      otherBodies: (v.otherBodies ?? []).map((b: any) => ({
        bodyId: b.bodyId,
        outcomeVocabularyId: b.outcomeVocabularyId,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        o.mayDisplayApprovalClaim
          ? "Valid. An approval claim may be shown."
          : "Valid. No approval claim may be shown.",
        "The profile needs changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      bodyId: "NITA",
      displayName: "NITA",
      outcomeVocabularyId: "nita-grades",
      sources: [{ ref: "NITA Carpentry Grade III", edition: "2023" }],
      verified: true,
    }),
  },
  {
    code: "POE-NITA-004",
    screen: "nita",
    group: "setup",
    title: "Which version of a standard applies",
    personas: ["coordinator", "admin"],
    purpose:
      "For a candidate registered on a given date, finds the version of an occupational standard that applies and whether a newer one has a transition period.",
    fields: [
      F.text("standardCode", "Standard code"),
      F.date("registeredOn", "Candidate registered on"),
      F.rows("versions", "Versions of this standard", [
        F.text("version", "Version"),
        F.date("effectiveFrom", "In force from"),
        F.date("effectiveTo", "In force until", { required: false }),
        F.text("supersedes", "Replaces version", { required: false }),
        F.date("transitionUntil", "Old version allowed until", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      standardCode: v.standardCode,
      registeredOn: v.registeredOn,
      asOf: x.today,
      versions: v.versions.map((r: any) => ({
        standardCode: v.standardCode,
        version: r.version,
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        supersedes: r.supersedes,
        transitionUntil: r.transitionUntil,
      })),
    }),
    summarise: (o: any) =>
      sum(
        o.applicable
          ? `Version ${o.applicable.version} applies.`
          : "No version applies on that date.",
        o.applicable ? "success" : "warning",
        [
          ["Current version", o.currentVersion?.version ?? "none"],
          ["Superseded", o.onSuperseded ? "Yes" : "No"],
          ...(o.transition
            ? [
                [
                  "Transition ends",
                  `${o.transition.allowedUntil} (${o.transition.daysLeft} days left)`,
                ] as [string, string],
              ]
            : []),
        ],
        list("History problems", o.historyProblems),
      ),
    sample: (s) => ({
      standardCode: "CARP-G3",
      registeredOn: s.inDays(-200),
      versions: [{ version: "1.0", effectiveFrom: s.inDays(-900) }],
    }),
  },
  {
    code: "POE-NITA-005",
    screen: "nita",
    group: "setup",
    title: "Curriculum covers the standard",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks that a curriculum’s modules cover every element of the standard and meet the minimum hours and the share of practical work.",
    fields: [
      F.lines("standardElementIds", "Elements of the standard"),
      F.num("minTotalHours", "Fewest total hours", { min: 0 }),
      F.num("minPracticalPct", "Smallest share of practical work (%)", { min: 0, max: 100 }),
      F.rows("modules", "Modules", [
        F.text("title", "Module"),
        F.num("hours", "Hours", { min: 0 }),
        F.text("elements", "Elements covered", { help: "Separate with commas." }),
        F.yes("practical", "Practical module"),
      ]),
    ],
    build: (v) => ({
      standardElementIds: v.standardElementIds,
      minTotalHours: v.minTotalHours,
      minPracticalPct: v.minPracticalPct,
      modules: v.modules.map((m: any, i: number) => ({
        id: `M${i + 1}`,
        title: m.title,
        hours: m.hours,
        elementIds: csv(m.elements),
        practical: !!m.practical,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        "The curriculum covers the standard.",
        "The curriculum has gaps.",
        [
          ["Total hours", String(o.totalHours)],
          ["Practical share", `${o.practicalPct}%`],
        ],
        [
          ...(list("Elements not covered", o.uncoveredElements) ?? []),
          ...(list("Modules with no elements", o.emptyModules) ?? []),
          ...(list("Problems", o.problems) ?? []),
        ],
      ),
    sample: () => ({
      standardElementIds: ["E1", "E2"],
      minTotalHours: 100,
      minPracticalPct: 50,
      modules: [{ title: "Joinery basics", hours: 120, elements: "E1, E2", practical: true }],
    }),
  },
  {
    code: "POE-NITA-006",
    screen: "nita",
    group: "setup",
    title: "May this candidate sit the test?",
    personas: ["coordinator", "admin"],
    purpose:
      "Applies the assessment guidelines (pass mark, attempts, waiting time between attempts) to a candidate’s earlier attempts and says whether they may sit on a chosen date.",
    fields: [
      F.text("source", "Where the guidelines are written"),
      F.num("passMarkPct", "Pass mark (%)", { min: 0, max: 100 }),
      F.num("maxAttempts", "Attempts allowed", { min: 1, max: 20 }),
      F.num("retakeWaitDays", "Days to wait before a retake", { min: 0, max: 365 }),
      F.num("practicalPassMarkPct", "Practical pass mark (%)", {
        required: false,
        min: 0,
        max: 100,
      }),
      F.num("minPracticalHours", "Fewest practical hours", { required: false, min: 0 }),
      F.yes("requiresBothParts", "Both theory and practical must be passed"),
      F.date("wantsToSitOn", "Wants to sit on"),
      F.rows(
        "attempts",
        "Earlier attempts",
        [
          F.date("on", "Date"),
          F.num("theoryPct", "Theory (%)", { required: false, min: 0, max: 100 }),
          F.num("practicalPct", "Practical (%)", { required: false, min: 0, max: 100 }),
          F.num("practicalHours", "Practical hours", { required: false, min: 0 }),
        ],
        { required: false },
      ),
    ],
    build: (v) => ({
      guidelines: {
        source: v.source,
        passMarkPct: v.passMarkPct,
        maxAttempts: v.maxAttempts,
        retakeWaitDays: v.retakeWaitDays,
        minPracticalHours: v.minPracticalHours,
        practicalPassMarkPct: v.practicalPassMarkPct,
        requiresBothParts: !!v.requiresBothParts,
      },
      attempts: (v.attempts ?? []).map((a: any) => ({
        on: a.on,
        theoryPct: a.theoryPct,
        practicalPct: a.practicalPct,
        practicalHours: a.practicalHours,
      })),
      wantsToSitOn: v.wantsToSitOn,
    }),
    summarise: (o: any) =>
      yesNo(
        o.mayAttempt,
        `May sit. This would be attempt ${o.attemptNo}.`,
        "May not sit on that date.",
        [
          ["Already passed", o.passed ? "Yes" : "No"],
          ["Next eligible", o.nextEligibleOn ?? "not applicable"],
        ],
        list("Reasons", o.reasons),
      ),
    sample: (s) => ({
      source: "NITA guidelines 2023",
      passMarkPct: 50,
      maxAttempts: 3,
      retakeWaitDays: 30,
      requiresBothParts: true,
      wantsToSitOn: s.inDays(40),
    }),
  },
  {
    code: "POE-NITA-038",
    screen: "nita",
    group: "setup",
    title: "Evidence export template",
    personas: ["admin"],
    purpose:
      "Checks an export template: every column must come from a field that exists, and sensitive fields are listed so nobody includes them by accident.",
    fields: [
      F.text("id", "Template name"),
      F.text("redactionProfile", "Redaction profile", { required: false }),
      F.lines("availableFields", "Fields the system can export"),
      F.lines("sensitiveFields", "Fields that are sensitive", { required: false }),
      F.rows("columns", "Columns", [
        F.text("header", "Column heading"),
        F.text("source", "Field it comes from"),
      ]),
    ],
    build: (v) => ({
      template: {
        id: v.id,
        redactionProfile: v.redactionProfile,
        columns: v.columns.map((c: any) => ({ header: c.header, source: c.source })),
      },
      availableFields: v.availableFields,
      sensitiveFields: v.sensitiveFields ?? [],
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid && !o.sensitiveIncluded.length,
        "The template is sound.",
        "The template needs attention.",
        undefined,
        [
          ...(list("Problems", o.problems) ?? []),
          ...(list("Sensitive fields included", o.sensitiveIncluded) ?? []),
        ],
      ),
    sample: () => ({
      id: "nita-pack",
      availableFields: ["candidateRef", "trade", "outcome"],
      sensitiveFields: ["nationalId"],
      columns: [
        { header: "Candidate", source: "candidateRef" },
        { header: "Trade", source: "trade" },
      ],
    }),
  },
  {
    code: "POE-NITA-040",
    screen: "nita",
    group: "setup",
    title: "Check a statement about NITA",
    personas: [...STAFF],
    purpose:
      "Checks wording before you publish it: MAU Business College may not be called a NITA-approved testing centre, or imply official NITA certification, without a reference number.",
    fields: [
      F.area("text", "Wording to check"),
      F.text("testingCentreApprovalRef", "Testing-centre approval reference", { required: false }),
      F.text("certificationAuthorisationRef", "Certification authorisation reference", {
        required: false,
      }),
    ],
    build: (v) => ({
      text: v.text,
      approvals: {
        testingCentreApprovalRef: v.testingCentreApprovalRef || undefined,
        certificationAuthorisationRef: v.certificationAuthorisationRef || undefined,
      },
    }),
    summarise: () => sum("This wording is allowed.", "success"),
    sample: () => ({
      text: "Candidates prepare for NITA trade tests using this portfolio system.",
    }),
  },

  /* ------------------------------------------------------------ the testing centre */
  {
    code: "POE-NITA-011",
    screen: "nita",
    group: "centre",
    title: "Check a trade-test booking",
    personas: ["admin", "coordinator"],
    purpose:
      "Checks a booking reference against its pattern, the notice period and earlier bookings, and warns when the same candidate is already booked for the series.",
    fields: [
      F.text("reference", "Booking reference"),
      F.text("candidateRef", "Candidate reference"),
      F.text("trade", "Trade"),
      F.text("seriesId", "Testing series"),
      F.date("testDate", "Test date"),
      F.text("centreId", "Testing centre"),
      F.text("referencePattern", "Reference pattern", {
        help: "A regular expression, for example ^BK-\\d{5}$",
      }),
      F.num("minNoticeDays", "Days of notice needed", { min: 0, max: 365 }),
      F.rows(
        "existing",
        "Bookings that already exist",
        [
          F.text("reference", "Reference"),
          F.text("candidateRef", "Candidate"),
          F.text("trade", "Trade"),
          F.text("seriesId", "Series"),
          F.pick("status", "Status", [
            ["booked", "Booked"],
            ["cancelled", "Cancelled"],
          ]),
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({
      booking: {
        reference: v.reference,
        candidateRef: v.candidateRef,
        trade: v.trade,
        seriesId: v.seriesId,
        testDate: v.testDate,
        centreId: v.centreId,
      },
      existing: (v.existing ?? []).map((e: any) => ({
        reference: e.reference,
        candidateRef: e.candidateRef,
        trade: e.trade,
        seriesId: e.seriesId,
        status: e.status,
      })),
      rules: { referencePattern: v.referencePattern, minNoticeDays: v.minNoticeDays },
      asOf: x.today,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The booking is valid.",
        "The booking has problems.",
        o.duplicateOf ? [["Duplicate of", o.duplicateOf]] : undefined,
        list("Problems", o.problems),
      ),
    sample: (s) => ({
      reference: "BK-12345",
      candidateRef: "C-001",
      trade: "Carpentry",
      seriesId: "2026-NOV",
      testDate: s.inDays(45),
      centreId: "KSM-1",
      referencePattern: "^BK-\\d{5}$",
      minNoticeDays: 14,
    }),
  },
  {
    code: "POE-NITA-012",
    screen: "nita",
    group: "centre",
    title: "Testing series and sessions",
    personas: ["coordinator"],
    purpose:
      "Checks that each session falls inside its testing series and does not exceed the venue’s capacity, and shows how full each session is.",
    fields: [
      F.text("id", "Series"),
      F.date("start", "Starts"),
      F.date("end", "Ends"),
      F.rows("sessions", "Sessions", [
        F.date("date", "Date"),
        F.text("trade", "Trade"),
        F.text("venueId", "Venue"),
        F.num("capacity", "Seats", { min: 1 }),
        F.text("candidateRefs", "Candidates", {
          required: false,
          help: "Separate references with commas.",
        }),
      ]),
    ],
    build: (v) => ({
      series: { id: v.id, start: v.start, end: v.end },
      sessions: v.sessions.map((s: any, i: number) => ({
        id: `S${i + 1}`,
        date: s.date,
        trade: s.trade,
        venueId: s.venueId,
        capacity: s.capacity,
        candidateRefs: csv(s.candidateRefs),
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "All sessions fit the series.",
        "Some sessions have problems.",
        Object.entries(o.utilisation).map(([k, u]: any) => [k, `${u}% full`] as [string, string]),
        list("Problems", o.problems),
      ),
    sample: (s) => ({
      id: "2026-NOV",
      start: s.inDays(30),
      end: s.inDays(60),
      sessions: [
        {
          date: s.inDays(40),
          trade: "Carpentry",
          venueId: "Workshop 1",
          capacity: 10,
          candidateRefs: "C-001, C-002",
        },
      ],
    }),
  },
  {
    code: "POE-NITA-013",
    screen: "nita",
    group: "centre",
    title: "Assign an examiner to candidates",
    personas: ["coordinator"],
    purpose:
      "Checks an examiner is active, authorised for the trade and grade, within their daily limit and not also the candidate’s own trainer, and names any candidate who must go elsewhere.",
    fields: [
      F.staff({ id: "examinerId", label: "Examiner" }),
      F.pick("status", "Examiner status", [
        ["active", "Active"],
        ["suspended", "Suspended"],
        ["expired", "Licence expired"],
      ]),
      F.rows("scope", "Trades and grades they may examine", [
        F.text("trade", "Trade"),
        F.text("grade", "Grade"),
      ]),
      F.num("maxCandidatesPerDay", "Most candidates in a day", { min: 1, max: 100 }),
      F.rows("candidates", "Candidates", [
        F.text("ref", "Candidate reference"),
        F.text("trade", "Trade"),
        F.text("grade", "Grade"),
        F.date("date", "Test date"),
        F.staff({ id: "trainerId", label: "Candidate’s trainer", required: false }),
      ]),
    ],
    build: (v) => ({
      examiner: {
        id: v.examinerId,
        status: v.status,
        tradeGrades: v.scope.map((s: any) => `${s.trade}:${s.grade}`),
        maxCandidatesPerDay: v.maxCandidatesPerDay,
      },
      candidates: v.candidates.map((c: any) => ({
        ref: c.ref,
        trade: c.trade,
        grade: c.grade,
        date: c.date,
        trainerIds: c.trainerId ? [c.trainerId] : [],
      })),
      alreadyAssignedByDate: {},
    }),
    summarise: (o: any) =>
      yesNo(
        !o.refused.length,
        `${n(o.assigned.length, "candidate")} assigned.`,
        `${n(o.refused.length, "candidate")} cannot be assigned.`,
        o.refused.map((r: any) => [r.ref, r.reason] as [string, string]),
        list("Assigned", o.assigned),
      ),
    sample: (s) => ({
      examinerId: s.trainer,
      status: "active",
      scope: [{ trade: "Carpentry", grade: "III" }],
      maxCandidatesPerDay: 8,
      candidates: [{ ref: "C-001", trade: "Carpentry", grade: "III", date: s.inDays(40) }],
    }),
  },
  {
    code: "POE-NITA-014",
    screen: "nita",
    group: "centre",
    title: "Is the examiner authorised?",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks an examiner’s licence, suspension, trade and grade, and any link to the candidate (their trainer, employer or a relative) before the test.",
    fields: [
      F.staff({ id: "examinerId", label: "Examiner" }),
      F.text("name", "Examiner’s name"),
      F.text("licenceNo", "Licence number", { required: false }),
      F.date("licenceExpires", "Licence expires", { required: false }),
      F.date("suspendedFrom", "Suspended from", { required: false }),
      F.date("suspendedTo", "Suspended until", { required: false }),
      F.text("employer", "Examiner’s employer", { required: false }),
      F.rows("scope", "Trades and grades", [F.text("trade", "Trade"), F.text("grade", "Grade")]),
      F.lines("relatives", "Relatives (names)", { required: false }),
      F.learner({ id: "candidateId", label: "Candidate" }),
      F.text("candidateTrade", "Candidate’s trade"),
      F.text("candidateGrade", "Candidate’s grade"),
      F.staff({ id: "trainerIds", label: "Candidate’s trainers", multi: true, required: false }),
      F.text("candidateEmployer", "Candidate’s employer", { required: false }),
      F.date("examDate", "Test date"),
    ],
    build: (v) => ({
      examiner: {
        id: v.examinerId,
        name: v.name,
        licenceNo: v.licenceNo,
        licenceExpires: v.licenceExpires,
        suspendedFrom: v.suspendedFrom,
        suspendedTo: v.suspendedTo,
        scope: v.scope.map((s: any) => ({ trade: s.trade, grade: s.grade })),
        employer: v.employer,
        relatives: v.relatives ?? [],
      },
      candidate: {
        id: v.candidateId,
        trade: v.candidateTrade,
        grade: v.candidateGrade,
        trainerIds: v.trainerIds ?? [],
        employer: v.candidateEmployer,
      },
      examDate: v.examDate,
    }),
    summarise: (o: any) =>
      yesNo(
        o.authorised,
        "The examiner is authorised.",
        "The examiner may not examine this candidate.",
        undefined,
        [...(list("Blockers", o.blockers) ?? []), ...(list("Warnings", o.warnings) ?? [])],
      ),
    sample: (s) => ({
      examinerId: s.trainer,
      name: "P. Wekesa",
      licenceNo: "L-100",
      licenceExpires: s.inDays(300),
      scope: [{ trade: "Carpentry", grade: "III" }],
      candidateId: s.learner,
      candidateTrade: "Carpentry",
      candidateGrade: "III",
      examDate: s.inDays(40),
    }),
  },
  {
    code: "POE-NITA-015",
    screen: "nita",
    group: "centre",
    title: "Supervisors for workplace observations",
    personas: ["coordinator", "admin", "trainer"],
    purpose:
      "Checks that every workplace observation was made by a supervisor who was active that day and has enough experience, and shows each supervisor’s load.",
    fields: [
      F.num("minYears", "Years of experience needed", { required: false, min: 0, max: 40 }),
      F.rows("supervisors", "Supervisors", [
        F.text("name", "Name"),
        F.text("employer", "Employer"),
        F.text("qualification", "Qualification", { required: false }),
        F.num("yearsExperience", "Years of experience", { required: false, min: 0 }),
        F.date("activeFrom", "Active from"),
        F.date("activeTo", "Active until", { required: false }),
      ]),
      F.rows("observations", "Observations", [
        F.date("on", "Date"),
        F.text("supervisorName", "Supervisor’s name"),
        F.learner(),
        F.text("employer", "Employer", { required: false }),
      ]),
    ],
    build: (v) => {
      const sup = v.supervisors.map((s: any, i: number) => ({
        id: `SUP-${i + 1}`,
        name: s.name,
        qualification: s.qualification,
        yearsExperience: s.yearsExperience,
        activeFrom: s.activeFrom,
        activeTo: s.activeTo,
        employer: s.employer,
      }));
      const byName = new Map(sup.map((s: any) => [String(s.name).trim().toLowerCase(), s.id]));
      return {
        minYears: v.minYears,
        supervisors: sup,
        observations: v.observations.map((o: any, i: number) => ({
          id: `OBS-${i + 1}`,
          on: o.on,
          supervisorId: byName.get(String(o.supervisorName).trim().toLowerCase()),
          learnerId: o.learnerId,
          employer: o.employer,
        })),
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.uncovered.length,
        "Every observation has a qualified supervisor.",
        `${n(o.uncovered.length, "observation")} without one.`,
        Object.entries(o.supervisorLoad).map(
          ([k, c]: any) => [k, n(c, "observation")] as [string, string],
        ),
        list(
          "Problems",
          o.uncovered.map((u: any) => `${u.id}: ${u.reason}`),
        ),
      ),
    sample: (s) => ({
      minYears: 3,
      supervisors: [
        {
          name: "M. Oduor",
          employer: "Lake Carpenters",
          yearsExperience: 8,
          activeFrom: s.inDays(-1000),
        },
      ],
      observations: [{ on: s.inDays(-10), supervisorName: "M. Oduor", learnerId: s.learner }],
    }),
  },
  {
    code: "POE-NITA-034",
    screen: "nita",
    group: "centre",
    title: "Testing-centre readiness",
    personas: ["coordinator", "admin"],
    purpose:
      "Scores the centre’s readiness area by area, names every required item that is not ready and flags proof that is too old.",
    fields: [
      F.date("testDate", "Test date"),
      F.num("maxEvidenceAgeDays", "Oldest acceptable proof (days)", {
        required: false,
        min: 1,
        max: 730,
        initial: 90,
      }),
      F.rows("items", "Readiness items", [
        F.text("area", "Area"),
        F.yes("required", "Required"),
        F.pick("status", "Status", [
          ["ready", "Ready"],
          ["partial", "Partly ready"],
          ["not_ready", "Not ready"],
        ]),
        F.text("evidenceRef", "Proof (photo or document number)", { required: false }),
        F.date("checkedOn", "Checked on", { required: false }),
      ]),
    ],
    build: (v) => ({
      testDate: v.testDate,
      maxEvidenceAgeDays: v.maxEvidenceAgeDays,
      items: v.items.map((i: any, k: number) => ({
        id: `R${k + 1}`,
        area: i.area,
        required: !!i.required,
        status: i.status,
        evidenceRef: i.evidenceRef,
        checkedOn: i.checkedOn,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ready,
        `Ready (${o.scorePct}%).`,
        `Not ready (${o.scorePct}%).`,
        Object.entries(o.byArea).map(
          ([a, c]: any) => [a, `${c.ready} of ${c.total} ready`] as [string, string],
        ),
        [
          ...(list("Blockers", o.blockers) ?? []),
          ...(list("Proof too old", o.staleEvidence) ?? []),
        ],
      ),
    sample: (s) => ({
      testDate: s.inDays(30),
      maxEvidenceAgeDays: 90,
      items: [
        {
          area: "Workshop",
          required: true,
          status: "ready",
          evidenceRef: "PH-1",
          checkedOn: s.inDays(-5),
        },
      ],
    }),
  },
  {
    code: "POE-NITA-035",
    screen: "nita",
    group: "centre",
    title: "Equipment against what the test needs",
    personas: ["coordinator", "admin"],
    purpose:
      "Compares the equipment the test needs with what the centre has in usable condition and in calibration, and says how many of each are short.",
    fields: [
      F.date("testDate", "Test date"),
      F.rows("required", "Needed for the test", [
        F.text("type", "Equipment"),
        F.num("qty", "How many", { min: 1 }),
        F.yes("needsCalibration", "Needs calibration"),
      ]),
      F.rows("inventory", "What the centre has", [
        F.text("type", "Equipment"),
        F.pick("condition", "Condition", [
          ["good", "Good"],
          ["fair", "Fair"],
          ["poor", "Poor"],
          ["out_of_service", "Out of service"],
        ]),
        F.date("calibrationDue", "Calibration due", { required: false }),
        F.text("photoEvidenceId", "Photo reference", { required: false }),
      ]),
    ],
    build: (v) => ({
      testDate: v.testDate,
      required: v.required.map((r: any) => ({
        type: r.type,
        qty: r.qty,
        needsCalibration: !!r.needsCalibration,
      })),
      inventory: v.inventory.map((e: any, i: number) => ({
        id: `EQ-${i + 1}`,
        type: e.type,
        condition: e.condition,
        calibrationDue: e.calibrationDue,
        photoEvidenceId: e.photoEvidenceId,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        "The centre has what the test needs.",
        "The centre is short of equipment.",
        o.byType.map(
          (t: any) =>
            [
              t.type,
              t.shortBy
                ? `short by ${t.shortBy} (need ${t.need}, usable ${t.usable})`
                : `enough (${t.usable})`,
            ] as [string, string],
        ),
        list("Items with no photo", o.unevidenced),
      ),
    sample: (s) => ({
      testDate: s.inDays(30),
      required: [{ type: "Chisel set", qty: 2 }],
      inventory: [
        { type: "Chisel set", condition: "good" },
        { type: "Chisel set", condition: "fair" },
      ],
    }),
  },
  {
    code: "POE-NITA-036",
    screen: "nita",
    group: "centre",
    title: "Inspection findings and deadlines",
    personas: ["admin", "coordinator"],
    purpose:
      "Scores inspection findings, lists those past their closing deadline and says whether a re-inspection is needed.",
    fields: [
      F.num("minorDays", "Days to close a minor finding", { min: 1, max: 365, initial: 90 }),
      F.num("majorDays", "Days to close a major finding", { min: 1, max: 365, initial: 30 }),
      F.num("criticalDays", "Days to close a critical finding", { min: 1, max: 365, initial: 7 }),
      F.rows("findings", "Findings", [
        F.text("area", "Area"),
        F.pick("severity", "Severity", [
          ["minor", "Minor"],
          ["major", "Major"],
          ["critical", "Critical"],
        ]),
        F.text("description", "What was found"),
        F.date("raisedOn", "Raised on"),
        F.date("dueOn", "Due on", { required: false }),
        F.date("closedOn", "Closed on", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      closeWithinDays: { minor: v.minorDays, major: v.majorDays, critical: v.criticalDays },
      findings: v.findings.map((f: any, i: number) => ({
        id: `F-${i + 1}`,
        area: f.area,
        severity: f.severity,
        description: f.description,
        raisedOn: f.raisedOn,
        dueOn: f.dueOn,
        closedOn: f.closedOn,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.reinspectionRequired,
        `Score ${o.score}. No re-inspection needed.`,
        `Score ${o.score}. Re-inspection needed.`,
        [["Open findings", String(o.open)]],
        [
          ...(list(
            "Overdue",
            o.overdue.map((d: any) => `${d.id}: ${d.daysOverdue} days overdue`),
          ) ?? []),
          ...(list("Reasons", o.reasons) ?? []),
          ...(list("Invalid findings", o.invalid) ?? []),
        ],
      ),
    sample: (s) => ({
      minorDays: 90,
      majorDays: 30,
      criticalDays: 7,
      findings: [
        {
          area: "Safety",
          severity: "minor",
          description: "Fire extinguisher not tagged",
          raisedOn: s.inDays(-5),
        },
      ],
    }),
  },
  {
    code: "POE-NITA-022",
    screen: "nita",
    group: "centre",
    title: "Workshop or workplace conditions",
    personas: ["assessor", "coordinator", "admin", "trainer"],
    purpose:
      "Compares what you observed in the workshop with what the test requires and says whether it is suitable or whether assessment must stop.",
    fields: [
      F.num("candidates", "Candidates present", { min: 0 }),
      F.num("supervisors", "Supervisors present", { min: 0 }),
      F.rows("requirements", "Requirements and what you saw", [
        F.text("label", "Requirement"),
        F.pick("kind", "Kind", [
          ["equipment", "Equipment"],
          ["safety", "Safety"],
          ["ratio", "Staff-to-candidate ratio"],
          ["environment", "Environment"],
        ]),
        F.num("minCount", "Fewest needed (equipment)", { required: false, min: 0 }),
        F.num("maxRatio", "Most candidates per supervisor (ratio)", { required: false, min: 1 }),
        F.yes("mandatory", "Must be met"),
        F.num("seenCount", "How many you saw (equipment)", { required: false, min: 0 }),
        F.yes("seenOk", "It is in place (safety, environment)"),
      ]),
    ],
    build: (v) => {
      const reqs = v.requirements.map((r: any, i: number) => ({
        id: `RQ-${i + 1}`,
        label: r.label,
        kind: r.kind,
        minCount: r.minCount,
        maxRatio: r.maxRatio,
        mandatory: !!r.mandatory,
        seenCount: r.seenCount,
        seenOk: !!r.seenOk,
      }));
      const pick = (kind: string, f: (r: any) => unknown) =>
        Object.fromEntries(reqs.filter((r: any) => r.kind === kind).map((r: any) => [r.id, f(r)]));
      return {
        requirements: reqs.map(({ seenCount, seenOk, ...r }: any) => r),
        observed: {
          candidates: v.candidates,
          supervisors: v.supervisors,
          equipment: pick("equipment", (r) => r.seenCount ?? 0),
          safety: pick("safety", (r) => r.seenOk),
          environment: pick("environment", (r) => r.seenOk),
        },
      };
    },
    summarise: (o: any) =>
      yesNo(
        o.suitable,
        "The conditions are suitable.",
        o.stopAssessment
          ? "Stop. A must-be-met requirement is not met."
          : "The conditions need attention.",
        undefined,
        list(
          "Not met",
          o.failures.map(
            (f: any) => `${f.label}${f.mandatory ? " (must be met)" : ""}: ${f.detail}`,
          ),
        ),
      ),
    sample: () => ({
      candidates: 8,
      supervisors: 2,
      requirements: [
        { label: "Workbenches", kind: "equipment", minCount: 8, mandatory: true, seenCount: 8 },
        { label: "First-aid kit", kind: "safety", mandatory: true, seenOk: true },
      ],
    }),
  },

  /* ------------------------------------------------------------ the candidate */
  {
    code: "POE-NITA-007",
    screen: "nita",
    group: "candidate",
    title: "Practical evidence against the trade template",
    personas: ["learner", "trainer", "assessor", "coordinator"],
    purpose:
      "Places this portfolio’s evidence into the slots of a trade template and shows which required slots still lack enough evidence.",
    fields: [
      F.portfolio(),
      F.text("tradeCode", "Trade"),
      F.text("version", "Template version"),
      F.rows("slots", "Evidence slots", [
        F.text("label", "Slot"),
        F.text("evidenceKinds", "Kinds of evidence that fit", {
          help: "For example photo, video. Separate with commas.",
        }),
        F.num("minCount", "How many are needed", { min: 1 }),
        F.yes("required", "Required"),
      ]),
    ],
    build: (v, x) => ({
      template: {
        tradeCode: v.tradeCode,
        version: v.version,
        slots: v.slots.map((s: any, i: number) => ({
          id: `SL-${i + 1}`,
          label: s.label,
          evidenceKinds: csv(s.evidenceKinds),
          minCount: s.minCount,
          required: !!s.required,
        })),
      },
      evidence: x.evidenceOf(v.portfolioId).map((e) => ({
        id: e.id,
        kind: e.kind,
        status: e.status as string,
        criterionIds: e.criterionIds,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.complete,
        "Every required slot is filled.",
        "Some required slots need more evidence.",
        o.slots.map(
          (s: any) =>
            [s.label, `${s.have} of ${s.need}${s.met ? "" : " – short"}`] as [string, string],
        ),
        list("Missing required slots", o.missingRequired),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      tradeCode: "Carpentry",
      version: "1",
      slots: [
        {
          label: "Finished joint",
          evidenceKinds: "photo, video, document",
          minCount: 1,
          required: true,
        },
      ],
    }),
  },
  {
    code: "POE-NITA-008",
    screen: "nita",
    group: "candidate",
    title: "Trade and grade on the registry",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks a candidate’s trade and grade against the list of active trades and grades, and says whether that list has been verified against its source.",
    fields: [
      F.text("trade", "Candidate’s trade"),
      F.text("grade", "Candidate’s grade"),
      F.rows("registry", "Registry", [
        F.text("trade", "Trade"),
        F.text("grades", "Grades", { help: "Separate with commas." }),
        F.yes("active", "In use"),
        F.text("sourceReference", "Where this is written"),
      ]),
    ],
    build: (v) => ({
      candidate: { trade: v.trade, grade: v.grade },
      registry: v.registry.map((r: any) => ({
        trade: r.trade,
        grades: csv(r.grades),
        active: !!r.active,
        sourceReference: r.sourceReference,
      })),
    }),
    summarise: (o: any) =>
      yesNo(o.valid, "That trade and grade are on the registry.", `Not accepted: ${o.reason}.`, [
        ["Registry verified", o.registryVerified ? "Yes" : "No"],
      ]),
    sample: () => ({
      trade: "Carpentry",
      grade: "III",
      registry: [
        { trade: "Carpentry", grades: "I, II, III", active: true, sourceReference: "NITA gazette" },
      ],
    }),
  },
  {
    code: "POE-NITA-009",
    screen: "nita",
    group: "candidate",
    title: "Registration documents checklist",
    personas: ["coordinator", "admin"],
    purpose:
      "Tracks each registration document as ok, missing, unverified or out of date, and says whether the candidate can be booked.",
    fields: [
      F.rows("docs", "Documents", [
        F.text("label", "Document"),
        F.yes("mandatory", "Required"),
        F.num("validityDays", "Valid for (days)", { required: false, min: 1 }),
        F.yes("provided", "Handed in"),
        F.date("issuedOn", "Issued on", { required: false }),
        F.text("verifiedBy", "Checked by", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      checklist: v.docs.map((d: any) => ({
        key: slug(d.label),
        label: d.label,
        mandatory: !!d.mandatory,
        validityDays: d.validityDays,
      })),
      provided: v.docs
        .filter((d: any) => d.provided)
        .map((d: any) => ({ key: slug(d.label), issuedOn: d.issuedOn, verifiedBy: d.verifiedBy })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.eligibleToBook,
        "The candidate can be booked.",
        "Documents are missing or need attention.",
        o.items.map((i: any) => [i.label, i.status] as [string, string]),
      ),
    sample: (s) => ({
      docs: [
        {
          label: "Copy of national ID",
          mandatory: true,
          provided: true,
          issuedOn: s.inDays(-400),
          verifiedBy: "Registrar",
        },
      ],
    }),
  },
  {
    code: "POE-NITA-010",
    screen: "nita",
    group: "candidate",
    title: "Eligibility checks for a candidate",
    personas: ["coordinator", "admin"],
    purpose:
      "Tests the candidate against each eligibility rule (ID, age, certificates, photo, fees, attendance) and names every rule not met.",
    fields: [
      F.date("examDate", "Test date"),
      F.text("nationalId", "National ID number", { required: false }),
      F.date("dateOfBirth", "Date of birth", { required: false }),
      F.lines("certificates", "Certificates held", { required: false }),
      F.yes("hasPhoto", "Passport photo on file"),
      F.yes("feePaid", "Fee paid"),
      F.num("attendancePct", "Attendance (%)", { required: false, min: 0, max: 100 }),
      F.rows("rules", "Rules", [
        F.text("label", "Rule"),
        F.pick("kind", "Kind", [
          ["national_id", "National ID"],
          ["min_age", "Minimum age"],
          ["prior_certificate", "Earlier certificate"],
          ["passport_photo", "Passport photo"],
          ["fee_paid", "Fee paid"],
          ["attendance_pct", "Attendance"],
          ["custom_flag", "Other confirmation"],
        ]),
        F.text("param", "Value (age, certificate name, minimum % or flag name)", {
          required: false,
        }),
      ]),
    ],
    build: (v) => ({
      examDate: v.examDate,
      candidate: {
        nationalId: v.nationalId,
        dateOfBirth: v.dateOfBirth,
        certificates: v.certificates ?? [],
        hasPhoto: !!v.hasPhoto,
        feePaid: !!v.feePaid,
        attendancePct: v.attendancePct,
        flags: Object.fromEntries(
          v.rules
            .filter((r: any) => r.kind === "custom_flag" && r.param)
            .map((r: any) => [r.param, true]),
        ),
      },
      rules: v.rules.map((r: any, i: number) => ({
        id: `RULE-${i + 1}`,
        label: r.label,
        kind: r.kind,
        params:
          r.kind === "min_age"
            ? { years: Number(r.param) }
            : r.kind === "prior_certificate"
              ? { name: r.param }
              : r.kind === "attendance_pct"
                ? { min: Number(r.param) }
                : r.kind === "custom_flag"
                  ? { flag: r.param }
                  : undefined,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.eligible,
        "The candidate is eligible.",
        "The candidate is not eligible yet.",
        o.results.map(
          (r: any) =>
            [r.label, `${r.passed ? "Met" : "Not met"} – ${r.detail}`] as [string, string],
        ),
      ),
    sample: (s) => ({
      examDate: s.inDays(40),
      nationalId: "12345678",
      dateOfBirth: "2000-01-01",
      hasPhoto: true,
      feePaid: true,
      attendancePct: 90,
      rules: [
        { label: "Valid ID", kind: "national_id" },
        { label: "At least 18", kind: "min_age", param: "18" },
      ],
    }),
  },

  /* ------------------------------------------------------------ the assessment itself */
  {
    code: "POE-NITA-016",
    screen: "nita",
    group: "assess",
    title: "Practical task instructions",
    personas: ["assessor", "trainer", "admin"],
    purpose:
      "Checks the instructions for a practical task are complete: numbered steps, a time limit, materials, tools, safety notes and how it will be marked.",
    fields: [
      F.text("title", "Task"),
      F.num("timeLimitMin", "Time allowed (minutes)", { min: 1, max: 600 }),
      F.rows("steps", "Steps in order", [F.text("text", "What the candidate does")]),
      F.lines("materials", "Materials"),
      F.lines("tools", "Tools"),
      F.lines("safetyNotes", "Safety notes"),
      F.lines("marksOrCriteria", "Marks or criteria"),
    ],
    build: (v) => ({
      task: {
        title: v.title,
        steps: v.steps.map((s: any, i: number) => ({ n: i + 1, text: s.text })),
        timeLimitMin: v.timeLimitMin,
        materials: v.materials,
        tools: v.tools,
        safetyNotes: v.safetyNotes,
        marksOrCriteria: v.marksOrCriteria,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The instructions are complete.",
        "The instructions need changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      title: "Make a mortise and tenon joint",
      timeLimitMin: 90,
      steps: [
        { text: "Mark out the joint from the drawing" },
        { text: "Cut the tenon to the lines" },
      ],
      materials: ["Pine 50x50"],
      tools: ["Tenon saw"],
      safetyNotes: ["Wear eye protection"],
      marksOrCriteria: ["Joint fits without gaps"],
    }),
  },
  {
    code: "POE-NITA-017",
    screen: "nita",
    group: "assess",
    title: "Product measurements against the drawing",
    personas: ["assessor", "trainer", "coordinator"],
    purpose:
      "Compares each measured dimension of the candidate’s product with its nominal size and tolerance, and notes if it was made within the test window.",
    fields: [
      F.when("madeAt", "Made at"),
      F.when("from", "Test window opens"),
      F.when("to", "Test window closes"),
      F.text("photoSha256", "Photo fingerprint", {
        help: "A photograph of the product is required. Paste the fingerprint shown when it was uploaded.",
      }),
      F.rows("dims", "Dimensions", [
        F.text("name", "Dimension"),
        F.num("nominal", "Nominal size"),
        F.num("tolerance", "± Tolerance", { min: 0 }),
        F.text("unit", "Unit", { initial: "mm" }),
        F.num("value", "Measured", { required: false }),
      ]),
      F.rows("visualChecks", "Visual checks", [F.text("item", "Check"), F.yes("ok", "Passed")], {
        required: false,
      }),
    ],
    build: (v) => ({
      spec: v.dims.map((d: any) => ({
        name: d.name,
        nominal: d.nominal,
        tolerance: d.tolerance,
        unit: d.unit,
      })),
      measured: v.dims
        .filter((d: any) => d.value != null && d.value !== "")
        .map((d: any) => ({ name: d.name, value: d.value, unit: d.unit })),
      photoSha256: v.photoSha256 || undefined,
      madeAt: v.madeAt,
      window: { from: v.from, to: v.to },
      visualChecks: (v.visualChecks ?? []).map((c: any) => ({ item: c.item, ok: !!c.ok })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.conforms,
        "The product conforms.",
        "The product does not conform.",
        o.dimensions.map(
          (d: any) =>
            [
              d.name,
              d.measured == null
                ? "not measured"
                : `${d.measured} (off by ${d.deviation})${d.withinTolerance ? "" : " – out of tolerance"}`,
            ] as [string, string],
        ),
        list("Problems", o.problems),
      ),
    sample: (s) => ({
      madeAt: `${s.today}T10:00`,
      from: `${s.today}T08:00`,
      to: `${s.today}T12:00`,
      photoSha256: "d".repeat(64),
      dims: [{ name: "Tenon width", nominal: 20, tolerance: 0.5, unit: "mm", value: 20.2 }],
    }),
  },
  {
    code: "POE-NITA-018",
    screen: "nita",
    group: "assess",
    title: "Drawings used by tasks",
    personas: ["assessor", "trainer", "admin"],
    purpose:
      "Checks that each task uses the latest approved revision of its drawing, and lists tasks on old revisions, unapproved drawings and unknown drawing numbers.",
    fields: [
      F.rows("drawings", "Drawings", [
        F.text("number", "Drawing number"),
        F.text("revision", "Revision"),
        F.yes("approved", "Approved"),
        F.text("sheet", "Sheet", { required: false }),
        F.date("issuedOn", "Issued on"),
      ]),
      F.rows("refs", "Tasks and the drawing each uses", [
        F.text("task", "Task"),
        F.text("drawingNumber", "Drawing number"),
        F.text("revision", "Revision used"),
      ]),
    ],
    build: (v) => ({
      drawings: v.drawings.map((d: any) => ({
        number: d.number,
        revision: d.revision,
        approved: !!d.approved,
        sheet: d.sheet,
        issuedOn: d.issuedOn,
      })),
      taskReferences: v.refs.map((r: any) => ({
        taskId: r.task,
        drawingNumber: r.drawingNumber,
        revision: r.revision,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.stale.length && !o.unapproved.length && !o.unknown.length,
        "Every task uses the latest approved drawing.",
        "Some tasks need attention.",
        Object.entries(o.latest).map(([k, r]: any) => [k, `latest is ${r}`] as [string, string]),
        [
          ...(list(
            "On an old revision",
            o.stale.map((s: any) => `${s.taskId}: uses ${s.uses}, latest ${s.latest}`),
          ) ?? []),
          ...(list("Drawings not approved", o.unapproved) ?? []),
          ...(list("Unknown drawings", o.unknown) ?? []),
        ],
      ),
    sample: (s) => ({
      drawings: [{ number: "D-01", revision: "B", approved: true, issuedOn: s.inDays(-30) }],
      refs: [{ task: "Mortise joint", drawingNumber: "D-01", revision: "B" }],
    }),
  },
  {
    code: "POE-NITA-019",
    screen: "nita",
    group: "assess",
    title: "Measurement and inspection record",
    personas: ["assessor", "trainer"],
    purpose:
      "Checks each measurement against its tolerance and warns when the instrument used was out of calibration on the day.",
    fields: [
      F.date("inspectedOn", "Inspected on"),
      F.rows("instruments", "Instruments", [
        F.text("name", "Instrument"),
        F.date("calibrationDueOn", "Calibration due"),
      ]),
      F.rows("measurements", "Measurements", [
        F.text("characteristic", "What was measured"),
        F.num("nominal", "Nominal"),
        F.num("tolerance", "± Tolerance", { min: 0 }),
        F.num("measured", "Measured", { required: false }),
        F.text("instrument", "Instrument used"),
        F.text("unit", "Unit", { initial: "mm" }),
      ]),
    ],
    build: (v) => {
      const id = (name: string) => `INS-${slug(name)}`;
      return {
        inspectedOn: v.inspectedOn,
        instruments: v.instruments.map((i: any) => ({
          id: id(i.name),
          calibrationDueOn: i.calibrationDueOn,
        })),
        measurements: v.measurements.map((m: any, k: number) => ({
          id: `M-${k + 1}`,
          characteristic: m.characteristic,
          nominal: m.nominal,
          tolerance: m.tolerance,
          measured: m.measured,
          instrumentId: id(m.instrument),
          unit: m.unit,
        })),
      };
    },
    summarise: (o: any, v) =>
      yesNo(
        o.allWithinTolerance && !o.instrumentIssues.length,
        "Everything is within tolerance.",
        "Some measurements or instruments need attention.",
        o.results.map(
          (r: any, i: number) =>
            [
              v.measurements?.[i]?.characteristic ?? r.id,
              r.pass == null
                ? "not measured"
                : `${r.pass ? "pass" : "fail"} (off by ${r.deviation})`,
            ] as [string, string],
        ),
        list("Instrument issues", o.instrumentIssues),
      ),
    sample: (s) => ({
      inspectedOn: s.today,
      instruments: [{ name: "Vernier caliper", calibrationDueOn: s.inDays(120) }],
      measurements: [
        {
          characteristic: "Tenon width",
          nominal: 20,
          tolerance: 0.5,
          measured: 20.1,
          instrument: "Vernier caliper",
          unit: "mm",
        },
      ],
    }),
  },
  {
    code: "POE-NITA-020",
    screen: "nita",
    group: "assess",
    title: "Task completion checklist",
    personas: ["assessor", "trainer"],
    purpose:
      "Checks the steps of a task were done, in order, within the time limit, and lists required steps that were missed.",
    fields: [
      F.when("startedAt", "Started"),
      F.when("endedAt", "Finished", { required: false }),
      F.num("timeLimitMin", "Time allowed (minutes)", { min: 1, max: 600 }),
      F.rows("steps", "Steps in order", [
        F.text("label", "Step"),
        F.yes("required", "Required"),
        F.when("completedAt", "Completed at", { required: false }),
      ]),
    ],
    build: (v) => ({
      startedAt: v.startedAt,
      endedAt: v.endedAt,
      timeLimitMin: v.timeLimitMin,
      steps: v.steps.map((s: any, i: number) => ({
        n: i + 1,
        required: !!s.required,
        completedAt: s.completedAt,
      })),
    }),
    summarise: (o: any, v) =>
      sum(
        `${o.completed} steps completed. ${o.status === "complete" ? "Complete." : o.status === "in_progress" ? "In progress." : "Incomplete."}`,
        o.status === "complete" ? "success" : "warning",
        [
          ["Minutes taken", o.minutesTaken != null ? String(o.minutesTaken) : "not finished"],
          ["Within time", o.withinTime == null ? "unknown" : o.withinTime ? "Yes" : "No"],
        ],
        [
          ...(list(
            "Required steps missed",
            o.requiredMissing.map((k: number) => v.steps?.[k - 1]?.label ?? `Step ${k}`),
          ) ?? []),
          ...(list(
            "Done out of order",
            o.outOfOrder.map((k: number) => v.steps?.[k - 1]?.label ?? `Step ${k}`),
          ) ?? []),
        ],
      ),
    sample: (s) => ({
      startedAt: `${s.today}T09:00`,
      endedAt: `${s.today}T10:00`,
      timeLimitMin: 90,
      steps: [
        { label: "Mark out", required: true, completedAt: `${s.today}T09:15` },
        { label: "Cut", required: true, completedAt: `${s.today}T09:40` },
      ],
    }),
  },
  {
    code: "POE-NITA-021",
    screen: "nita",
    group: "assess",
    title: "Materials and equipment issued and returned",
    personas: ["assessor", "trainer"],
    purpose:
      "Compares what was issued with what came back and with the expected use, and flags excess use, items not returned and more returned than issued.",
    fields: [
      F.rows("items", "Items", [
        F.text("name", "Item"),
        F.pick("kind", "Kind", [
          ["material", "Material"],
          ["equipment", "Equipment"],
        ]),
        F.num("issued", "Issued", { min: 0 }),
        F.num("returned", "Returned", { min: 0 }),
        F.num("expectedConsumption", "Expected use", { required: false, min: 0 }),
        F.num("tolerancePct", "Allowed difference (%)", { required: false, min: 0, max: 100 }),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any, k: number) => ({
        id: `IT-${k + 1}`,
        kind: i.kind,
        issued: i.issued,
        returned: i.returned,
        expectedConsumption: i.expectedConsumption,
        tolerancePct: i.tolerancePct,
      })),
    }),
    summarise: (o: any, v) =>
      yesNo(
        o.allReturnedOrAccounted,
        "Everything is returned or accounted for.",
        "Some items need attention.",
        o.lines.map(
          (l: any, i: number) =>
            [
              v.items?.[i]?.name ?? l.id,
              `${l.flag.replace(/_/g, " ")}, used ${l.consumed}${l.variancePct != null ? ` (${l.variancePct}% off)` : ""}`,
            ] as [string, string],
        ),
      ),
    sample: () => ({
      items: [
        {
          name: "Pine 50x50 (m)",
          kind: "material",
          issued: 4,
          returned: 1,
          expectedConsumption: 3,
          tolerancePct: 10,
        },
      ],
    }),
  },
  {
    code: "POE-NITA-023",
    screen: "nita",
    group: "assess",
    title: "Safety checklist",
    personas: ["assessor", "trainer"],
    purpose:
      "Goes through the safety checklist and says whether it is safe to start. Any critical item not ok stops the test, and an incident needs a report.",
    fields: [
      F.yes("incidentOccurred", "An incident or injury occurred"),
      F.rows("items", "Checks", [
        F.text("label", "Check"),
        F.yes("critical", "Critical"),
        F.pick("status", "Result", PASS),
      ]),
    ],
    build: (v) => ({
      incidentOccurred: !!v.incidentOccurred,
      items: v.items.map((i: any, k: number) => ({
        id: `SF-${k + 1}`,
        label: i.label,
        critical: !!i.critical,
        status: i.status,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.safeToProceed,
        "Safe to proceed.",
        "Do not proceed.",
        o.incidentReportRequired ? [["Incident report", "Required"]] : undefined,
        [
          ...(list("Reasons to stop", o.stopReasons) ?? []),
          ...(list("Not yet checked", o.unchecked) ?? []),
        ],
      ),
    sample: () => ({
      incidentOccurred: false,
      items: [
        { label: "Eye protection worn", critical: true, status: "ok" },
        { label: "First-aid kit present", critical: false, status: "ok" },
      ],
    }),
  },
  {
    code: "POE-NITA-024",
    screen: "nita",
    group: "assess",
    title: "Work process timings",
    personas: ["assessor", "trainer", "coordinator"],
    purpose:
      "Checks the candidate’s log against the process: every required step done, in order, with believable durations and no overlaps.",
    fields: [
      F.portfolio(),
      F.evidence({ id: "finalProductEvidenceId", label: "Evidence of the final product" }),
      F.rows("steps", "Steps in order", [
        F.text("label", "Step"),
        F.yes("mandatory", "Required"),
        F.num("minSec", "Shortest believable (seconds)", { required: false, min: 0 }),
        F.num("maxSec", "Longest believable (seconds)", { required: false, min: 0 }),
        F.when("startedAt", "Started", { required: false }),
        F.when("endedAt", "Ended", { required: false }),
      ]),
    ],
    build: (v) => ({
      steps: v.steps.map((s: any, i: number) => ({
        id: `ST-${i + 1}`,
        label: s.label,
        order: i + 1,
        mandatory: !!s.mandatory,
        minSec: s.minSec,
        maxSec: s.maxSec,
      })),
      log: v.steps
        .map((s: any, i: number) =>
          s.startedAt && s.endedAt
            ? { stepId: `ST-${i + 1}`, startedAt: s.startedAt, endedAt: s.endedAt }
            : null,
        )
        .filter(Boolean),
      finalProductEvidenceId: v.finalProductEvidenceId,
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        `Process is consistent (${o.totalMinutes} minutes).`,
        "The log has problems.",
        undefined,
        [
          ...(list("Missing", o.missing) ?? []),
          ...(list("Out of order", o.outOfOrder) ?? []),
          ...(list(
            "Unbelievable timing",
            o.implausible.map((i: any) => `${i.stepId}: ${i.reason}`),
          ) ?? []),
          ...(list("Overlapping", o.overlaps) ?? []),
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      finalProductEvidenceId: s.evidence,
      steps: [
        {
          label: "Mark out",
          mandatory: true,
          minSec: 60,
          maxSec: 3600,
          startedAt: `${s.today}T09:00`,
          endedAt: `${s.today}T09:15`,
        },
      ],
    }),
  },
  {
    code: "POE-NITA-025",
    screen: "nita",
    group: "assess",
    title: "Oral and theory scores",
    personas: ["assessor", "trainer"],
    purpose:
      "Weights the section scores into an overall percentage, applies the overall and per-section pass marks, and names the sections failed.",
    fields: [
      F.num("overallPassPct", "Overall pass mark (%)", { min: 0, max: 100 }),
      F.rows("sections", "Sections", [
        F.text("name", "Section"),
        F.num("weight", "Weight", { min: 0 }),
        F.num("score", "Score", { min: 0 }),
        F.num("max", "Out of", { min: 1 }),
        F.num("sectionPassPct", "Section pass mark (%)", { required: false, min: 0, max: 100 }),
      ]),
    ],
    build: (v) => ({
      overallPassPct: v.overallPassPct,
      sections: v.sections.map((s: any) => ({
        name: s.name,
        weight: s.weight,
        score: s.score,
        max: s.max,
        sectionPassPct: s.sectionPassPct,
      })),
    }),
    summarise: (o: any) =>
      yesNo(o.passed, `Pass with ${o.overallPct}%.`, `Not passed (${o.overallPct}%).`, undefined, [
        ...(list("Sections failed", o.failedSections) ?? []),
        ...(list("Problems", o.problems) ?? []),
      ]),
    sample: () => ({
      overallPassPct: 50,
      sections: [
        { name: "Theory", weight: 50, score: 30, max: 50 },
        { name: "Oral", weight: 50, score: 35, max: 50 },
      ],
    }),
  },
  {
    code: "POE-NITA-026",
    screen: "nita",
    group: "assess",
    title: "Examiner observations",
    personas: ["assessor"],
    purpose:
      "Checks each criterion the task covers has a rating, that “not yet” ratings carry a real comment, and that comments are not copied from one criterion to another.",
    fields: [
      F.portfolio(),
      F.criteria({ dependsOn: "portfolioId", label: "Criteria the task covers" }),
      F.num("minCommentWords", "Fewest words in a comment", {
        required: false,
        min: 0,
        max: 100,
        initial: 5,
      }),
      F.rows("observations", "Observations", [
        F.criterion({ dependsOn: "portfolioId" }),
        F.pick("rating", "Rating", [
          ["competent", "Competent"],
          ["not_yet", "Not yet"],
          ["not_observed", "Not observed"],
        ]),
        F.text("comment", "Comment", { required: false }),
      ]),
    ],
    build: (v) => ({
      taskCriterionIds: v.criterionIds,
      minCommentWords: v.minCommentWords,
      observations: v.observations.map((o: any) => ({
        criterionId: o.criterionId,
        rating: o.rating,
        comment: o.comment,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.complete,
        "The observations are complete.",
        "The observations need attention.",
        [
          ["Competent", String(o.summary.competent)],
          ["Not yet", String(o.summary.notYet)],
          ["Not observed", String(o.summary.notObserved)],
        ],
        [
          ...(list("Not rated", o.unrated) ?? []),
          ...(list("Need a comment", o.needsComment) ?? []),
          ...(list("Contradictions", o.contradictions) ?? []),
          ...(list("Copied comments", o.duplicatedComments) ?? []),
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      criterionIds: s.criteria.slice(0, 1),
      minCommentWords: 3,
      observations: [
        { criterionId: s.criteria[0], rating: "competent", comment: "Joint was tight and square" },
      ],
    }),
  },

  /* ------------------------------------------------------------ results */
  {
    code: "POE-NITA-027",
    screen: "nita",
    group: "results",
    title: "Submit results for review",
    personas: ["assessor"],
    purpose:
      "Before an examiner submits, checks every expected candidate has a result, observations and a safety checklist, and that the declaration is ticked.",
    fields: [
      F.lines("expectedCandidates", "Candidates expected"),
      F.yes("declaration", "I declare these results are my own judgement"),
      F.rows("results", "Results", [
        F.text("candidateRef", "Candidate"),
        F.pick(
          "outcome",
          "Outcome",
          [
            ["competent", "Competent"],
            ["not_yet_competent", "Not yet competent"],
          ],
          { required: false },
        ),
        F.yes("observationsRecorded", "Observations recorded"),
        F.yes("safetyChecklistDone", "Safety checklist done"),
      ]),
    ],
    build: (v) => ({
      expectedCandidates: v.expectedCandidates,
      declaration: !!v.declaration,
      results: v.results.map((r: any) => ({
        candidateRef: r.candidateRef,
        outcome: r.outcome,
        observationsRecorded: !!r.observationsRecorded,
        safetyChecklistDone: !!r.safetyChecklistDone,
      })),
    }),
    summarise: (o: any) =>
      yesNo(o.complete, "Ready to submit.", "Not ready to submit.", undefined, [
        ...(list("No result", o.missingResults) ?? []),
        ...(list("Not expected", o.unexpected) ?? []),
        ...(list(
          "Incomplete",
          o.incomplete.map((i: any) => `${i.candidateRef}: ${i.issues.join(", ")}`),
        ) ?? []),
      ]),
    sample: () => ({
      expectedCandidates: ["C-001"],
      declaration: true,
      results: [
        {
          candidateRef: "C-001",
          outcome: "competent",
          observationsRecorded: true,
          safetyChecklistDone: true,
        },
      ],
    }),
  },
  {
    code: "POE-NITA-029",
    screen: "nita",
    group: "results",
    title: "Reconcile results with NITA’s list",
    personas: ["admin"],
    purpose:
      "Matches the college’s results with the list received from NITA and names every candidate whose outcome differs or who is missing on either side.",
    fields: [
      F.rows("rows", "Candidates", [
        F.text("candidateRef", "Candidate"),
        F.text("trade", "Trade"),
        F.text("internalOutcome", "College’s outcome"),
        F.text("externalOutcome", "NITA’s outcome", {
          required: false,
          help: "Leave empty if NITA’s list does not include them.",
        }),
      ]),
    ],
    build: (v) => ({
      internal: v.rows.map((r: any) => ({
        candidateRef: r.candidateRef,
        trade: r.trade,
        outcome: r.internalOutcome,
      })),
      external: v.rows
        .filter((r: any) => r.externalOutcome)
        .map((r: any) => ({
          candidateRef: r.candidateRef,
          trade: r.trade,
          outcome: r.externalOutcome,
        })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.mismatched.length && !o.missingExternal.length && !o.unexpectedExternal.length,
        `All ${o.matched} results match.`,
        "Some results do not match.",
        [["Matched", String(o.matched)]],
        [
          ...(list(
            "Different outcomes",
            o.mismatched.map(
              (m: any) => `${m.candidateRef}: college ${m.internal}, NITA ${m.external}`,
            ),
          ) ?? []),
          ...(list("Missing from NITA’s list", o.missingExternal) ?? []),
          ...(list("Only on NITA’s list", o.unexpectedExternal) ?? []),
        ],
      ),
    sample: () => ({
      rows: [
        {
          candidateRef: "C-001",
          trade: "Carpentry",
          internalOutcome: "competent",
          externalOutcome: "competent",
        },
      ],
    }),
  },
  {
    code: "POE-NITA-030",
    screen: "nita",
    group: "results",
    title: "Move a result to its next status",
    personas: ["coordinator", "admin"],
    purpose:
      "Moves a candidate’s result along the allowed path from registered to certificate recorded, and refuses any jump or a certificate with no reference.",
    fields: [
      F.pick("status", "Current status", [
        ["registered", "Registered"],
        ["scheduled", "Scheduled"],
        ["tested", "Tested"],
        ["absent", "Absent"],
        ["result_pending_review", "Result awaiting review"],
        ["result_verified", "Result verified"],
        ["result_reconciled", "Result reconciled"],
      ]),
      F.pick("to", "Move to", [
        ["scheduled", "Scheduled"],
        ["tested", "Tested"],
        ["absent", "Absent"],
        ["withdrawn", "Withdrawn"],
        ["result_pending_review", "Result awaiting review"],
        ["result_verified", "Result verified"],
        ["result_reconciled", "Result reconciled"],
        ["certificate_ref_recorded", "Certificate reference recorded"],
      ]),
      F.text("certificateRef", "Certificate reference", { required: false }),
    ],
    build: (v) => ({ status: v.status, to: v.to, certificateRef: v.certificateRef }),
    summarise: (o: any) =>
      sum(`Status is now “${String(o.status).replace(/_/g, " ")}”.`, "success"),
    sample: () => ({ status: "registered", to: "scheduled" }),
  },
  {
    code: "POE-NITA-031",
    screen: "nita",
    group: "results",
    title: "Record a certificate reference",
    personas: ["admin"],
    purpose:
      "Records a certificate reference only when NITA has officially issued it and a source document is named, and refuses duplicates and bad formats.",
    fields: [
      F.learner({ id: "candidateId", label: "Candidate" }),
      F.text("reference", "Certificate reference"),
      F.date("issuedOn", "Issued on"),
      F.text("issuer", "Issued by"),
      F.text("sourceDocumentId", "Source document number"),
      F.text("pattern", "Reference pattern", {
        required: false,
        help: "A regular expression the reference must match.",
      }),
      F.rows(
        "existing",
        "References already recorded",
        [F.text("reference", "Reference"), F.learner({ id: "candidateId", label: "Candidate" })],
        { required: false },
      ),
    ],
    build: (v) => ({
      candidateId: v.candidateId,
      reference: v.reference,
      issuedOn: v.issuedOn,
      issuer: v.issuer,
      sourceDocumentId: v.sourceDocumentId,
      pattern: v.pattern || undefined,
      existing: (v.existing ?? []).map((e: any) => ({
        reference: e.reference,
        candidateId: e.candidateId,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.recorded,
        `Recorded as ${o.normalised}.`,
        "Not recorded.",
        undefined,
        list("Problems", o.problems),
      ),
    sample: (s) => ({
      candidateId: s.learner,
      reference: "NITA/2026/0001",
      issuedOn: s.today,
      issuer: "NITA",
      sourceDocumentId: "DOC-1",
    }),
  },
  {
    code: "POE-NITA-032",
    screen: "nita",
    group: "results",
    title: "Certificate verification",
    personas: ["admin"],
    purpose:
      "Says whether a certificate has been verified by an authorised method, and when the last check is too old to rely on.",
    fields: [
      F.text("reference", "Certificate reference"),
      F.many("authorisedMethods", "Methods NITA allows", [
        ["issuer_portal_manual", "Issuer portal, by hand"],
        ["issuer_letter", "Letter from issuer"],
        ["issuer_email", "Email from issuer"],
        ["physical_inspection", "Inspecting the original"],
      ]),
      F.num("staleAfterDays", "A check goes out of date after (days)", {
        required: false,
        min: 1,
        initial: 180,
      }),
      F.rows("records", "Checks made", [
        F.pick("method", "Method", [
          ["issuer_portal_manual", "Issuer portal, by hand"],
          ["issuer_letter", "Letter from issuer"],
          ["issuer_email", "Email from issuer"],
          ["physical_inspection", "Inspecting the original"],
        ]),
        F.text("verifiedBy", "Checked by"),
        F.date("verifiedOn", "Checked on"),
        F.text("issuerRefNo", "Issuer’s reply number", { required: false }),
        F.pick("outcome", "Outcome", [
          ["confirmed", "Confirmed"],
          ["not_confirmed", "Not confirmed"],
          ["no_reply", "No reply"],
        ]),
      ]),
    ],
    build: (v, x) => ({
      reference: v.reference,
      authorisedMethods: v.authorisedMethods,
      staleAfterDays: v.staleAfterDays,
      asOf: x.today,
      records: v.records.map((r: any) => ({
        reference: v.reference,
        method: r.method,
        verifiedBy: r.verifiedBy,
        verifiedOn: r.verifiedOn,
        issuerRefNo: r.issuerRefNo,
        outcome: r.outcome,
      })),
    }),
    summarise: (o: any) =>
      sum(
        o.status === "verified"
          ? "Verified."
          : o.status === "stale"
            ? "The last check is out of date."
            : o.status === "not_confirmed"
              ? "The issuer did not confirm it."
              : "Not verified.",
        o.status === "verified" ? "success" : "warning",
        undefined,
        list("Reasons", o.reasons),
      ),
    sample: (s) => ({
      reference: "NITA/2026/0001",
      authorisedMethods: ["issuer_letter"],
      staleAfterDays: 180,
      records: [
        {
          method: "issuer_letter",
          verifiedBy: "Registrar",
          verifiedOn: s.inDays(-10),
          outcome: "confirmed",
        },
      ],
    }),
  },
  {
    code: "POE-NITA-033",
    screen: "nita",
    group: "results",
    title: "Replacement certificate request",
    personas: ["admin"],
    purpose:
      "Lists the documents needed for a replacement certificate for the reason given, says what is missing and which step the request may move to.",
    fields: [
      F.pick("reason", "Reason", [
        ["lost", "Lost"],
        ["stolen", "Stolen"],
        ["damaged", "Damaged"],
        ["name_change", "Change of name"],
        ["error_on_certificate", "Error on the certificate"],
      ]),
      F.text("originalCertificateRef", "Original certificate reference"),
      F.pick("status", "Request status", [
        ["draft", "Draft"],
        ["submitted_for_review", "Submitted for review"],
        ["returned", "Returned"],
        ["ready_to_send", "Ready to send"],
        ["sent_to_issuer", "Sent to issuer"],
      ]),
      F.many(
        "attached",
        "Documents attached",
        [
          ["sworn_statement", "Sworn statement"],
          ["police_abstract", "Police abstract"],
          ["damaged_original", "Damaged original"],
          ["legal_name_change_document", "Legal name-change document"],
          ["original_certificate", "Original certificate"],
          ["evidence_of_correct_details", "Evidence of correct details"],
          ["identity_document", "Identity document"],
          ["fee_receipt", "Fee receipt"],
        ],
        { required: false },
      ),
      F.pick(
        "to",
        "Move to",
        [
          ["submitted_for_review", "Submitted for review"],
          ["returned", "Returned"],
          ["ready_to_send", "Ready to send"],
          ["sent_to_issuer", "Sent to issuer"],
          ["issuer_acknowledged", "Issuer acknowledged"],
        ],
        { required: false },
      ),
      F.text("issuerAckRef", "Issuer’s acknowledgement reference", { required: false }),
    ],
    build: (v) => ({
      reason: v.reason,
      originalCertificateRef: v.originalCertificateRef,
      status: v.status,
      attached: v.attached ?? [],
      to: v.to || undefined,
      issuerAckRef: v.issuerAckRef || undefined,
    }),
    summarise: (o: any) =>
      yesNo(
        o.complete,
        "The request has every document.",
        "Documents are missing.",
        o.mayMoveTo.length ? [["May move to", o.mayMoveTo.join(", ")]] : undefined,
        [...(list("Missing", o.missing) ?? []), ...(list("Problems", o.problems) ?? [])],
      ),
    sample: () => ({
      reason: "lost",
      originalCertificateRef: "NITA/2020/0099",
      status: "draft",
      attached: ["sworn_statement", "identity_document"],
    }),
  },
  {
    code: "POE-NITA-039",
    screen: "nita",
    group: "results",
    title: "Manual steps when no link to NITA exists",
    personas: ["coordinator", "admin"],
    purpose:
      "Tracks the manual steps between the college and NITA: what is next, what is overdue, what is blocked and which steps were ticked with no proof.",
    fields: [
      F.rows("steps", "Steps", [
        F.text("label", "Step"),
        F.staff({ id: "ownerId", label: "Who" }),
        F.date("dueOn", "Due on"),
        F.yes("done", "Done"),
        F.text("evidenceRef", "Proof (receipt or letter number)", { required: false }),
        F.num("waitsFor", "Waits for step number", { required: false, min: 1, max: 99 }),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.today,
      steps: v.steps.map((s: any, i: number) => ({
        id: `ST-${i + 1}`,
        label: s.label,
        ownerId: s.ownerId,
        dueOn: s.dueOn,
        done: !!s.done,
        evidenceRef: s.evidenceRef,
        dependsOn: s.waitsFor ? [`ST-${s.waitsFor}`] : [],
      })),
    }),
    summarise: (o: any, v) => {
      const lbl = (id: string) => v.steps?.[Number(id.replace("ST-", "")) - 1]?.label ?? id;
      return sum(`${o.progressPct}% done.`, o.overdue.length ? "warning" : "neutral", undefined, [
        ...(list("Next", o.next.map(lbl)) ?? []),
        ...(list("Overdue", o.overdue.map(lbl)) ?? []),
        ...(list(
          "Blocked",
          o.blocked.map((b: any) => `${lbl(b.id)} waits for ${b.waitingFor.map(lbl).join(", ")}`),
        ) ?? []),
        ...(list("Done with no proof", o.doneWithoutEvidence.map(lbl)) ?? []),
      ]);
    },
    sample: (s) => ({
      steps: [
        {
          label: "Send the candidate list",
          ownerId: s.coordinator,
          dueOn: s.inDays(7),
          done: false,
        },
      ],
    }),
  },
];
