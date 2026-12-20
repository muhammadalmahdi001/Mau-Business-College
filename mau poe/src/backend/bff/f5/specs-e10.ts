import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Batch F11 (tenth part): coverage and completion reports, folio views, tool control, self-approval and appeals
 * reporting. Reports read the stored portfolios, criteria, evidence and decisions; checks that need a person's
 * judgement ask labelled questions. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const STAFF = ["trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const LIVE = (s: string) => !["withdrawn", "rejected", "superseded"].includes(s);

const allPortfolios = (x: X): PortfolioDoc[] =>
  x.c.app.store.list<PortfolioDoc>(C.portfolio).map((r) => r.doc);
const finalCompetent = (d: DecisionDoc) => d.status === "final" && /^competent$/i.test(d.outcome);

/** For one portfolio: units, criteria covered, and units where every criterion has a final competent decision. */
function unitProgress(x: X, p: PortfolioDoc) {
  const crit = portfolioCriteria(x, p.id);
  const covered = new Set(
    x
      .evidenceOf(p.id)
      .filter((e) => LIVE(e.status as string))
      .flatMap((e) => e.criterionIds ?? []),
  );
  const competent = new Set(
    x
      .decisions(p.id)
      .filter(finalCompetent)
      .map((d) => d.criterionId)
      .filter(Boolean) as string[],
  );
  const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
  const units = x.units().filter((u) => ids.has(u.id));
  return {
    unitsTotal: units.length,
    unitsCovered: units.filter((u) => {
      const mine = crit.filter((k) => k.unitId === u.id);
      return mine.length > 0 && mine.every((k) => covered.has(k.id));
    }).length,
    unitsDecidedCompetent: units.filter((u) => {
      const mine = crit.filter((k) => k.unitId === u.id);
      return mine.length > 0 && mine.every((k) => competent.has(k.id));
    }).length,
  };
}

export const SPECS_E10: Feature[] = [
  /* ------------------------------------------------------------------ coverage and completion */
  {
    code: "POE-MAP-024",
    screen: "curriculum",
    group: "mapping",
    title: "Evidence coverage by unit",
    personas: [...ALL],
    purpose:
      "For each unit in the portfolio: how many criteria have usable evidence, how many items there are, and which criteria are still uncovered.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ids = new Set(p.unitIds?.length ? p.unitIds : x.units().map((u) => u.id));
      return {
        units: x.units().filter((u) => ids.has(u.id)),
        criteria: portfolioCriteria(x, p.id),
        evidence: x.evidenceOf(p.id),
      };
    },
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "unit")} checked.`,
        o.some((u) => u.uncovered.length) ? "warning" : "success",
        o.map(
          (u) =>
            [
              u.unitCode,
              `${u.criteriaCovered} of ${u.criteriaTotal} criteria covered, ${n(u.evidenceCount, "evidence item")}`,
            ] as [string, string],
        ),
        o
          .filter((u) => u.uncovered.length)
          .map((u) => ({ title: `${u.unitCode}: still uncovered`, items: u.uncovered })),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-MAP-025",
    screen: "reports",
    group: "breakdowns",
    title: "Competency completion by programme",
    personas: ["coordinator", "verifier", "admin"],
    purpose:
      "For each programme: how many portfolios, the average share of units covered by evidence and judged competent, and how many are fully competent.",
    fields: [F.yes("onlyActive", "Leave out archived and withdrawn portfolios", { initial: true })],
    build: (v, x) => ({
      portfolios: allPortfolios(x)
        .filter((p) => !v.onlyActive || !["archived", "withdrawn"].includes(p.state as string))
        .map((p) => ({ id: p.id, programmeId: p.programmeId, ...unitProgress(x, p) })),
    }),
    summarise: (o: any[]) =>
      sum(
        o.length
          ? `${n(o.length, "programme")} reported.`
          : "There are no portfolios to report on.",
        "neutral",
        o.map(
          (r) =>
            [
              r.programmeId,
              `${r.portfolios} portfolios · ${r.avgCoveredPct}% covered · ${r.avgCompetentPct}% competent · ${r.fullyCompetent} fully competent`,
            ] as [string, string],
        ),
      ),
    sample: () => ({ onlyActive: true }),
  },
  {
    code: "POE-CONT-017",
    screen: "tracking",
    group: "readiness",
    title: "Finishing an activity is not the same as being competent",
    personas: [...ALL],
    purpose:
      "For each criterion: how many learning activities are done and whether an assessor has judged competence. An activity that needs judgement never counts on its own.",
    fields: [
      F.portfolio(),
      F.rows("activities", "Learning activities", [
        F.text("title", "Activity"),
        F.criteria({
          id: "criterionIds",
          label: "Criteria it relates to",
          dependsOn: "portfolioId",
        }),
        F.yes("completed", "Completed"),
        F.yes("requiresAssessorJudgement", "An assessor must judge it"),
      ]),
    ],
    build: (v, x) => ({
      activities: v.activities.map((a: any, i: number) => ({
        id: `ACT-${i + 1}`,
        completed: !!a.completed,
        criterionIds: a.criterionIds ?? [],
        requiresAssessorJudgement: !!a.requiresAssessorJudgement,
      })),
      decisions: x
        .decisions(v.portfolioId)
        .filter((d) => d.criterionId)
        .map((d) => ({ criterionId: d.criterionId!, outcome: d.outcome, status: d.status })),
    }),
    summarise: (o: any[], v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      return sum(
        `${o.filter((r) => r.competent).length} of ${o.length} criteria are judged competent.`,
        "neutral",
        o.map(
          (r) =>
            [
              code.get(r.criterionId) ?? r.criterionId,
              `${n(r.activitiesCompleted, "activity", "activities")} done · ${r.note}`,
            ] as [string, string],
        ),
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      activities: [
        {
          title: "Workshop safety quiz",
          criterionIds: s.criteria.slice(0, 1),
          completed: true,
          requiresAssessorJudgement: true,
        },
      ],
    }),
  },
  {
    code: "POE-SUB-022",
    screen: "tracking",
    group: "readiness",
    title: "Open corrective actions that block submission",
    personas: ["coordinator", "assessor", "verifier", "trainer", "admin"],
    purpose:
      "Lists portfolios held up by unfinished corrective actions, how many are overdue and who raised them, and which portfolios are clear.",
    fields: [
      F.rows("actions", "Actions", [
        F.portfolio(),
        F.text("label", "Action"),
        F.pick("status", "Status", [
          ["open", "Open"],
          ["in_progress", "In progress"],
          ["done", "Done"],
          ["verified_closed", "Closed and checked"],
        ]),
        F.date("dueOn", "Due on"),
        F.pick("source", "Raised by", [
          ["assessor", "An assessor"],
          ["verifier", "A verifier"],
          ["readiness", "A readiness check"],
        ]),
      ]),
    ],
    build: (v, x) => {
      const byPortfolio = new Map<string, any[]>();
      v.actions.forEach((a: any, i: number) => {
        const list = byPortfolio.get(a.portfolioId) ?? [];
        list.push({ id: `ACT-${i + 1}`, status: a.status, dueOn: a.dueOn, source: a.source });
        byPortfolio.set(a.portfolioId, list);
      });
      return {
        asOf: x.today,
        portfolios: [...byPortfolio].map(([id, actions]) => ({
          id,
          learnerId: x.portfolio(id).learnerId,
          actions,
        })),
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.blocking.length,
        "No portfolio is held up.",
        `${n(o.blocking.length, "portfolio")} held up, ${n(o.totalOpen, "action")} open.`,
        [["Portfolios clear", String(o.clearPortfolios.length)]],
        list(
          "Held up",
          o.blocking.map(
            (b: any) =>
              `${b.portfolioId}: ${b.open} open, ${b.overdue} overdue (${b.sources.join(", ")})`,
          ),
        ),
      ),
    sample: (s) => ({
      actions: [
        {
          portfolioId: s.portfolio,
          label: "Collect second evidence",
          status: "open",
          dueOn: s.inDays(-2),
          source: "verifier",
        },
      ],
    }),
  },

  /* ------------------------------------------------------------------ folio views */
  {
    code: "POE-FOL-002",
    screen: "portfolios",
    group: "folio",
    title: "Cover page",
    personas: [...ALL],
    purpose:
      "Builds the lines of a cover page for a chosen reader. Sensitive fields appear only for the people who may see them, and missing required fields are listed.",
    fields: [
      F.pick("audience", "Who will read it", [
        ["learner", "The learner"],
        ["assessor", "An assessor"],
        ["external", "Someone outside the college"],
      ]),
      F.yes("showPhoto", "Show the learner’s photograph"),
      F.rows("fields", "Fields on the page", [
        F.text("label", "Label"),
        F.text("value", "Value", { required: false }),
        F.yes("required", "Required"),
        F.yes("sensitive", "Sensitive"),
      ]),
    ],
    build: (v) => {
      const key = (l: string) =>
        l
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_");
      return {
        audience: v.audience,
        template: {
          showPhoto: !!v.showPhoto,
          fields: v.fields.map((f: any) => ({
            key: key(f.label),
            label: f.label,
            required: !!f.required,
            sensitive: !!f.sensitive,
          })),
        },
        data: Object.fromEntries(v.fields.map((f: any) => [key(f.label), f.value || undefined])),
      };
    },
    summarise: (o: any) =>
      yesNo(
        !o.missing.length,
        "The cover page is complete.",
        "Some required fields are empty.",
        o.lines.map((l: any) => [l.label, l.value] as [string, string]),
        list("Missing", o.missing),
      ),
    sample: () => ({
      audience: "assessor",
      showPhoto: false,
      fields: [
        { label: "Learner name", value: "Amina Otieno", required: true },
        { label: "Registration number", value: "ENG/2026/014", required: true },
      ],
    }),
  },
  {
    code: "POE-FOL-006",
    screen: "portfolios",
    group: "folio",
    title: "Index by criterion",
    personas: [...ALL],
    purpose:
      "Builds an index that lists, for each criterion, the folio references of the evidence that supports it, so a reader can find it quickly.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId).map((k) => ({
        id: k.id,
        code: k.code,
        unitId: k.unitId,
      })),
      folio: x
        .evidenceOf(v.portfolioId)
        .filter((e) => LIVE(e.status as string))
        .map((e, i) => ({
          ref: `F${i + 1}`,
          evidenceId: e.id,
          criterionIds: e.criterionIds ?? [],
        })),
    }),
    summarise: (o: any[]) =>
      sum(
        `${n(o.length, "criterion", "criteria")} indexed.`,
        "neutral",
        o.map(
          (r) =>
            [r.criterionCode, r.refs.length ? r.refs.join(", ") : "no evidence"] as [
              string,
              string,
            ],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-FOL-019",
    screen: "portfolios",
    group: "folio",
    title: "Accessible printable view",
    personas: [...ALL],
    purpose:
      "Makes a clean, printable page with proper headings, a language and table captions, so screen readers and print both work.",
    fields: [
      F.text("title", "Title of the page"),
      F.pick(
        "lang",
        "Language",
        [
          ["en", "English"],
          ["sw", "Kiswahili"],
        ],
        { initial: "en" },
      ),
      F.rows("sections", "Sections", [
        F.text("heading", "Heading"),
        F.area("paragraphs", "Text", {
          required: false,
          help: "Put each paragraph on its own line.",
        }),
      ]),
    ],
    build: (v) => ({
      title: v.title,
      lang: v.lang,
      sections: v.sections.map((s: any) => ({
        heading: s.heading,
        paragraphs: String(s.paragraphs ?? "")
          .split("\n")
          .map((p) => p.trim())
          .filter(Boolean),
      })),
    }),
    summarise: (o: any) =>
      sum(`Printable page ready (${o.bytes} bytes).`, "success", undefined, [
        { title: "Preview of the page code", items: String(o.html).split("\n").slice(0, 8) },
      ]),
    sample: () => ({
      title: "Portfolio summary",
      lang: "en",
      sections: [
        { heading: "About this portfolio", paragraphs: "Prepared for the external verifier." },
      ],
    }),
  },
  {
    code: "POE-FOL-023",
    screen: "portfolios",
    group: "folio",
    title: "Paper portfolio: where is each item?",
    personas: ["learner", "trainer", "assessor", "coordinator", "verifier"],
    purpose:
      "Keeps an index of the paper (physical) parts of a portfolio: binder pages, products, logbooks and original certificates. Overlapping page ranges are refused and page gaps are reported.",
    fields: [
      F.portfolio(),
      F.pick("op", "What do you want to do", [
        ["index", "See the index"],
        ["add", "Add an item"],
        ["remove", "Remove an item"],
      ]),
      F.text("label", "Short name of the item", { required: false, help: "For adding an item." }),
      F.text("description", "Describe it", { required: false, help: "For adding an item." }),
      F.pick(
        "kind",
        "Kind of item",
        [
          ["binder_page", "Pages in a binder"],
          ["product", "A product the learner made"],
          ["logbook", "A logbook"],
          ["certificate_original", "An original certificate"],
          ["other", "Something else"],
        ],
        { required: false },
      ),
      F.text("binderNo", "Binder", { required: false }),
      F.num("pageFrom", "First page", { required: false, min: 1 }),
      F.num("pageTo", "Last page", { required: false, min: 1 }),
      F.text("shelf", "Where it is kept", { required: false }),
      F.text("custodian", "Who looks after it", { required: false }),
      F.criteria({ dependsOn: "portfolioId", required: false, label: "Criteria it supports" }),
      F.text("itemId", "Item to remove", {
        required: false,
        help: "The number shown in the index.",
      }),
      F.text("reason", "Reason for removing it", { required: false }),
    ],
    build: (v) =>
      v.op === "add"
        ? {
            op: "add",
            portfolioId: v.portfolioId,
            label: v.label,
            description: v.description,
            kind: v.kind,
            binderNo: v.binderNo || undefined,
            pageFrom: v.pageFrom,
            pageTo: v.pageTo,
            shelf: v.shelf || undefined,
            criterionIds: v.criterionIds ?? [],
            custodian: v.custodian,
          }
        : v.op === "remove"
          ? { op: "remove", id: v.itemId, reason: v.reason }
          : { op: "index", portfolioId: v.portfolioId },
    summarise: (o: any) => {
      if (o.item) return sum("Item added to the paper index.", "success", [["Number", o.item.id]]);
      if (o.removed) return sum("Item removed from the paper index.", "success");
      const rows: any[] = o.items ?? o.index ?? [];
      return sum(
        `${n(rows.length, "item")} in the paper index.`,
        "neutral",
        rows.map(
          (r: any) =>
            [
              r.label ?? r.id,
              [
                r.binderNo,
                r.pageFrom ? `p${r.pageFrom}${r.pageTo ? `–${r.pageTo}` : ""}` : "",
                r.shelf,
              ]
                .filter(Boolean)
                .join(" ") || r.kind,
            ] as [string, string],
        ),
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, op: "index" }),
  },

  /* ------------------------------------------------------------------ controlled materials and tools */
  {
    code: "POE-ASMT-034",
    screen: "assess",
    group: "records",
    title: "May this assessment material be opened?",
    personas: [...STAFF],
    purpose:
      "Checks whether confidential assessment material may be viewed or downloaded now: its release time, the roles allowed, and whether learners may see it.",
    fields: [
      F.text("id", "Material"),
      F.yes("confidential", "It is confidential"),
      F.when("releaseAt", "Released at", { required: false }),
      F.lines("allowedRoles", "Roles allowed", { help: "For example internal_assessor." }),
      F.yes("learnerRelease", "Learners may see it once released"),
      F.pick("action", "What you want to do", [
        ["view", "View it"],
        ["download", "Download it"],
      ]),
    ],
    build: (v) => ({
      material: {
        id: v.id,
        confidential: !!v.confidential,
        releaseAt: v.releaseAt
          ? v.releaseAt.length === 16
            ? `${v.releaseAt}:00.000Z`
            : v.releaseAt
          : undefined,
        allowedRoles: v.allowedRoles,
        learnerRelease: !!v.learnerRelease,
      },
      action: v.action,
    }),
    summarise: (o: any) =>
      sum("Allowed, and the access is recorded.", "success", [
        ["Recorded at", o.audit.at],
        ["Action", o.audit.action],
      ]),
    sample: () => ({
      id: "MAT-1",
      confidential: true,
      allowedRoles: ["internal_assessor", "internal_verifier", "trainer", "programme_coordinator"],
      action: "view",
    }),
  },
  {
    code: "POE-ASMT-037",
    screen: "assess",
    group: "records",
    title: "May this version of a tool be used?",
    personas: [...STAFF],
    purpose:
      "Checks that a controlled assessment uses only an approved version of a tool. Draft or withdrawn versions are refused.",
    fields: [
      F.text("id", "Tool"),
      F.num("version", "Version", { min: 1, max: 999 }),
      F.pick("status", "Status of that version", [
        ["approved", "Approved"],
        ["draft", "Draft"],
        ["withdrawn", "Withdrawn"],
        ["superseded", "Replaced by a newer version"],
      ]),
      F.pick("workflow", "Where it will be used", [
        ["controlled", "A controlled assessment"],
        ["formative", "Practice (formative)"],
      ]),
    ],
    build: (v) => ({
      tool: { id: v.id, version: v.version, status: v.status },
      workflow: v.workflow,
    }),
    summarise: (o: any) => sum(`Allowed. Use ${o.toolRef}.`, "success"),
    sample: () => ({
      id: "practical-checklist",
      version: 2,
      status: "approved",
      workflow: "controlled",
    }),
  },
  {
    code: "POE-ASSR-022",
    screen: "decisions",
    group: "record",
    title: "Outcome words for this awarding body",
    personas: [...STAFF],
    purpose:
      "Finds the words and meaning of an outcome in the awarding body’s list, and says whether that list has been verified against the body’s own documents.",
    fields: [
      F.text("bodyId", "Awarding body"),
      F.text("version", "Version of the list"),
      F.yes("verified", "The list has been verified"),
      F.text("outcome", "Outcome to look up", { help: "The short code, for example competent." }),
      F.rows("outcomes", "The list", [
        F.text("value", "Short code"),
        F.text("label", "Word shown"),
        F.yes("competent", "Counts as competent"),
      ]),
    ],
    build: (v) => ({
      bodyId: v.bodyId,
      outcome: v.outcome,
      vocab: {
        bodyId: v.bodyId,
        version: v.version,
        verified: !!v.verified,
        outcomes: v.outcomes.map((o: any) => ({
          value: o.value,
          label: o.label,
          competent: !!o.competent,
        })),
      },
    }),
    summarise: (o: any) =>
      sum(
        `“${o.label}” — ${o.competent ? "counts as competent" : "does not count as competent"}.`,
        o.vocabVerified ? "success" : "warning",
        [
          ["List version", o.vocabVersion],
          ["Verified", o.vocabVerified ? "Yes" : "No, treat the wording as provisional"],
        ],
      ),
    sample: () => ({
      bodyId: "CDACC",
      version: "2024",
      verified: true,
      outcome: "competent",
      outcomes: [{ value: "competent", label: "Competent", competent: true }],
    }),
  },
  {
    code: "POE-ASSR-024",
    screen: "decisions",
    group: "record",
    title: "No approving your own work",
    personas: [...STAFF],
    purpose:
      "Checks that the same person is not marking, verifying and approving the same learner’s work, and that nobody reviews a decision they made.",
    fields: [
      F.text("action", "What is being done", { help: "For example record decision or verify." }),
      F.learner(),
      F.staff({ id: "assessorId", label: "Assessor", required: false }),
      F.staff({ id: "verifierId", label: "Verifier", required: false }),
      F.staff({ id: "priorDecisionBy", label: "Who made the earlier decision", required: false }),
    ],
    build: (v) => ({
      action: v.action,
      learnerId: v.learnerId,
      assessorId: v.assessorId || undefined,
      verifierId: v.verifierId || undefined,
      priorDecisionBy: v.priorDecisionBy || undefined,
    }),
    summarise: () => sum("Allowed. Nobody is approving their own work.", "success"),
    sample: (s) => ({
      action: "verify",
      learnerId: s.learner,
      assessorId: s.assessor,
      verifierId: s.verifier,
    }),
  },
  {
    code: "POE-SUB-024",
    screen: "assess",
    group: "submission",
    title: "May this person change the portfolio’s state?",
    personas: ["learner", ...STAFF],
    purpose:
      "Checks whether you may move a portfolio from one state to another, for example from active to submitted. Only the owner may submit.",
    fields: [
      F.pick("from", "It is now", [
        ["draft", "Draft"],
        ["active", "Active"],
        ["submitted", "Submitted"],
        ["under_review", "Under review"],
        ["returned", "Returned"],
        ["verified", "Verified"],
        ["archived", "Archived"],
      ]),
      F.pick("to", "You want it to be", [
        ["active", "Active"],
        ["submitted", "Submitted"],
        ["under_review", "Under review"],
        ["returned", "Returned"],
        ["verified", "Verified"],
        ["archived", "Archived"],
        ["withdrawn", "Withdrawn"],
      ]),
      F.portfolio({ required: false, label: "Portfolio (to check who owns it)" }),
    ],
    build: (v, x) => ({
      from: v.from,
      to: v.to,
      ownerId: v.portfolioId ? x.portfolio(v.portfolioId).learnerId : undefined,
    }),
    summarise: () => sum("Allowed. You may make this change.", "success"),
    sample: (s) => ({ from: "draft", to: "active", portfolioId: s.portfolio }),
  },
  {
    code: "POE-VBL-017",
    screen: "vbl",
    group: "competence",
    title: "Finishing a simulation does not prove competence",
    personas: [...ALL],
    purpose:
      "Shows where a simulated activity stands: submitted, awaiting an assessor, or reviewed. Competence is established only by an assessor’s review.",
    fields: [
      F.text("id", "Simulated activity"),
      F.yes("completed", "The learner completed it"),
      F.yes("requiresDemonstratedCompetence", "It must show competence"),
      F.yes("reviewed", "An assessor has reviewed it"),
      F.pick(
        "outcome",
        "Assessor’s outcome",
        [
          ["competent", "Competent"],
          ["not_yet_competent", "Not yet competent"],
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({
      activity: {
        id: v.id,
        completed: !!v.completed,
        requiresDemonstratedCompetence: !!v.requiresDemonstratedCompetence,
      },
      assessorReview: v.reviewed
        ? { reviewedBy: x.actorId, outcome: v.outcome ?? "competent", at: x.now.toISOString() }
        : undefined,
    }),
    summarise: (o: any) =>
      sum(
        o.competenceEstablished
          ? "Competence is established by the assessor’s review."
          : "Competence is not established yet.",
        o.competenceEstablished ? "success" : "warning",
        [["Evidence status", String(o.evidenceStatus).replace(/_/g, " ")]],
      ),
    sample: () => ({
      id: "SIM-1",
      completed: true,
      requiresDemonstratedCompetence: true,
      reviewed: false,
    }),
  },
  {
    code: "POE-APPEAL-015",
    screen: "appeals",
    group: "handling",
    title: "Appeals audit report",
    personas: ["admin", "verifier"],
    purpose:
      "Totals appeals by outcome, the median time to decide, how many were independently reviewed and in time, and flags any whose original decision was not kept.",
    fields: [
      F.rows("appeals", "Appeals", [
        F.text("programmeId", "Programme"),
        F.date("filedAt", "Filed on"),
        F.date("decidedAt", "Decided on", { required: false }),
        F.pick(
          "outcome",
          "Outcome",
          [
            ["upheld", "Upheld"],
            ["partly_upheld", "Partly upheld"],
            ["not_upheld", "Not upheld"],
          ],
          { required: false },
        ),
        F.yes("reviewerIndependent", "The reviewer was independent"),
        F.yes("deadlineMet", "Decided within the deadline"),
        F.yes("originalDecisionPreserved", "The original decision was kept"),
      ]),
    ],
    build: (v) => ({
      appeals: v.appeals.map((a: any, i: number) => ({
        id: `APL-${i + 1}`,
        programmeId: a.programmeId,
        filedAt: a.filedAt,
        decidedAt: a.decidedAt || undefined,
        outcome: a.outcome || undefined,
        reviewerIndependent: !!a.reviewerIndependent,
        deadlineMet: !!a.deadlineMet,
        originalDecisionPreserved: !!a.originalDecisionPreserved,
      })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.integrityFindings.length,
        `${n(o.decided, "appeal")} decided out of ${o.total}. Median ${o.medianDaysToDecision} days.`,
        "Some appeal records have integrity problems.",
        Object.entries(o.byOutcome).map(
          ([k, c]: any) => [String(k).replace(/_/g, " "), String(c)] as [string, string],
        ),
        list(
          "Problems",
          o.integrityFindings.map((f: any) => `${f.id}: ${f.issue}`),
        ),
      ),
    sample: (s) => ({
      appeals: [
        {
          programmeId: "PRG-1",
          filedAt: s.inDays(-20),
          decidedAt: s.inDays(-8),
          outcome: "not_upheld",
          reviewerIndependent: true,
          deadlineMet: true,
          originalDecisionPreserved: true,
        },
      ],
    }),
  },
];
