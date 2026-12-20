import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature } from "./kit";

/* Batch F11 (second part): progress tracking, folio, evidence quality, reflection, identity, workplace, RPL, results and
 * appeals checks. Each used to be a generated form that asked for JSON. Here the form asks plain questions and the
 * rest (criteria, evidence, hashes, decisions) is read from the stored portfolio. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const STAFF = ["trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const CO = ["coordinator", "admin"] as const;
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const pairs = (o: Record<string, number>): Array<[string, string]> =>
  Object.entries(o).map(([k, v]) => [k.replace(/_/g, " "), String(v)]);

export const SPECS_E2: Feature[] = [
  /* ---------------------------------------------------------------- continuous assessment */
  {
    code: "POE-CONT-002",
    screen: "tracking",
    group: "readiness",
    title: "Coverage compared with the plan",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Week by week, how much of the portfolio is covered against how much was expected, and whether the learner is ahead, on track or behind.",
    fields: [
      F.portfolio(),
      F.date("startDate", "Training started"),
      F.date("dueDate", "Portfolio due", { required: false }),
      F.rows(
        "expected",
        "Expected coverage",
        [
          F.num("week", "Week", { min: 1, max: 104 }),
          F.num("pct", "Percent covered", { min: 0, max: 100 }),
        ],
        {
          required: false,
          help: "Leave empty to expect an even pace to the due date.",
        },
      ),
    ],
    build: (v) => ({
      portfolioId: v.portfolioId,
      startDate: v.startDate,
      dueDate: v.dueDate,
      expected: v.expected?.length
        ? v.expected.map((r: any) => ({ week: r.week, pct: r.pct }))
        : undefined,
    }),
    summarise: (o: any) =>
      sum(
        `${o.currentPct}% covered. ${o.status === "behind" ? "Behind the plan." : o.status === "ahead" ? "Ahead of the plan." : o.status === "on_track" ? "On track." : "Not enough information to compare."}`,
        o.status === "behind" ? "warning" : "success",
        [
          ["Criteria behind plan", String(o.criteriaBehind)],
          ["Projected full coverage", o.projectedFullCoverage ?? "Cannot be projected yet"],
        ],
        o.weeks?.length
          ? [
              {
                title: "Week by week",
                items: o.weeks.map(
                  (w: any) => `Week ${w.week}: ${w.coveragePct}% (expected ${w.expectedPct}%)`,
                ),
              },
            ]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, startDate: s.inDays(-30), dueDate: s.inDays(60) }),
  },
  {
    code: "POE-CONT-005",
    screen: "tracking",
    group: "readiness",
    title: "Improvement plan for a learner",
    personas: ["trainer", "learner", "assessor", "coordinator", "admin"],
    purpose:
      "Checks that an improvement plan names the criteria it addresses and gives every action what, how, a due date and a measure of success.",
    fields: [
      F.portfolio(),
      F.criteria({ dependsOn: "portfolioId" }),
      F.rows(
        "actions",
        "Actions",
        [
          F.text("what", "What will be done", { help: "At least 4 words, and be specific." }),
          F.text("how", "How", { help: "At least 4 words." }),
          F.date("dueOn", "Due on"),
          F.text("measure", "How we will know it worked"),
        ],
        { help: "At least one action." },
      ),
    ],
    build: (v, x) => ({
      plan: {
        learnerId: x.portfolio(v.portfolioId).learnerId,
        criterionIds: v.criterionIds,
        actions: v.actions.map((a: any) => ({
          what: a.what,
          how: a.how,
          dueOn: a.dueOn,
          measure: a.measure,
        })),
        createdOn: x.today,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The plan is complete.",
        "The plan needs changes.",
        undefined,
        o.problems?.length ? [{ title: "To fix", items: o.problems }] : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      criterionIds: s.criteria.slice(0, 1),
      actions: [
        {
          what: "Practise measuring small parts accurately",
          how: "Supervised workshop session every week",
          dueOn: s.inDays(14),
          measure: "Three readings within tolerance",
        },
      ],
    }),
  },
  {
    code: "POE-CONT-007",
    screen: "tracking",
    group: "readiness",
    title: "Practical tasks still to do",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Lists the practical tasks not yet assessed, how many days remain, and which are overdue.",
    fields: [F.portfolio()],
    build: (v) => ({ portfolioId: v.portfolioId }),
    summarise: (o: any) =>
      sum(
        `${o.completed} of ${o.total} practical tasks done. ${n(o.overdue, "task")} overdue.`,
        o.overdue ? "warning" : "success",
        undefined,
        o.outstanding.length
          ? [
              {
                title: "Still to do",
                items: o.outstanding.map(
                  (t: any) =>
                    `${t.title}${t.dueOn ? ` (due ${t.dueOn}${t.overdue ? ", overdue" : ""})` : ""}`,
                ),
              },
            ]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-CONT-008",
    screen: "tracking",
    group: "readiness",
    title: "Knowledge requirements still open",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Lists the knowledge criteria not yet closed in each unit and the tasks that could close them. Flags any with no task defined.",
    fields: [F.portfolio()],
    build: (v) => ({ portfolioId: v.portfolioId }),
    summarise: (o: any) =>
      sum(
        `${o.outstandingCount} of ${o.knowledgeTotal} knowledge criteria still open.`,
        o.outstandingCount ? "warning" : "success",
        undefined,
        o.units.map((u: any) => ({
          title: u.unitId,
          items: u.outstanding.map(
            (c: any) => `${c.text}${c.noTaskDefined ? " (no task defined)" : ""}`,
          ),
        })),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-CONT-010",
    screen: "tracking",
    group: "readiness",
    title: "Progress summary by unit",
    personas: [...ALL],
    purpose:
      "For each unit of the portfolio: how many criteria are covered, how many tasks are outstanding, and whether the unit is ready for review.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ev = x
        .evidenceOf(p.id)
        .filter((e) => !["withdrawn", "rejected", "superseded"].includes(e.status as string));
      const covered = new Set(ev.flatMap((e) => e.criterionIds ?? []));
      const competent = new Set(
        x
          .decisions(p.id)
          .filter((d) => d.status === "final" && /^competent$/i.test(d.outcome) && d.criterionId)
          .map((d) => d.criterionId!),
      );
      const crit = portfolioCriteria(x, p.id);
      const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
      return {
        units: x
          .units()
          .filter((u) => ids.has(u.id))
          .map((u) => {
            const mine = crit.filter((k) => k.unitId === u.id);
            const tasks = x.tasks(u.id);
            const done = (t: { criterionIds?: string[] }) =>
              !!t.criterionIds?.length && t.criterionIds.every((c) => competent.has(c));
            const prac = tasks.filter((t) => t.kind !== "knowledge");
            const know = tasks.filter((t) => t.kind === "knowledge");
            return {
              id: u.id,
              code: u.code,
              criteriaTotal: mine.length,
              criteriaCovered: mine.filter((k) => covered.has(k.id)).length,
              practicalTasksTotal: prac.length,
              practicalTasksDone: prac.filter(done).length,
              knowledgeItemsTotal: know.length,
              knowledgeItemsDone: know.filter(done).length,
            };
          }),
      };
    },
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "unit")} summarised.`,
        "neutral",
        o.map(
          (u) =>
            [u.code, `${u.coveragePct}% covered · ${u.status.replace(/_/g, " ")}`] as [
              string,
              string,
            ],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-CONT-011",
    screen: "tracking",
    group: "events",
    title: "Evidence added over time",
    personas: [...ALL],
    purpose:
      "Shows how much evidence was added each week or month and how the number of criteria covered has grown.",
    fields: [
      F.portfolio(),
      F.pick(
        "granularity",
        "Group by",
        [
          ["week", "Week"],
          ["month", "Month"],
        ],
        { initial: "month" },
      ),
    ],
    build: (v, x) => ({
      evidence: x.evidenceOf(v.portfolioId).map((e) => ({
        id: e.id,
        collectedAt: e.collectedAt,
        status: e.status as string,
        criterionIds: e.criterionIds ?? [],
      })),
      granularity: v.granularity,
    }),
    summarise: (o: any[]) =>
      sum(
        o.length
          ? `Evidence recorded across ${n(o.length, "period")}.`
          : "No evidence has been added yet.",
        "neutral",
        o.map(
          (r) =>
            [
              r.period,
              `+${r.added} (total ${r.cumulativeItems} items, ${r.cumulativeCriteria} criteria)`,
            ] as [string, string],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, granularity: "month" }),
  },
  {
    code: "POE-CONT-018",
    screen: "tracking",
    group: "readiness",
    title: "Provisional feedback or approved result",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Labels each piece of feedback and each decision as provisional, recorded, approved, corrected or withheld, so nobody reads a draft as a result.",
    fields: [F.portfolio(), F.yes("resultsReleased", "Results have been released to the learner")],
    build: (v) => ({ portfolioId: v.portfolioId, resultsReleased: !!v.resultsReleased }),
    summarise: (o: any) =>
      sum(
        o.items.length ? `${n(o.items.length, "item")} labelled.` : "Nothing to show yet.",
        "neutral",
        [["Notice", o.notice]],
        o.items.length
          ? [
              {
                title: "Items",
                items: o.items.map(
                  (i: any) =>
                    `${i.label.toUpperCase()} ${i.type}${i.outcome ? ` – ${i.outcome}` : ""}: ${i.text}`,
                ),
              },
            ]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, resultsReleased: false }),
  },
  {
    code: "POE-CONT-020",
    screen: "tracking",
    group: "reassess",
    title: "Assessment and reassessment history",
    personas: ["coordinator", "assessor", "trainer", "verifier", "admin", "learner"],
    purpose:
      "Puts assessments, remediation and reassessments for each unit in order, counts attempts and shows how long competence took.",
    fields: [
      F.rows("events", "Events", [
        F.date("at", "Date"),
        F.unit(),
        F.pick("kind", "What happened", [
          ["assessment", "Assessment"],
          ["remediation", "Remediation"],
          ["reassessment", "Reassessment"],
        ]),
        F.pick(
          "outcome",
          "Outcome",
          [
            ["competent", "Competent"],
            ["not_yet_competent", "Not yet competent"],
          ],
          { required: false },
        ),
        F.text("note", "Note", { required: false }),
      ]),
    ],
    build: (v) => ({
      events: v.events.map((e: any) => ({
        at: e.at,
        unitId: e.unitId,
        kind: e.kind,
        outcome: e.outcome,
        note: e.note,
      })),
    }),
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "unit")} in the history.`,
        "neutral",
        o.map(
          (u) =>
            [
              u.unitId,
              `${n(u.attempts, "attempt")} · ${u.currentStatus.replace(/_/g, " ")}${u.daysToCompetence != null ? ` · ${u.daysToCompetence} days to competence` : ""}`,
            ] as [string, string],
        ),
      ),
    sample: (s) => ({
      events: [
        { at: s.inDays(-20), unitId: s.unit, kind: "assessment", outcome: "not_yet_competent" },
        { at: s.inDays(-5), unitId: s.unit, kind: "reassessment", outcome: "competent" },
      ],
    }),
  },

  /* ---------------------------------------------------------------- folio */
  {
    code: "POE-FOL-003",
    screen: "portfolios",
    group: "folio",
    title: "Table of contents",
    personas: [...ALL],
    purpose:
      "Numbers the sections of a portfolio and lists them with page numbers as a table of contents.",
    fields: [
      F.rows("sections", "Sections", [
        F.text("title", "Section title"),
        F.pick("level", "Level", [
          ["1", "Main section"],
          ["2", "Subsection"],
          ["3", "Sub-subsection"],
        ]),
        F.num("page", "Page", { min: 1, max: 2000 }),
      ]),
    ],
    build: (v) => ({
      sections: v.sections.map((s: any) => ({
        title: s.title,
        level: Number(s.level),
        page: s.page,
      })),
    }),
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "entry", "entries")} in the contents.`,
        "success",
        o.map((r) => [`${r.number} ${r.title}`, `page ${r.page}`] as [string, string]),
      ),
    sample: () => ({
      sections: [
        { title: "Introduction", level: "1", page: 1 },
        { title: "Evidence", level: "1", page: 3 },
        { title: "Photographs", level: "2", page: 4 },
      ],
    }),
  },
  {
    code: "POE-FOL-004",
    screen: "portfolios",
    group: "folio",
    title: "Folio sheet for a unit",
    personas: [...ALL],
    purpose:
      "Makes a sheet listing the evidence for one unit with its criteria and status, ready to place at the front of that part of the folio.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.num("folio", "Folio number", { min: 1, max: 99, initial: 1 }),
    ],
    build: (v, x) => {
      const crit = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k]));
      const mine = x
        .evidenceOf(v.portfolioId)
        .filter((e) => (e.criterionIds ?? []).some((c) => crit.get(c)?.unitId === v.unitId));
      return {
        unitCode: x.unit(v.unitId).code,
        folio: v.folio,
        evidence: mine.map((e) => ({
          evidenceId: e.id,
          title: e.title,
          criterionCodes: (e.criterionIds ?? [])
            .filter((c) => crit.get(c)?.unitId === v.unitId)
            .map((c) => crit.get(c)!.code),
          status: e.status as string,
        })),
      };
    },
    summarise: (o: any) =>
      sum(
        o.header,
        "neutral",
        o.rows.map((r: any) => [r.title, `${r.criteria} · ${r.status}`] as [string, string]),
        o.criteriaCovered.length
          ? [{ title: "Criteria covered", items: o.criteriaCovered }]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, unitId: s.unit, folio: 1 }),
  },
  {
    code: "POE-FOL-005",
    screen: "portfolios",
    group: "folio",
    title: "Unit sections of the portfolio",
    personas: [...ALL],
    purpose:
      "Builds one section per unit with its evidence and says which required criteria in each unit still have nothing.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
      return {
        units: x
          .units()
          .filter((u) => ids.has(u.id))
          .map((u) => ({ id: u.id, code: u.code, title: u.title })),
        criteria: portfolioCriteria(x, p.id).map((k) => ({
          id: k.id,
          unitId: k.unitId,
          code: k.code,
          required: k.required,
        })),
        evidence: x.evidenceOf(p.id).map((e) => ({
          id: e.id,
          title: e.title,
          criterionIds: e.criterionIds ?? [],
          status: e.status as string,
        })),
      };
    },
    summarise: (o: any[]) =>
      yesNo(
        o.every((u) => u.complete),
        "Every unit section is complete.",
        `${n(o.filter((u) => !u.complete).length, "unit section")} incomplete.`,
        o.map(
          (u) =>
            [u.heading, u.complete ? "Complete" : `Missing ${u.uncoveredRequired.join(", ")}`] as [
              string,
              string,
            ],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-FOL-016",
    screen: "portfolios",
    group: "folio",
    title: "Missing mandatory sections",
    personas: [...ALL],
    purpose:
      "Compares the sections a portfolio must have with those it has, and lists sections that are absent or have no content.",
    fields: [
      F.rows("sections", "Required sections", [
        F.text("title", "Section title"),
        F.yes("present", "Section exists"),
        F.num("blocks", "Content blocks", { min: 0, max: 500, initial: 0 }),
      ]),
    ],
    build: (v) => {
      const key = (t: string) =>
        t
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-");
      return {
        required: v.sections.map((s: any) => ({ key: key(s.title), title: s.title })),
        present: v.sections
          .filter((s: any) => s.present)
          .map((s: any) => ({ key: key(s.title), blocks: s.blocks ?? 0 })),
      };
    },
    summarise: (o: any) =>
      yesNo(
        o.complete,
        "All mandatory sections are there.",
        "Some sections are missing or empty.",
        undefined,
        [
          { title: "Missing", items: o.missing },
          { title: "Empty", items: o.empty },
        ].filter((l) => l.items.length),
      ),
    sample: () => ({
      sections: [
        { title: "Cover page", present: true, blocks: 2 },
        { title: "Declaration", present: false, blocks: 0 },
      ],
    }),
  },
  {
    code: "POE-FOL-017",
    screen: "portfolios",
    group: "folio",
    title: "Broken evidence references",
    personas: [...ALL],
    purpose:
      "Finds places in the folio that point to evidence which no longer exists or has been withdrawn.",
    fields: [
      F.portfolio(),
      F.rows(
        "references",
        "References in the folio",
        [F.text("from", "Where it appears (section or page)"), F.evidence()],
        { help: "Pick the evidence each reference points to." },
      ),
    ],
    build: (v, x) => {
      const all = x.evidenceOf(v.portfolioId);
      return {
        references: v.references.map((r: any) => ({ from: r.from, evidenceId: r.evidenceId })),
        existingEvidenceIds: all.map((e) => e.id),
        withdrawnIds: all.filter((e) => e.status === "withdrawn").map((e) => e.id),
      };
    },
    summarise: (o: any[]) =>
      yesNo(
        o.length === 0,
        "Every reference points to live evidence.",
        `${n(o.length, "reference")} broken.`,
        o.map(
          (r) =>
            [
              r.from,
              r.problem === "withdrawn" ? "Evidence was withdrawn" : "Evidence not found",
            ] as [string, string],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      references: [{ from: "Section 2", evidenceId: s.evidence }],
    }),
  },
  {
    code: "POE-FOL-020",
    screen: "portfolios",
    group: "folio",
    title: "Manifest of included evidence",
    personas: [...STAFF],
    purpose:
      "Lists every evidence item in the assembled folio with its fingerprint and folio reference, sealed with one overall fingerprint.",
    fields: [
      F.portfolio(),
      F.num("assemblyVersion", "Assembly version", { min: 1, max: 999, initial: 1 }),
    ],
    build: (v, x) => ({
      portfolioId: v.portfolioId,
      assemblyVersion: v.assemblyVersion,
      items: x
        .evidenceOf(v.portfolioId)
        .filter((e) => !["withdrawn", "rejected"].includes(e.status as string))
        .map((e, i) => ({
          evidenceId: e.id,
          sha256: e.sha256,
          versionNo: e.version ?? 1,
          folioRef: `F${i + 1}`,
        })),
    }),
    summarise: (o: any) =>
      sum(
        `Manifest of ${n(o.manifest.items.length, "item")} sealed.`,
        "success",
        [
          ["Overall fingerprint", o.manifestSha256],
          ["Generated", o.manifest.generatedAt],
        ],
        undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, assemblyVersion: 1 }),
  },

  /* ---------------------------------------------------------------- evidence quality */
  {
    code: "POE-QUAL-019",
    screen: "quality",
    group: "authenticity",
    title: "Has this file been altered?",
    personas: ["assessor", "verifier", "coordinator", "admin", "trainer"],
    purpose:
      "Compares the fingerprint recorded when the file arrived with the fingerprint of the file now. A mismatch is a flag for people to look at, never a finding of misconduct.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.text("currentSha256", "Fingerprint of the file now", {
        required: false,
        help: "Leave empty to use the fingerprint the system has just computed from the stored file.",
      }),
      F.num("metadataEdits", "Edits to the file’s details", { required: false, min: 0, max: 99 }),
      F.num("timestampAnomalies", "Odd dates on the file", { required: false, min: 0, max: 99 }),
    ],
    build: (v, x) => {
      const e = x.evidence(v.evidenceId);
      return {
        storedSha256: e.sha256,
        currentSha256: v.currentSha256 || e.sha256,
        metadataEdits: v.metadataEdits ?? 0,
        timestampAnomalies: v.timestampAnomalies ?? 0,
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.flagged,
        "No sign of alteration.",
        "Flagged for a person to look at. This is not a finding of misconduct.",
        [["Suggested next step", String(o.recommendedAction).replace(/_/g, " ")]],
        o.signals?.length ? [{ title: "Signals", items: o.signals }] : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence }),
  },
  {
    code: "POE-QUAL-024",
    screen: "quality",
    group: "judge",
    title: "Missing, rejected or usable evidence",
    personas: [...ALL],
    purpose:
      "For each criterion: is there no evidence, only rejected evidence, evidence still in progress, or usable evidence?",
    fields: [F.portfolio()],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId),
      evidence: x.evidenceOf(v.portfolioId),
    }),
    summarise: (o: any[], v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      const count = (s: string) => o.filter((r) => r.state === s).length;
      return sum(
        `${count("usable")} of ${o.length} criteria have usable evidence.`,
        count("missing") || count("rejected_only") ? "warning" : "success",
        o.map(
          (r) =>
            [
              code.get(r.criterionId) ?? r.criterionId,
              (
                {
                  missing: "No evidence",
                  rejected_only: "Only rejected evidence",
                  in_progress: "Evidence in progress",
                  usable: "Usable evidence",
                } as Record<string, string>
              )[r.state] ?? r.state,
            ] as [string, string],
        ),
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-QUAL-028",
    screen: "quality",
    group: "judge",
    title: "Evidence quality summary",
    personas: ["assessor", "verifier", "trainer", "coordinator", "admin"],
    purpose:
      "Counts how many evidence items passed the four quality questions (valid, sufficient, current, authentic) and which question fails most.",
    fields: [
      F.portfolio(),
      F.rows("assessments", "Quality checks", [
        F.evidence(),
        F.yes("valid", "Valid"),
        F.yes("sufficient", "Sufficient"),
        F.yes("current", "Current"),
        F.pick("authentic", "Authentic", [
          ["yes", "Yes"],
          ["no", "No"],
          ["unchecked", "Not checked"],
        ]),
      ]),
    ],
    build: (v) => ({
      assessments: v.assessments.map((a: any) => ({
        evidenceId: a.evidenceId,
        valid: !!a.valid,
        sufficient: !!a.sufficient,
        current: !!a.current,
        authentic: a.authentic === "yes" ? true : a.authentic === "no" ? false : null,
      })),
    }),
    summarise: (o: any) =>
      sum(
        `${o.passedAll} of ${o.total} items passed every question.`,
        o.passedAll === o.total ? "success" : "warning",
        [
          ...pairs(o.failedBy).map(([k, c]) => [`Failed “${k}”`, c] as [string, string]),
          ["Authenticity not checked", String(o.authenticityUnchecked)],
        ],
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      assessments: [
        {
          evidenceId: s.evidence,
          valid: true,
          sufficient: true,
          current: true,
          authentic: "unchecked",
        },
      ],
    }),
  },
  {
    code: "POE-QUAL-030",
    screen: "quality",
    group: "judge",
    title: "Automated flags cannot decide competence",
    personas: ["assessor", "verifier", "coordinator", "admin", "trainer"],
    purpose:
      "Before recording an outcome: confirms a person, not an automated flag alone, is deciding.",
    fields: [
      F.pick("decidedByKind", "Who is deciding", [
        ["human", "A person"],
        ["system", "The system"],
        ["ai", "An AI tool"],
      ]),
      F.yes("basedOnAutomatedFlagOnly", "The decision rests only on an automated flag"),
      F.pick("outcome", "Outcome", [
        ["competent", "Competent"],
        ["not_yet_competent", "Not yet competent"],
      ]),
    ],
    build: (v, x) => ({
      decidedBy: x.actorId,
      decidedByKind: v.decidedByKind,
      basedOnAutomatedFlagOnly: !!v.basedOnAutomatedFlagOnly,
      outcome: v.outcome,
    }),
    summarise: () =>
      sum("Allowed. A person has made the decision on evidence, not on a flag alone.", "success"),
    sample: () => ({
      decidedByKind: "human",
      basedOnAutomatedFlagOnly: false,
      outcome: "competent",
    }),
  },

  /* ---------------------------------------------------------------- reflection */
  {
    code: "POE-REF-004",
    screen: "capture",
    group: "describe",
    title: "Link a reflection to criteria",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Checks that each criterion a learner links to an evidence item belongs to the unit, has a reason, and lists criteria the evidence covers that were not linked.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.rows("linkedCriteria", "Criteria you link", [
        F.criterion({ dependsOn: "portfolioId" }),
        F.text("justification", "Why this evidence shows it"),
      ]),
    ],
    build: (v, x) => ({
      reflection: {
        evidenceId: v.evidenceId,
        linkedCriteria: v.linkedCriteria.map((c: any) => ({
          criterionId: c.criterionId,
          justification: c.justification,
        })),
      },
      evidenceCriterionIds: x.evidence(v.evidenceId).criterionIds ?? [],
      unitCriterionIds: portfolioCriteria(x, v.portfolioId).map((k) => k.id),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The links are complete.",
        "Some links need attention.",
        undefined,
        [
          { title: "To fix", items: o.problems ?? [] },
          {
            title: "Evidence covers these but you did not link them",
            items: o.unmappedFromEvidence ?? [],
          },
        ].filter((l) => l.items.length),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      linkedCriteria: [
        { criterionId: s.criteria[0], justification: "The photo shows me measuring the frame" },
      ],
    }),
  },
  {
    code: "POE-REF-006",
    screen: "capture",
    group: "describe",
    title: "Challenges and corrective actions",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Checks that each challenge a learner describes has an action taken and a result, and counts the complete ones.",
    fields: [
      F.rows("challenges", "Challenges", [
        F.text("challenge", "What went wrong", { help: "At least 6 words." }),
        F.text("cause", "Cause", { required: false }),
        F.text("action", "What you did to put it right", { help: "At least 6 words." }),
        F.text("result", "What happened", { help: "At least 4 words." }),
      ]),
    ],
    build: (v) => ({
      challenges: v.challenges.map((c: any) => ({
        challenge: c.challenge,
        cause: c.cause,
        action: c.action,
        result: c.result,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `${n(o.completeCount, "challenge")} complete.`,
        "Some challenges are incomplete.",
        undefined,
        o.problems?.length ? [{ title: "To fix", items: o.problems }] : undefined,
      ),
    sample: () => ({
      challenges: [
        {
          challenge: "The saw blade jammed halfway through the cut",
          cause: "Wrong feed rate",
          action: "I slowed the feed rate and cleared the blade",
          result: "The cut finished cleanly",
        },
      ],
    }),
  },
  {
    code: "POE-REF-008",
    screen: "capture",
    group: "describe",
    title: "Supporting references",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Checks web links, DOIs and ISBNs you attach, tidies them into one form and says why any is rejected.",
    fields: [
      F.rows("references", "References", [
        F.pick("type", "Kind", [
          ["url", "Web link"],
          ["doi", "DOI"],
          ["isbn", "ISBN"],
        ]),
        F.text("value", "Reference"),
      ]),
    ],
    build: (v) => ({
      references: v.references.map((r: any) => ({ type: r.type, value: r.value })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.rejected.length === 0,
        `${n(o.valid.length, "reference")} accepted.`,
        `${n(o.rejected.length, "reference")} rejected.`,
        o.valid.map((r: any) => [r.type, r.normalised] as [string, string]),
        o.rejected.length
          ? [{ title: "Rejected", items: o.rejected.map((r: any) => `${r.value}: ${r.reason}`) }]
          : undefined,
      ),
    sample: () => ({ references: [{ type: "url", value: "https://example.org/safety-guide" }] }),
  },
  {
    code: "POE-REF-012",
    screen: "capture",
    group: "describe",
    title: "AI assistance declaration",
    personas: [...ALL],
    purpose:
      "Checks a learner’s AI disclosure against the assessment’s AI policy and labels the work so assistance is never passed off as practical performance.",
    fields: [
      F.pick("aiPolicy", "AI policy for this task", [
        ["prohibited", "AI not allowed"],
        ["permitted_with_disclosure", "Allowed if disclosed"],
        ["permitted", "Allowed"],
      ]),
      F.pick("kind", "Kind of work", [
        ["reflection", "Reflection"],
        ["practical_record", "Practical record"],
        ["written_work", "Written work"],
      ]),
      F.yes("used", "AI was used"),
      F.text("tool", "Tool used", { required: false }),
      F.text("purpose", "What it was used for", { required: false }),
      F.pick(
        "percentAssisted",
        "How much was assisted",
        [
          ["none", "None"],
          ["minor", "A little"],
          ["substantial", "A lot"],
        ],
        { required: false },
      ),
    ],
    build: (v) => ({
      aiPolicy: v.aiPolicy,
      kind: v.kind,
      disclosure: {
        used: !!v.used,
        tool: v.tool,
        purpose: v.purpose,
        percentAssisted: v.percentAssisted,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Accepted. Label: ${o.label}.`,
        "The declaration does not meet the policy.",
        [["May evidence practical performance", o.mayEvidencePractical ? "Yes" : "No"]],
        o.problems?.length ? [{ title: "To fix", items: o.problems }] : undefined,
      ),
    sample: () => ({
      aiPolicy: "permitted_with_disclosure",
      kind: "reflection",
      used: true,
      tool: "Writing assistant",
      purpose: "Checked spelling",
      percentAssisted: "minor",
    }),
  },

  /* ---------------------------------------------------------------- identity */
  {
    code: "POE-ID-003",
    screen: "portfolios",
    group: "identity",
    title: "Check a candidate number",
    personas: ["coordinator", "admin", "learner"],
    purpose:
      "Tests a candidate or registration number against the awarding body’s pattern and check digit.",
    fields: [
      F.text("candidateNo", "Candidate number"),
      F.text("bodyId", "Awarding body"),
      F.text("pattern", "Pattern the body uses", {
        help: "A regular expression, for example ^[A-Z]{2}\\d{6}$",
      }),
      F.pick(
        "checksum",
        "Check digit",
        [
          ["none", "None"],
          ["luhn", "Luhn"],
        ],
        { initial: "none" },
      ),
      F.yes("verified", "This pattern is confirmed by the awarding body"),
    ],
    build: (v) => ({
      candidateNo: v.candidateNo,
      config: {
        bodyId: v.bodyId,
        pattern: v.pattern,
        checksum: v.checksum,
        verified: !!v.verified,
      },
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        `Valid. Stored as ${o.normalised}.`,
        "Not valid.",
        [["Pattern confirmed", o.configVerified ? "Yes" : "No"]],
        o.problems?.length ? [{ title: "Problems", items: o.problems }] : undefined,
      ),
    sample: () => ({
      candidateNo: "AB123456",
      bodyId: "CDACC",
      pattern: "^[A-Z]{2}\\d{6}$",
      checksum: "none",
      verified: true,
    }),
  },
  {
    code: "POE-ID-006",
    screen: "portfolios",
    group: "identity",
    title: "Check a learner photograph",
    personas: ["learner", "coordinator", "admin"],
    purpose:
      "Tests a photograph’s type, size, shape and age against the photograph rules before it goes on the cover.",
    fields: [
      F.pick("mime", "Picture type", [
        ["image/jpeg", "JPEG"],
        ["image/png", "PNG"],
      ]),
      F.num("widthPx", "Width (pixels)", { min: 1, max: 20000 }),
      F.num("heightPx", "Height (pixels)", { min: 1, max: 20000 }),
      F.num("sizeBytes", "File size (bytes)", { min: 1 }),
      F.date("takenOn", "Taken on"),
      F.many(
        "mimes",
        "Types the rules accept",
        [
          ["image/jpeg", "JPEG"],
          ["image/png", "PNG"],
        ],
        { initial: ["image/jpeg", "image/png"] },
      ),
      F.num("minWidth", "Smallest width", { initial: 300 }),
      F.num("minHeight", "Smallest height", { initial: 400 }),
      F.num("maxBytes", "Largest file (bytes)", { initial: 2000000 }),
      F.num("maxAgeDays", "Oldest photo (days)", { initial: 365 }),
      F.num("aspectMin", "Narrowest shape (width ÷ height)", { initial: 0.6 }),
      F.num("aspectMax", "Widest shape (width ÷ height)", { initial: 1 }),
    ],
    build: (v, x) => ({
      photo: {
        mime: v.mime,
        widthPx: v.widthPx,
        heightPx: v.heightPx,
        sizeBytes: v.sizeBytes,
        takenOn: v.takenOn,
      },
      rules: {
        mimes: v.mimes,
        minWidth: v.minWidth,
        minHeight: v.minHeight,
        maxBytes: v.maxBytes,
        maxAgeDays: v.maxAgeDays,
        aspectMin: v.aspectMin,
        aspectMax: v.aspectMax,
      },
      asOf: x.today,
    }),
    summarise: (o: any) =>
      yesNo(
        o.valid,
        "The photograph meets the rules.",
        "The photograph does not meet the rules.",
        undefined,
        o.problems?.length ? [{ title: "To fix", items: o.problems }] : undefined,
      ),
    sample: (s) => ({
      mime: "image/jpeg",
      widthPx: 600,
      heightPx: 800,
      sizeBytes: 500000,
      takenOn: s.inDays(-10),
      mimes: ["image/jpeg"],
      minWidth: 300,
      minHeight: 400,
      maxBytes: 2000000,
      maxAgeDays: 365,
      aspectMin: 0.6,
      aspectMax: 1,
    }),
  },
  {
    code: "POE-ID-013",
    screen: "portfolios",
    group: "identity",
    title: "Which identity fields may change",
    personas: [...ALL],
    purpose:
      "Lists which of the fields you want to change are protected candidate identifiers that cannot be edited here.",
    fields: [
      F.lines("fields", "Fields you want to change", {
        required: true,
        help: "One per line, for example candidateNo or fullName",
      }),
    ],
    build: (v) => ({ fields: v.fields }),
    summarise: (o: any) =>
      yesNo(
        o.allowed,
        "All of those fields may be changed.",
        "Some of those fields are protected.",
        undefined,
        o.blocked?.length ? [{ title: "Protected", items: o.blocked }] : undefined,
      ),
    sample: () => ({ fields: ["fullName", "candidateNo"] }),
  },

  /* ---------------------------------------------------------------- workplace, VBL, RPL */
  {
    code: "POE-WORK-003",
    screen: "workplace",
    group: "learner",
    title: "Check a placement period",
    personas: ["coordinator", "learner", "trainer", "admin"],
    purpose:
      "Counts the days and weeks of a placement, checks it does not overlap another and meets the minimum length.",
    fields: [
      F.date("start", "Starts"),
      F.date("end", "Ends"),
      F.text("employerId", "Employer"),
      F.staff({ id: "supervisorId", label: "Supervisor" }),
      F.num("minDays", "Minimum days", { required: false, min: 1, max: 730 }),
      F.rows(
        "overlapping",
        "Other placements in the same period",
        [F.date("start", "Starts"), F.date("end", "Ends")],
        { required: false },
      ),
    ],
    build: (v) => ({
      start: v.start,
      end: v.end,
      employerId: v.employerId,
      supervisorId: v.supervisorId,
      minDays: v.minDays,
      overlapping: (v.overlapping ?? []).map((o: any) => ({ start: o.start, end: o.end })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        `Placement of ${n(o.days, "day")} (${o.weeks} weeks) is acceptable.`,
        "The placement needs changes.",
        undefined,
        o.problems?.length ? [{ title: "To fix", items: o.problems }] : undefined,
      ),
    sample: (s) => ({
      start: s.inDays(7),
      end: s.inDays(100),
      employerId: "Kisumu Joinery Ltd",
      supervisorId: s.trainer,
      minDays: 30,
    }),
  },
  {
    code: "POE-VBL-015",
    screen: "vbl",
    group: "competence",
    title: "Simulated or workplace evidence",
    personas: [...ALL],
    purpose:
      "Labels each evidence item as simulated (Virtual Business Lab), workplace or other, and lists criteria that rest on simulation alone.",
    fields: [
      F.portfolio(),
      F.criteria({ required: false, dependsOn: "portfolioId", label: "Only these criteria" }),
    ],
    build: (v, x) => ({ evidence: x.evidenceOf(v.portfolioId), criterionIds: v.criterionIds }),
    summarise: (o: any) =>
      sum(
        `${o.simulated} simulated, ${o.realWorkplace} workplace, ${o.other} other.`,
        o.simulatedOnlyCriteria?.length ? "warning" : "neutral",
        undefined,
        o.simulatedOnlyCriteria?.length
          ? [{ title: "Criteria resting only on simulation", items: o.simulatedOnlyCriteria }]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-RPL-004",
    screen: "rpl",
    group: "candidate",
    title: "Workplace experience and referees",
    personas: ["learner", "assessor", "coordinator", "admin"],
    purpose:
      "Adds up months of workplace experience, finds overlapping jobs and lists referees nobody has confirmed.",
    fields: [
      F.rows("experiences", "Jobs", [
        F.text("employer", "Employer"),
        F.text("role", "Role"),
        F.date("from", "From"),
        F.date("to", "To", { required: false }),
        F.text("refereeName", "Referee"),
        F.text("refereeContact", "Referee contact"),
        F.yes("confirmed", "Referee has confirmed"),
      ]),
    ],
    build: (v, x) => ({
      experiences: v.experiences.map((e: any) => ({
        employer: e.employer,
        role: e.role,
        from: e.from,
        to: e.to,
        referee: { name: e.refereeName, contact: e.refereeContact, confirmed: !!e.confirmed },
      })),
      asOf: x.today,
    }),
    summarise: (o: any) =>
      yesNo(
        !o.problems?.length && !o.overlaps?.length,
        `${o.totalMonths} months of experience.`,
        `${o.totalMonths} months, with points to check.`,
        [["Unconfirmed referees", String(o.unverifiedReferees.length)]],
        [
          { title: "Overlapping jobs", items: o.overlaps.map((x: any) => `${x.a} and ${x.b}`) },
          { title: "Problems", items: o.problems ?? [] },
        ].filter((l) => l.items.length),
      ),
    sample: (s) => ({
      experiences: [
        {
          employer: "Lake Carpenters",
          role: "Assistant carpenter",
          from: s.inDays(-800),
          to: s.inDays(-300),
          refereeName: "J. Otieno",
          refereeContact: "0700000000",
          confirmed: true,
        },
      ],
    }),
  },
  {
    code: "POE-RPL-008",
    screen: "rpl",
    group: "assess",
    title: "Gaps in prior-learning evidence",
    personas: ["assessor", "coordinator", "admin"],
    purpose:
      "Lists criteria with no evidence or only unverified evidence, and suggests an interview, practical challenge or document check for each.",
    fields: [
      F.portfolio(),
      F.evidenceMany({ label: "Evidence already verified", required: false }),
    ],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId),
      evidence: x.evidenceOf(v.portfolioId),
      verifiedEvidenceIds: v.evidenceIds ?? [],
    }),
    summarise: (o: any, v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      const why = new Map(
        o.supplementaryActions.map((a: any) => [a.criterionId, a.suggested.replace(/_/g, " ")]),
      );
      return yesNo(
        o.gaps.length === 0,
        "No gaps found.",
        `${n(o.gaps.length, "gap")} found.`,
        o.gaps.map(
          (g: any) =>
            [
              code.get(g.criterionId) ?? g.code,
              `${g.gapType === "no_evidence" ? "No evidence" : "Unverified only"} – suggest ${why.get(g.criterionId) ?? "review"}`,
            ] as [string, string],
        ),
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-RPL-016",
    screen: "rpl",
    group: "decide",
    title: "RPL eligibility rules",
    personas: ["assessor", "coordinator", "admin"],
    purpose:
      "Tests a candidate against the awarding body’s experience, age, identity and unit rules and lists the units they may claim.",
    fields: [
      F.text("policyRef", "Policy reference"),
      F.num("minWorkExperienceMonths", "Months of experience required", { required: false }),
      F.num("minAgeYears", "Minimum age", { required: false }),
      F.yes("requiresIdentityVerification", "Identity must be verified"),
      F.lines("excludedUnitCodes", "Units that cannot be claimed", { required: false }),
      F.num("workExperienceMonths", "Candidate’s months of experience", { min: 0 }),
      F.num("ageYears", "Candidate’s age", { required: false, min: 0 }),
      F.yes("identityVerified", "Candidate’s identity is verified"),
      F.text("qualificationId", "Qualification applied for"),
      F.lines("unitCodes", "Units applied for"),
    ],
    build: (v) => ({
      rules: {
        minWorkExperienceMonths: v.minWorkExperienceMonths,
        minAgeYears: v.minAgeYears,
        requiresIdentityVerification: !!v.requiresIdentityVerification,
        excludedUnitCodes: v.excludedUnitCodes ?? [],
      },
      candidate: {
        workExperienceMonths: v.workExperienceMonths,
        ageYears: v.ageYears,
        identityVerified: !!v.identityVerified,
      },
      target: { qualificationId: v.qualificationId, unitCodes: v.unitCodes },
      policyRef: v.policyRef,
    }),
    summarise: (o: any) =>
      yesNo(
        o.eligible,
        "The candidate is eligible.",
        "The candidate is not eligible.",
        undefined,
        [
          { title: "Reasons", items: o.reasons ?? [] },
          { title: "Units they may claim", items: o.eligibleUnitCodes ?? [] },
        ].filter((l) => l.items.length),
      ),
    sample: () => ({
      policyRef: "CDACC-RPL-2024",
      minWorkExperienceMonths: 24,
      minAgeYears: 18,
      requiresIdentityVerification: true,
      workExperienceMonths: 36,
      ageYears: 30,
      identityVerified: true,
      qualificationId: "Q1",
      unitCodes: ["U1"],
    }),
  },
  {
    code: "POE-RPL-017",
    screen: "rpl",
    group: "decide",
    title: "External assessment before an RPL outcome",
    personas: ["assessor", "coordinator", "admin", "verifier"],
    purpose:
      "Stops a final RPL outcome being recorded while any unit that needs an external assessment still has none.",
    fields: [
      F.pick("rplOutcome", "Outcome to record", [
        ["competent", "Competent"],
        ["not_yet_competent", "Not yet competent"],
      ]),
      F.rows("units", "Units", [
        F.text("unitCode", "Unit code"),
        F.yes("externalAssessmentRequired", "Needs external assessment"),
        F.yes("externalAssessmentDone", "External assessment done"),
      ]),
    ],
    build: (v) => ({
      rplOutcome: v.rplOutcome,
      units: v.units.map((u: any) => ({
        unitCode: u.unitCode,
        externalAssessmentRequired: !!u.externalAssessmentRequired,
        externalAssessmentDone: !!u.externalAssessmentDone,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.mayRecordFinalOutcome,
        "The final outcome may be recorded.",
        "Not yet. External assessment is outstanding.",
        undefined,
        o.pendingExternal?.length
          ? [{ title: "Waiting for external assessment", items: o.pendingExternal }]
          : undefined,
      ),
    sample: () => ({
      rplOutcome: "competent",
      units: [{ unitCode: "U1", externalAssessmentRequired: true, externalAssessmentDone: false }],
    }),
  },

  /* ---------------------------------------------------------------- results, appeals */
  {
    code: "POE-DEC-016",
    screen: "decisions",
    group: "gradebook",
    title: "May this outcome overwrite the gradebook?",
    personas: ["coordinator", "admin", "assessor"],
    purpose:
      "Tells you whether a portfolio outcome can be written to the official gradebook, must wait, or changes nothing, under your institution’s policy.",
    fields: [
      F.pick("policy", "Which record is official", [
        ["gradebook_authoritative", "The gradebook"],
        ["poe_authoritative", "The portfolio"],
      ]),
      F.yes("hasOfficial", "The gradebook already has a result"),
      F.pick(
        "officialOutcome",
        "Gradebook outcome",
        [
          ["competent", "Competent"],
          ["not_yet_competent", "Not yet competent"],
        ],
        { required: false },
      ),
      F.pick("incomingOutcome", "Portfolio outcome", [
        ["competent", "Competent"],
        ["not_yet_competent", "Not yet competent"],
      ]),
      F.pick("incomingStatus", "Portfolio status", [
        ["recommended", "Recommended"],
        ["final", "Final"],
        ["corrected", "Corrected"],
      ]),
    ],
    build: (v, x) => ({
      official: v.hasOfficial
        ? {
            outcome: v.officialOutcome ?? "competent",
            recordedAt: x.now.toISOString(),
            recordedBy: "gradebook",
          }
        : null,
      incoming: { outcome: v.incomingOutcome, status: v.incomingStatus },
      policy: v.policy,
    }),
    summarise: (o: any) =>
      sum(
        o.action === "write"
          ? "It may be written."
          : o.action === "hold_pending"
            ? "Hold it until it is approved."
            : "Nothing to change.",
        o.action === "write" ? "success" : "warning",
        [["Reason", o.reason]],
      ),
    sample: () => ({
      policy: "gradebook_authoritative",
      hasOfficial: false,
      incomingOutcome: "competent",
      incomingStatus: "final",
    }),
  },
  {
    code: "POE-DEC-020",
    screen: "decisions",
    group: "review",
    title: "Certificate request check",
    personas: ["coordinator", "admin", "assessor", "verifier"],
    purpose:
      "Refuses to issue, print or mark a qualification just because a portfolio is complete. It needs an official award reference.",
    fields: [
      F.pick("request", "What you want to do", [
        ["issue_certificate", "Issue a certificate"],
        ["mark_qualified", "Mark as qualified"],
        ["print_certificate", "Print a certificate"],
      ]),
      F.yes("portfolioComplete", "The portfolio is marked complete"),
      F.text("officialAwardRef", "Official award reference", { required: false }),
    ],
    build: (v) => ({
      request: v.request,
      portfolioComplete: !!v.portfolioComplete,
      officialAwardRef: v.officialAwardRef,
    }),
    summarise: () => sum("Allowed. An official award reference backs this request.", "success"),
    sample: () => ({
      request: "print_certificate",
      portfolioComplete: true,
      officialAwardRef: "AWD-2026-001",
    }),
  },
  {
    code: "POE-APPEAL-004",
    screen: "appeals",
    group: "handling",
    title: "Is the appeal in time?",
    personas: ["coordinator", "admin", "assessor", "learner"],
    purpose:
      "Works out the appeal deadline from the date the decision was told to the learner and says whether it was lodged in time.",
    fields: [
      F.date("decisionNotifiedAt", "Learner told of the decision on"),
      F.date("lodgedAt", "Appeal lodged on"),
      F.num("windowDays", "Days allowed", { min: 1, max: 365, initial: 14 }),
      F.yes("excludeWeekends", "Do not count weekends"),
      F.text("lateReason", "Reason it was late", { required: false }),
    ],
    build: (v) => ({
      decisionNotifiedAt: v.decisionNotifiedAt,
      lodgedAt: v.lodgedAt,
      windowDays: v.windowDays,
      excludeWeekends: !!v.excludeWeekends,
      lateReason: v.lateReason,
    }),
    summarise: (o: any) =>
      yesNo(
        o.withinTime,
        "The appeal is in time.",
        o.lateAccepted
          ? "Late, but the reason is accepted."
          : o.needsDiscretion
            ? "Late. A manager must decide whether to accept it."
            : "Late.",
        [["Deadline", o.deadline]],
      ),
    sample: (s) => ({ decisionNotifiedAt: s.inDays(-5), lodgedAt: s.today, windowDays: 14 }),
  },
];

void CO;
