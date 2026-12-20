import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Batch F11 (third part): CDACC assessment support. One screen, four groups: set up the body, prepare, record and report.
 * Wherever the portfolio already holds the facts (criteria, evidence, decisions, the learner's registration number) the
 * screen reads them, so the person only types what the system cannot know. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const slug = (t: string) =>
  t
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const unitCodeOf = (x: X, unitId: string) => {
  try {
    return x.unit(unitId).code;
  } catch {
    return unitId;
  }
};

export const SPECS_E3: Feature[] = [
  /* ------------------------------------------------------------ set up */
  {
    code: "POE-CDACC-001",
    screen: "cdacc",
    group: "setup",
    title: "CDACC assessment-body profile",
    personas: ["admin", "coordinator"],
    purpose:
      "Sets out which CDACC standards, editions and outcome words this college works to, and refuses any claim of approval that has not been verified.",
    fields: [
      F.text("bodyId", "Awarding body code", { initial: "CDACC" }),
      F.text("displayName", "Name shown to users", { initial: "CDACC" }),
      F.text("outcomeVocabularyId", "Outcome words in use"),
      F.rows("sources", "Standards this profile follows", [
        F.text("ref", "Standard reference"),
        F.text("edition", "Edition"),
      ]),
      F.text("verifiedBy", "Verified by", {
        required: false,
        help: "Name of the person who checked this against the body’s own documents.",
      }),
      F.lines("publicClaims", "Claims you make in public", {
        required: false,
        help: "For example “aligned to CDACC standards”. Claims need verification.",
      }),
      F.yes("integrationDeclared", "An integration with the body is claimed"),
      F.text("approvedIntegrationId", "Approved integration reference", { required: false }),
    ],
    build: (v) => ({
      profile: {
        bodyId: v.bodyId,
        displayName: v.displayName,
        outcomeVocabularyId: v.outcomeVocabularyId,
        sources: v.sources.map((s: any) => ({ ref: s.ref, edition: s.edition })),
        verifiedBy: v.verifiedBy,
        publicClaims: v.publicClaims ?? [],
        integrationDeclared: !!v.integrationDeclared,
        approvedIntegrationId: v.approvedIntegrationId,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Profile is ${o.status}.`,
        "The profile needs changes.",
        undefined,
        list("To fix", o.problems),
      ),
    sample: () => ({
      bodyId: "CDACC",
      displayName: "CDACC",
      outcomeVocabularyId: "cdacc-2024",
      sources: [{ ref: "CDACC Carpentry Level 5", edition: "2024" }],
      verifiedBy: "J. Kamau",
      publicClaims: [],
    }),
  },
  {
    code: "POE-CDACC-004",
    screen: "cdacc",
    group: "setup",
    title: "Import units from a spreadsheet",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks a pasted spreadsheet of unit codes, titles, versions and sources line by line before anything is imported, and names every bad line.",
    fields: [
      F.area("csv", "Spreadsheet contents", {
        help: "Paste rows with this header line: unit_code, unit_title, qualification_code, version, source_reference",
      }),
      F.lines("knownQualificationCodes", "Qualification codes you accept", { required: false }),
    ],
    build: (v) => ({ csv: v.csv, knownQualificationCodes: v.knownQualificationCodes }),
    summarise: (o: any) =>
      yesNo(
        !o.errors.length,
        `${n(o.units.length, "unit")} read with no errors.`,
        `${n(o.errors.length, "line")} with errors.`,
        undefined,
        list(
          "Errors",
          o.errors.map((e: any) => `Line ${e.line}: ${e.message}`),
        ),
      ),
    sample: () => ({
      csv: "unit_code,unit_title,qualification_code,version,source_reference\nCARP/CU/01,Plan work,CARP5,1.0,CDACC 2024\n",
    }),
  },
  {
    code: "POE-CDACC-005",
    screen: "cdacc",
    group: "setup",
    title: "Where each imported standard came from",
    personas: ["admin", "coordinator"],
    purpose:
      "Lists the imports of each standard, shows which version is newest and flags imports missing a source or fingerprint.",
    fields: [
      F.rows("imports", "Imports", [
        F.text("standardCode", "Standard"),
        F.text("version", "Version"),
        F.text("source", "Where it came from"),
        F.text("sha256", "File fingerprint"),
        F.date("importedAt", "Imported on"),
      ]),
    ],
    build: (v, x) => ({
      imports: v.imports.map((r: any, i: number) => ({
        importId: `IMP-${i + 1}`,
        standardCode: r.standardCode,
        version: r.version,
        sha256: r.sha256,
        source: r.source,
        importedAt: r.importedAt,
        importedBy: x.actorId,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.problems.length,
        "Every import has a source and fingerprint.",
        `${n(o.problems.length, "import")} with a problem.`,
        Object.entries(o.latest).map(
          ([k, val]: any) => [k, `latest is ${val.version}`] as [string, string],
        ),
        list(
          "Problems",
          o.problems.map((p: any) => `${p.importId}: ${p.issue}`),
        ),
      ),
    sample: (s) => ({
      imports: [
        {
          standardCode: "CARP5",
          version: "1.0",
          source: "CDACC website",
          sha256: "a".repeat(64),
          importedAt: s.today,
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-012",
    screen: "cdacc",
    group: "setup",
    title: "Outcome words for results",
    personas: ["coordinator", "admin", "assessor"],
    purpose:
      "Checks the list of outcome words (for example Competent, Not yet competent) and tests that chosen words belong to it.",
    fields: [
      F.text("source", "Where this list comes from"),
      F.rows("terms", "Outcome words", [
        F.text("key", "Short code", {
          help: "Lowercase letters, digits and underscores, starting with a letter.",
        }),
        F.text("label", "Word shown"),
        F.yes("competent", "Counts as competent"),
        F.yes("final", "Is a final outcome"),
      ]),
      F.lines("check", "Codes to test", {
        required: false,
        help: "Codes from your own data that should be on the list.",
      }),
    ],
    build: (v) => ({
      vocabulary: {
        source: v.source,
        terms: v.terms.map((t: any) => ({
          key: t.key,
          label: t.label,
          competent: !!t.competent,
          final: !!t.final,
        })),
      },
      check: (v.check ?? []).map((k: string) => ({ key: k })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The list is sound.",
        "The list needs changes.",
        [["Counts as competent", o.competentKeys.join(", ") || "none"]],
        [
          ...(list("Problems", o.problems) ?? []),
          ...(list("Codes not on the list", o.invalidKeys) ?? []),
        ],
      ),
    sample: () => ({
      source: "CDACC 2024",
      terms: [
        { key: "competent", label: "Competent", competent: true, final: true },
        { key: "not_yet_competent", label: "Not yet competent", competent: false, final: true },
      ],
      check: ["competent"],
    }),
  },
  {
    code: "POE-CDACC-019",
    screen: "cdacc",
    group: "setup",
    title: "Assessment series and candidate reference",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks the assessment series and candidate reference against the patterns the body uses. Patterns not confirmed by the body are flagged.",
    fields: [
      F.text("series", "Assessment series"),
      F.text("candidateRef", "Candidate reference"),
      F.text("seriesPattern", "Series pattern", {
        help: "A regular expression, for example ^\\d{4}-(MAY|NOV)$",
      }),
      F.text("candidatePattern", "Candidate pattern", { help: "A regular expression" }),
      F.yes("verified", "These patterns are confirmed by the body"),
      F.lines("knownSeries", "Series that exist", { required: false }),
    ],
    build: (v) => ({
      series: v.series,
      candidateRef: v.candidateRef,
      config: {
        seriesPattern: v.seriesPattern,
        candidatePattern: v.candidatePattern,
        verified: !!v.verified,
      },
      knownSeries: v.knownSeries,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "Series and candidate reference are valid.",
        "Something does not match.",
        [["Patterns confirmed", o.configVerified ? "Yes" : "No"]],
        list("Problems", o.problems),
      ),
    sample: () => ({
      series: "2026-NOV",
      candidateRef: "C123456",
      seriesPattern: "^\\d{4}-(MAY|NOV)$",
      candidatePattern: "^C\\d{6}$",
      verified: true,
    }),
  },

  /* ------------------------------------------------------------ prepare */
  {
    code: "POE-CDACC-006",
    screen: "cdacc",
    group: "prepare",
    title: "Compiling the PoE during training",
    personas: [...ALL],
    purpose:
      "Compares how much of the portfolio should be covered by today, given the training dates, with how much is covered.",
    fields: [
      F.portfolio(),
      F.date("start", "Training starts"),
      F.date("end", "Training ends"),
      F.num("toleranceDays", "Days of slack", { required: false, min: 0, max: 60, initial: 7 }),
    ],
    build: (v, x) => ({
      plan: {
        start: v.start,
        end: v.end,
        criteriaTotal: portfolioCriteria(x, v.portfolioId).length,
      },
      evidence: x.evidenceOf(v.portfolioId).map((e) => ({
        collectedAt: e.collectedAt,
        criterionIds: e.criterionIds ?? [],
        status: e.status as string,
      })),
      asOf: x.today,
      toleranceDays: v.toleranceDays,
    }),
    summarise: (o: any) =>
      sum(
        `${o.actualCoveragePct}% covered, ${o.expectedCoveragePct}% expected. ${o.status === "behind" ? `Behind by ${o.behindByPct}%.` : o.status === "ahead" ? "Ahead." : "On track."}`,
        o.status === "behind" ? "warning" : "success",
        [["Criteria covered", String(o.criteriaCovered)]],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      start: s.inDays(-60),
      end: s.inDays(60),
      toleranceDays: 7,
    }),
  },
  {
    code: "POE-CDACC-007",
    screen: "cdacc",
    group: "prepare",
    title: "Coverage of performance criteria by unit",
    personas: ["learner", "trainer", "assessor", "coordinator"],
    purpose:
      "For each unit: how many criteria have evidence, how many only have evidence awaiting review, and which mandatory criteria are missing.",
    fields: [
      F.portfolio(),
      F.num("minPerCriterion", "Evidence items wanted per criterion", {
        required: false,
        min: 1,
        max: 10,
        initial: 1,
      }),
    ],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId).map((k) => ({
        id: k.id,
        unitCode: unitCodeOf(x, k.unitId),
        text: k.text,
        mandatory: k.required,
      })),
      evidence: x.evidenceOf(v.portfolioId).map((e) => ({
        id: e.id,
        status: e.status as string,
        criterionIds: e.criterionIds ?? [],
        collectedAt: e.collectedAt,
      })),
      minPerCriterion: v.minPerCriterion,
    }),
    summarise: (o: any) =>
      sum(
        `${o.overallPct}% of criteria covered.`,
        o.mandatoryMissing.length ? "warning" : "success",
        [
          ...o.perUnit.map(
            (u: any) =>
              [
                u.unitCode,
                `${u.covered}/${u.total} covered, ${u.pending} pending, ${u.missing} missing`,
              ] as [string, string],
          ),
          ...(o.next ? [["Next", o.next] as [string, string]] : []),
        ],
        list("Mandatory criteria still missing", o.mandatoryMissing),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, minPerCriterion: 1 }),
  },
  {
    code: "POE-CDACC-008",
    screen: "cdacc",
    group: "prepare",
    title: "Ready for summative assessment?",
    personas: [...ALL],
    purpose:
      "Checks coverage, trainer sign-off, declarations, documents and open returns before a portfolio goes to summative assessment. Blockers stop it; advisories do not.",
    fields: [
      F.portfolio(),
      F.num("coverageThresholdPct", "Coverage needed (%)", { min: 0, max: 100, initial: 100 }),
      F.num("unitsDecidedByTrainer", "Units the trainer has signed off", { min: 0, max: 99 }),
      F.yes("declarationsSigned", "Declarations are signed"),
      F.num("documentsRequired", "Documents required", { min: 0, max: 99 }),
      F.num("documentsVerified", "Documents verified", { min: 0, max: 99 }),
      F.num("openReturns", "Evidence returned and still open", { min: 0, max: 99 }),
      F.yes("physicalEvidenceHeld", "Physical evidence is held and logged"),
      F.yes("indexGenerated", "The evidence index has been made"),
    ],
    build: (v, x) => {
      const crit = portfolioCriteria(x, v.portfolioId);
      const covered = new Set(
        x
          .evidenceOf(v.portfolioId)
          .filter((e) => !["withdrawn", "rejected"].includes(e.status as string))
          .flatMap((e) => e.criterionIds ?? []),
      );
      const p = x.portfolio(v.portfolioId);
      return {
        coveragePct: crit.length
          ? Math.round((crit.filter((k) => covered.has(k.id)).length / crit.length) * 100)
          : 0,
        coverageThresholdPct: v.coverageThresholdPct,
        unitsDecidedByTrainer: v.unitsDecidedByTrainer,
        unitsTotal: p.unitIds?.length ?? 0,
        declarationsSigned: !!v.declarationsSigned,
        documentation: { required: v.documentsRequired, verified: v.documentsVerified },
        openReturns: v.openReturns,
        physicalEvidenceHeld: !!v.physicalEvidenceHeld,
        indexGenerated: !!v.indexGenerated,
      };
    },
    summarise: (o: any) =>
      yesNo(
        o.ready,
        "Ready for summative assessment.",
        `Not ready. ${n(o.blockers.length, "blocker")}.`,
        undefined,
        [...(list("Blockers", o.blockers) ?? []), ...(list("Advisories", o.advisories) ?? [])],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      coverageThresholdPct: 50,
      unitsDecidedByTrainer: 1,
      declarationsSigned: true,
      documentsRequired: 2,
      documentsVerified: 2,
      openReturns: 0,
      physicalEvidenceHeld: false,
      indexGenerated: true,
    }),
  },
  {
    code: "POE-CDACC-015",
    screen: "cdacc",
    group: "prepare",
    title: "Preparing for the external assessment",
    personas: ["coordinator", "assessor"],
    purpose:
      "Turns a checklist of preparation steps into a timetable: which are done, due soon, overdue or upcoming, and whether the centre is ready.",
    fields: [
      F.date("assessmentDate", "Date of the external assessment"),
      F.rows("items", "Preparation steps", [
        F.text("label", "Step"),
        F.num("dueBeforeDays", "Due this many days before", { min: 0, max: 365 }),
        F.text("owner", "Who is responsible"),
        F.yes("done", "Done"),
        F.yes("mandatory", "Must be done"),
      ]),
    ],
    build: (v, x) => ({
      assessmentDate: v.assessmentDate,
      asOf: x.today,
      items: v.items.map((i: any, k: number) => ({
        id: `STEP-${k + 1}`,
        label: i.label,
        dueBeforeDays: i.dueBeforeDays,
        done: !!i.done,
        owner: i.owner,
        mandatory: !!i.mandatory,
      })),
    }),
    summarise: (o: any, v) =>
      yesNo(
        o.ready,
        "The centre is ready.",
        "Not ready yet.",
        [["Days to assessment", String(o.daysToAssessment)]],
        list(
          "Steps",
          o.items.map(
            (i: any, k: number) =>
              `${v.items?.[k]?.label ?? i.id}: ${i.status.replace(/_/g, " ")} (due ${i.dueOn})`,
          ),
        ),
      ),
    sample: (s) => ({
      assessmentDate: s.inDays(30),
      items: [
        {
          label: "Book the workshop",
          dueBeforeDays: 14,
          owner: "Centre manager",
          done: false,
          mandatory: true,
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-016",
    screen: "cdacc",
    group: "prepare",
    title: "Ready for the external verification visit?",
    personas: ["coordinator", "verifier", "admin"],
    purpose:
      "For each sampled portfolio, checks the decision, internal verification, evidence count, readable files, authenticity statement, corrective actions and appeals.",
    fields: [
      F.date("visitDate", "Date of the visit"),
      F.num("minEvidence", "Least evidence items per portfolio", {
        required: false,
        min: 0,
        max: 99,
        initial: 1,
      }),
      F.rows("sample", "Sampled portfolios", [
        F.portfolio(),
        F.yes("internallyVerified", "Internally verified"),
        F.yes("authenticityStatementSigned", "Authenticity statement signed"),
        F.num("openCorrectiveActions", "Open corrective actions", { min: 0, max: 99, initial: 0 }),
        F.yes("unresolvedAppeal", "An appeal is unresolved"),
      ]),
    ],
    build: (v, x) => ({
      visitDate: v.visitDate,
      minEvidence: v.minEvidence,
      sample: v.sample.map((r: any) => {
        const p = x.portfolio(r.portfolioId);
        const ev = x.evidenceOf(p.id);
        const fin = x.decisions(p.id).filter((d) => d.status === "final");
        return {
          portfolioId: p.id,
          learnerId: p.learnerId,
          decisionRecorded: fin.length > 0,
          decisionOutcome: fin[fin.length - 1]?.outcome,
          internallyVerified: !!r.internallyVerified,
          evidenceCount: ev.length,
          evidenceUnreadable: ev.filter(
            (e) => e.scanVerdict === "infected" || e.scanVerdict === "suspicious",
          ).length,
          authenticityStatementSigned: !!r.authenticityStatementSigned,
          openCorrectiveActions: r.openCorrectiveActions ?? 0,
          unresolvedAppeal: !!r.unresolvedAppeal,
        };
      }),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ready,
        "Every sampled portfolio is ready.",
        `${o.readyCount} of ${o.checklist.length} ready.`,
        o.daysToVisit != null ? [["Days to the visit", String(o.daysToVisit)]] : undefined,
        o.checklist
          .filter((c: any) => !c.ready)
          .map((c: any) => ({ title: c.portfolioId, items: c.blockers })),
      ),
    sample: (s) => ({
      visitDate: s.inDays(20),
      minEvidence: 1,
      sample: [
        {
          portfolioId: s.portfolio,
          internallyVerified: true,
          authenticityStatementSigned: true,
          openCorrectiveActions: 0,
          unresolvedAppeal: false,
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-021",
    screen: "cdacc",
    group: "prepare",
    title: "Required assessment documents",
    personas: ["coordinator", "admin"],
    purpose:
      "Tracks every document the body requires before assessment: received, verified, late or missing, and whether any requirement has no source.",
    fields: [
      F.date("assessmentDate", "Date of the assessment"),
      F.rows("docs", "Documents", [
        F.text("label", "Document"),
        F.num("dueBeforeAssessmentDays", "Due this many days before", { min: 0, max: 365 }),
        F.text("sourceReference", "Where the requirement is written"),
        F.yes("mandatory", "Required"),
        F.yes("received", "Received"),
        F.date("receivedOn", "Received on", { required: false }),
        F.yes("verified", "Checked"),
      ]),
    ],
    build: (v, x) => ({
      assessmentDate: v.assessmentDate,
      asOf: x.today,
      required: v.docs.map((d: any) => ({
        key: slug(d.label),
        label: d.label,
        dueBeforeAssessmentDays: d.dueBeforeAssessmentDays,
        mandatory: !!d.mandatory,
        sourceReference: d.sourceReference,
      })),
      held: v.docs
        .filter((d: any) => d.received)
        .map((d: any) => ({
          key: slug(d.label),
          receivedOn: d.receivedOn || x.today,
          verified: !!d.verified,
        })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.readyForAssessment,
        "All required documents are in order.",
        "Documents are missing or unchecked.",
        undefined,
        [
          ...(list(
            "Documents",
            o.items.map((i: any) => `${i.key}: ${i.status} (due ${i.dueOn})`),
          ) ?? []),
          ...(list("Requirements with no source", o.unsourcedRequirements) ?? []),
        ],
      ),
    sample: (s) => ({
      assessmentDate: s.inDays(30),
      docs: [
        {
          label: "Candidate list",
          dueBeforeAssessmentDays: 14,
          sourceReference: "CDACC guide 3.2",
          mandatory: true,
          received: true,
          receivedOn: s.today,
          verified: true,
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-023",
    screen: "cdacc",
    group: "prepare",
    title: "Corrective actions for evidence gaps",
    personas: ["assessor", "trainer", "coordinator"],
    purpose:
      "Takes each evidence gap found before assessment and checks it has an owner, an action and a date before the assessment itself.",
    fields: [
      F.portfolio(),
      F.date("assessmentDate", "Date of the assessment"),
      F.rows("gaps", "Gaps and what will be done", [
        F.criterion({ dependsOn: "portfolioId" }),
        F.pick("kind", "Kind of gap", [
          ["missing", "No evidence"],
          ["insufficient", "Not enough"],
          ["not_authentic", "Not shown to be authentic"],
          ["not_current", "Out of date"],
        ]),
        F.text("action", "Action", { required: false }),
        F.staff({ id: "ownerId", label: "Who will do it", required: false }),
        F.date("dueOn", "Due on", { required: false }),
      ]),
    ],
    build: (v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      return {
        assessmentDate: v.assessmentDate,
        gaps: v.gaps.map((g: any) => ({
          criterionId: g.criterionId,
          code: code.get(g.criterionId) ?? g.criterionId,
          kind: g.kind,
        })),
        actions: v.gaps
          .filter((g: any) => g.action)
          .map((g: any) => ({
            criterionId: g.criterionId,
            action: g.action,
            ownerId: g.ownerId ?? x.actorId,
            dueOn: g.dueOn ?? v.assessmentDate,
          })),
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.uncovered.length && !o.problems.length,
        "Every gap has a workable action.",
        `${n(o.uncovered.length, "gap")} without an action.`,
        undefined,
        [
          ...(list("No action", o.uncovered) ?? []),
          ...(list("Actions set too late", o.lateActions) ?? []),
          ...(list("Problems", o.problems) ?? []),
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      assessmentDate: s.inDays(30),
      gaps: [
        {
          criterionId: s.criteria[0],
          kind: "missing",
          action: "Record a supervised practical",
          ownerId: s.trainer,
          dueOn: s.inDays(10),
        },
      ],
    }),
  },

  /* ------------------------------------------------------------ record */
  {
    code: "POE-CDACC-010",
    screen: "cdacc",
    group: "record",
    title: "Written paper marks",
    personas: ["assessor", "coordinator", "admin"],
    purpose:
      "Adds up the marks for a written paper, checks them against each question’s maximum and the time allowed, and says pass or fail and whether a second marker is needed.",
    fields: [
      F.text("paperId", "Paper"),
      F.num("maxMarks", "Total marks", { min: 1, max: 1000 }),
      F.num("passMark", "Pass mark", { min: 1, max: 1000 }),
      F.num("durationMin", "Minutes allowed", { min: 1, max: 600 }),
      F.learner(),
      F.when("startedAt", "Started"),
      F.when("submittedAt", "Handed in"),
      F.rows("questions", "Marks per question", [
        F.text("no", "Question"),
        F.num("max", "Out of", { min: 0, max: 1000 }),
        F.num("awarded", "Awarded", { min: 0, max: 1000 }),
      ]),
      F.num("reportedTotal", "Total written on the script", { required: false }),
      F.staff({ id: "secondMarkedBy", label: "Second marker", required: false }),
      F.num("borderlineBand", "Marks either side of the pass mark that count as borderline", {
        required: false,
        min: 0,
        max: 50,
      }),
    ],
    build: (v, x) => ({
      paper: {
        id: v.paperId,
        maxMarks: v.maxMarks,
        passMark: v.passMark,
        durationMin: v.durationMin,
        questions: v.questions.map((q: any) => ({ no: q.no, max: q.max })),
      },
      attempt: {
        candidateId: v.learnerId,
        startedAt: v.startedAt,
        submittedAt: v.submittedAt,
        marks: v.questions.map((q: any) => ({ no: q.no, awarded: q.awarded })),
        reportedTotal: v.reportedTotal,
        markedBy: x.actorId,
        secondMarkedBy: v.secondMarkedBy,
      },
      borderlineBand: v.borderlineBand,
    }),
    summarise: (o: any) =>
      yesNo(
        o.outcome === "pass" && !o.problems.length,
        `Pass with ${o.totalAwarded} marks.`,
        o.outcome === "fail" ? `Fail with ${o.totalAwarded} marks.` : "Needs correction.",
        [
          ["Overtime (minutes)", String(o.overtimeMin)],
          ["Borderline", o.borderline ? "Yes" : "No"],
          ["Second marker needed", o.needsSecondMark ? "Yes" : "No"],
        ],
        list("Problems", o.problems),
      ),
    sample: (s) => ({
      paperId: "P1",
      maxMarks: 20,
      passMark: 10,
      durationMin: 60,
      learnerId: s.learner,
      startedAt: `${s.today}T08:00`,
      submittedAt: `${s.today}T09:00`,
      questions: [
        { no: "1", max: 10, awarded: 6 },
        { no: "2", max: 10, awarded: 7 },
      ],
    }),
  },
  {
    code: "POE-CDACC-011",
    screen: "cdacc",
    group: "record",
    title: "Oral assessment record",
    personas: ["assessor", "coordinator"],
    purpose:
      "Checks an oral assessment: consent to record, who was on the panel, how long it ran, and that every question has an answer and a rating.",
    fields: [
      F.learner(),
      F.date("date", "Date"),
      F.lines("panel", "Panel members"),
      F.staff({ id: "trainerIds", label: "Trainers present", multi: true, required: false }),
      F.yes("consentToRecord", "The candidate agreed to be recorded"),
      F.when("startedAt", "Started"),
      F.when("endedAt", "Ended"),
      F.num("minMinutes", "Shortest allowed (minutes)", { required: false, initial: 10 }),
      F.num("minQuestions", "Fewest questions", { required: false, initial: 3 }),
      F.rows("questions", "Questions", [
        F.text("text", "Question"),
        F.text("response", "Answer given", { required: false }),
        F.pick(
          "rating",
          "Rating",
          [
            ["competent", "Competent"],
            ["not_yet", "Not yet"],
          ],
          { required: false },
        ),
      ]),
    ],
    build: (v) => ({
      session: {
        candidateId: v.learnerId,
        date: v.date,
        panel: v.panel,
        trainerIds: v.trainerIds ?? [],
        consentToRecord: !!v.consentToRecord,
        startedAt: v.startedAt,
        endedAt: v.endedAt,
        questions: v.questions.map((q: any, i: number) => ({
          id: `Q${i + 1}`,
          text: q.text,
          response: q.response,
          rating: q.rating,
        })),
      },
      minMinutes: v.minMinutes,
      minQuestions: v.minQuestions,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Valid. ${o.competentCount} competent, ${o.notYetCount} not yet.`,
        "The record needs changes.",
        undefined,
        [
          ...(list("Problems", o.problems) ?? []),
          ...(list("Warnings", o.warnings) ?? []),
          ...(list("Unanswered", o.unanswered) ?? []),
        ],
      ),
    sample: (s) => ({
      learnerId: s.learner,
      date: s.today,
      panel: ["A. Mwangi", "B. Achieng"],
      consentToRecord: true,
      startedAt: `${s.today}T10:00`,
      endedAt: `${s.today}T10:30`,
      minMinutes: 10,
      minQuestions: 1,
      questions: [
        {
          text: "How do you check a joint is square?",
          response: "With a try square and diagonals",
          rating: "competent",
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-013",
    screen: "cdacc",
    group: "record",
    title: "Internal assessor’s report",
    personas: ["assessor"],
    purpose:
      "Builds the internal assessor’s report from decisions per unit, observations and questioning, and checks the declaration is signed.",
    fields: [
      F.rows("units", "Decisions by unit", [
        F.text("unitCode", "Unit code"),
        F.num("learners", "Learners assessed", { min: 0 }),
        F.num("competent", "Competent", { min: 0 }),
        F.num("notYet", "Not yet competent", { min: 0 }),
        F.num("deferred", "Deferred", { min: 0, initial: 0 }),
      ]),
      F.num("observationsRecorded", "Observations recorded", { min: 0 }),
      F.num("questioningRecords", "Questioning records", { min: 0 }),
      F.lines("issuesNoted", "Issues noted", { required: false }),
      F.yes("declarationSigned", "I have signed the declaration"),
    ],
    build: (v, x) => ({
      unitDecisions: v.units.map((u: any) => ({
        unitCode: u.unitCode,
        learners: u.learners,
        competent: u.competent,
        notYet: u.notYet,
        deferred: u.deferred ?? 0,
      })),
      observationsRecorded: v.observationsRecorded,
      questioningRecords: v.questioningRecords,
      issuesNoted: v.issuesNoted ?? [],
      assessorId: x.actorId,
      declarationSigned: !!v.declarationSigned,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Report ready: ${o.report.competentPct}% competent across ${n(o.report.totalLearners, "learner")}.`,
        "The report needs changes.",
        o.report.byUnit.map(
          (u: any) => [u.unitCode, `${u.competentPct}% competent`] as [string, string],
        ),
        list("Problems", o.problems),
      ),
    sample: () => ({
      units: [{ unitCode: "CARP/CU/01", learners: 10, competent: 8, notYet: 2, deferred: 0 }],
      observationsRecorded: 10,
      questioningRecords: 10,
      declarationSigned: true,
    }),
  },
  {
    code: "POE-CDACC-020",
    screen: "cdacc",
    group: "record",
    title: "Assessment timetable and clashes",
    personas: ["coordinator", "admin"],
    purpose:
      "Checks the timetable reference and finds clashes between rooms, examiners and candidates, and sessions outside the assessment window.",
    fields: [
      F.text("reference", "Timetable reference"),
      F.text("issuedBy", "Issued by"),
      F.date("from", "Window opens", { required: false }),
      F.date("to", "Window closes", { required: false }),
      F.rows("sessions", "Sessions", [
        F.text("unitCode", "Unit code"),
        F.when("start", "Starts"),
        F.when("end", "Ends"),
        F.text("venue", "Room or workshop"),
        F.staff({ id: "examinerId", label: "Examiner", required: false }),
        F.learner({ id: "candidateId", label: "Candidate", required: false }),
      ]),
    ],
    build: (v) => ({
      timetable: {
        reference: v.reference,
        issuedBy: v.issuedBy,
        sessions: v.sessions.map((s: any, i: number) => ({
          id: `S${i + 1}`,
          unitCode: s.unitCode,
          start: s.start,
          end: s.end,
          venue: s.venue,
          examinerId: s.examinerId,
        })),
      },
      candidateSessions: v.sessions
        .map((s: any, i: number) =>
          s.candidateId ? { candidateId: s.candidateId, sessionId: `S${i + 1}` } : null,
        )
        .filter(Boolean),
      window: v.from && v.to ? { from: v.from, to: v.to } : undefined,
    }),
    summarise: (o: any) =>
      yesNo(
        o.referenceOk && !o.clashes.length && !o.outsideWindow.length,
        "No clashes.",
        "The timetable has problems.",
        undefined,
        [
          ...(list("Problems", o.problems) ?? []),
          ...(list(
            "Clashes",
            o.clashes.map((c: any) => `${c.kind} clash at ${c.at}: ${c.with.join(", ")}`),
          ) ?? []),
          ...(list("Outside the window", o.outsideWindow) ?? []),
        ],
      ),
    sample: (s) => ({
      reference: "TT-2026-11",
      issuedBy: "CDACC",
      sessions: [
        {
          unitCode: "CARP/CU/01",
          start: `${s.inDays(30)}T08:00`,
          end: `${s.inDays(30)}T10:00`,
          venue: "Workshop 1",
        },
      ],
    }),
  },
  {
    code: "POE-CDACC-025",
    screen: "cdacc",
    group: "record",
    title: "Marked scripts and observation records",
    personas: ["assessor", "verifier", "admin"],
    purpose:
      "Checks that each marked script or observation record has a marker, a date and a scan fingerprint, and is kept for the minimum number of years.",
    fields: [
      F.date("examDate", "Date of the examination"),
      F.num("minRetentionYears", "Years records must be kept", { min: 1, max: 50, initial: 5 }),
      F.rows("records", "Records", [
        F.pick("kind", "Kind", [
          ["script", "Marked script"],
          ["observation", "Observation record"],
        ]),
        F.learner({ id: "candidateId", label: "Candidate" }),
        F.staff({ id: "markerId", label: "Marked by", required: false }),
        F.date("markedOn", "Marked on", { required: false }),
        F.text("scanSha256", "Scan fingerprint", { required: false }),
        F.date("retainUntil", "Keep until", { required: false }),
      ]),
    ],
    build: (v) => ({
      examDate: v.examDate,
      minRetentionYears: v.minRetentionYears,
      records: v.records.map((r: any, i: number) => ({
        id: `REC-${i + 1}`,
        kind: r.kind,
        candidateId: r.candidateId,
        markerId: r.markerId,
        markedOn: r.markedOn,
        scanSha256: r.scanSha256,
        retainUntil: r.retainUntil,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        "Every record is in order.",
        `${n(o.problems.length, "problem")} found.`,
        undefined,
        [
          ...(list(
            "Problems",
            o.problems.map((p: any) => `${p.id}: ${p.issue}`),
          ) ?? []),
          ...(list("Suspect amendments", o.suspectAmendments) ?? []),
        ],
      ),
    sample: (s) => ({
      examDate: s.today,
      minRetentionYears: 5,
      records: [
        {
          kind: "script",
          candidateId: s.learner,
          markerId: s.assessor,
          markedOn: s.today,
          scanSha256: "b".repeat(64),
          retainUntil: s.inDays(2200),
        },
      ],
    }),
  },

  /* ------------------------------------------------------------ report */
  {
    code: "POE-CDACC-017",
    screen: "cdacc",
    group: "report",
    title: "Evidence index for a candidate",
    personas: [...ALL],
    purpose:
      "Makes an evidence index for one candidate, grouped by unit, with each item’s reference, kind and criteria, using the standard version you name.",
    fields: [
      F.portfolio(),
      F.text("profileId", "Body profile", { initial: "CDACC" }),
      F.text("standardVersion", "Standard version"),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const crit = new Map(portfolioCriteria(x, p.id).map((k) => [k.id, k]));
      const items = x
        .evidenceOf(p.id)
        .filter((e) => (e.criterionIds ?? []).some((c) => crit.has(c)))
        .map((e, i) => {
          const first = crit.get((e.criterionIds ?? []).find((c) => crit.has(c))!)!;
          return {
            ref: `E${i + 1}`,
            unitCode: unitCodeOf(x, first.unitId),
            criterionCodes: (e.criterionIds ?? [])
              .map((c) => crit.get(c)?.code)
              .filter(Boolean) as string[],
            kind: e.kind,
          };
        });
      return {
        profileId: v.profileId,
        standardVersion: v.standardVersion,
        candidate: {
          candidateNo: p.registrationNo,
          unitCodes: [...new Set(items.map((i) => i.unitCode))],
        },
        items,
      };
    },
    summarise: (o: any) =>
      sum(
        `Index for ${o.header.candidateNo || "candidate"} (${o.header.standardVersion}).`,
        o.warnings?.length ? "warning" : "success",
        o.sections.flatMap((s: any) =>
          s.rows.map(
            (r: any) => [`${s.unitCode} ${r.ref}`, `${r.kind} · ${r.criteria}`] as [string, string],
          ),
        ),
        list("Warnings", o.warnings),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, profileId: "CDACC", standardVersion: "2024" }),
  },
  {
    code: "POE-CDACC-018",
    screen: "cdacc",
    group: "report",
    title: "Assessment summary report",
    personas: [...ALL],
    purpose:
      "Summarises each unit’s evidence and coverage with a recommendation drawn from final decisions only. Without final decisions, units show as incomplete.",
    fields: [
      F.portfolio(),
      F.yes("generatedFromFinalDecisions", "Use final decisions only", { initial: true }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const crit = portfolioCriteria(x, p.id);
      const ev = x.evidenceOf(p.id);
      const dec = x.decisions(p.id).filter((d) => d.status === "final" && d.criterionId);
      const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
      return {
        candidateRef: p.registrationNo,
        generatedFromFinalDecisions: v.generatedFromFinalDecisions !== false,
        units: x
          .units()
          .filter((u) => ids.has(u.id))
          .map((u) => {
            const mine = crit.filter((k) => k.unitId === u.id);
            const set = new Set(mine.map((k) => k.id));
            const covered = new Set(
              ev
                .filter((e) => !["withdrawn", "rejected"].includes(e.status as string))
                .flatMap((e) => e.criterionIds ?? [])
                .filter((c) => set.has(c)),
            );
            const mineDec = mine.map((k) => dec.filter((d) => d.criterionId === k.id).pop());
            const recommendation =
              mineDec.length && mineDec.every((d) => d && /^competent$/i.test(d.outcome))
                ? "competent"
                : mineDec.some((d) => d && !/^competent$/i.test(d.outcome))
                  ? "not_yet_competent"
                  : "incomplete";
            return {
              unitCode: u.code,
              evidenceItems: ev.filter((e) => (e.criterionIds ?? []).some((c) => set.has(c)))
                .length,
              criteriaCovered: covered.size,
              criteriaTotal: mine.length,
              recommendation,
            };
          }),
      };
    },
    summarise: (o: any) =>
      sum(
        o.statusLine,
        "neutral",
        o.rows.map(
          (r: any) =>
            [r.unitCode, `${r.coveragePct}% covered · ${r.recommendation.replace(/_/g, " ")}`] as [
              string,
              string,
            ],
        ),
        list("Please note", o.disclaimers),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, generatedFromFinalDecisions: true }),
  },
  {
    code: "POE-CDACC-026",
    expect: "refuse",
    screen: "cdacc",
    group: "report",
    title: "Export a candidate evidence pack",
    personas: ["coordinator", "admin"],
    purpose:
      "Prepares a record of an evidence pack leaving the college: who receives it, why, how, what was left out, and the manifest it matches. Nothing is sent.",
    fields: [
      F.portfolio(),
      F.text("manifestSha256", "Manifest fingerprint", {
        help: "From “Manifest of included evidence”. It proves the pack matches the folio.",
      }),
      F.text("name", "Recipient"),
      F.text("organisation", "Organisation"),
      F.text("purpose", "Purpose"),
      F.pick("method", "How it will be handed over", [
        ["manual_handover", "By hand"],
        ["secure_link", "Secure link"],
      ]),
      F.lines("redactions", "Left out of the pack", { required: false }),
    ],
    build: (v, x) => ({
      portfolio: { id: v.portfolioId, state: x.portfolio(v.portfolioId).state as string },
      manifestSha256: v.manifestSha256,
      recipient: { name: v.name, organisation: v.organisation, purpose: v.purpose },
      redactions: v.redactions ?? [],
      method: v.method,
    }),
    summarise: (o: any) =>
      sum(
        "Export recorded.",
        "success",
        [
          ["Recipient", `${o.logEntry.recipient}, ${o.logEntry.organisation}`],
          ["Method", o.logEntry.method.replace(/_/g, " ")],
          ["Pack fingerprint", o.logEntry.packSha256],
        ],
        list("Notes", o.notes),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      manifestSha256: "c".repeat(64),
      name: "External verifier",
      organisation: "CDACC",
      purpose: "Verification visit",
      method: "manual_handover",
    }),
  },
  {
    code: "POE-CDACC-028",
    screen: "cdacc",
    group: "report",
    title: "Manual submission steps",
    personas: ["coordinator", "admin"],
    purpose:
      "When the body offers no electronic link, tracks each manual step to submission and says in plain words whether a submission can be claimed yet.",
    fields: [
      F.yes("submissionConfirmed", "The body has confirmed it received the submission"),
      F.text("reference", "Reference the body gave", { required: false }),
      F.rows("steps", "Steps", [
        F.text("label", "Step"),
        F.staff({ id: "ownerId", label: "Who" }),
        F.yes("done", "Done"),
        F.date("completedOn", "Done on", { required: false }),
        F.text("evidenceRef", "Proof (receipt or letter number)", { required: false }),
      ]),
    ],
    build: (v) => ({
      submissionConfirmed: !!v.submissionConfirmed,
      reference: v.reference,
      steps: v.steps.map((s: any, i: number) => ({
        id: `STEP-${i + 1}`,
        label: s.label,
        ownerId: s.ownerId,
        done: !!s.done,
        completedOn: s.completedOn,
        evidenceRef: s.evidenceRef,
      })),
    }),
    summarise: (o: any) =>
      sum(
        o.wording,
        o.canRecordReference ? "success" : "neutral",
        [["Progress", `${o.progressPct}%`]],
        list("Still to do", o.remaining),
      ),
    sample: (s) => ({
      submissionConfirmed: false,
      steps: [
        { label: "Print the pack", ownerId: s.coordinator, done: true, completedOn: s.today },
        { label: "Deliver to the body", ownerId: s.coordinator, done: false },
      ],
    }),
  },
  {
    code: "POE-CDACC-029",
    screen: "cdacc",
    group: "report",
    title: "Record the body’s submission reference",
    personas: ["coordinator", "admin"],
    purpose:
      "Records a submission reference only when the body has confirmed it. Without confirmation the export stays “not submitted”.",
    fields: [
      F.text("exportLogId", "Export record"),
      F.yes("confirmed", "The body has confirmed it received the pack"),
      F.text("reference", "Reference the body gave", { required: false }),
      F.text("channel", "How it was confirmed (email, letter, portal)", { required: false }),
      F.when("confirmedAt", "Confirmed at", { required: false }),
    ],
    build: (v, x) => ({
      exportLogId: v.exportLogId,
      confirmation: v.confirmed
        ? {
            reference: v.reference,
            confirmedBy: x.actorId,
            confirmedAt: v.confirmedAt,
            channel: v.channel,
          }
        : undefined,
    }),
    summarise: (o: any) =>
      yesNo(
        o.status === "submitted_confirmed",
        `Submitted. Reference ${o.reference}.`,
        "Not submitted. No confirmation has been recorded.",
      ),
    sample: () => ({ exportLogId: "EXP-1", confirmed: false }),
  },
];
