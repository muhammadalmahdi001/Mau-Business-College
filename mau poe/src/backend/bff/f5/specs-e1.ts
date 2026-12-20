import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature } from "./kit";

/* Batch F11 (first part): checks that used to exist only as a generated JSON tool form. Each one is now a task screen
 * with real questions; the criteria, evidence and decisions come from the stored portfolio, never from typed JSON. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const STAFF = ["trainer", "assessor", "verifier", "coordinator", "admin"] as const;

const label = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const SPECS_E1: Feature[] = [
  {
    code: "POE-MAP-015",
    screen: "curriculum",
    group: "mapping",
    title: "Criteria with no usable evidence",
    personas: [...ALL],
    purpose:
      "Lists the criteria of this portfolio that no usable evidence supports, and says whether nothing is linked or only unusable items are.",
    fields: [
      F.portfolio(),
      F.yes("requiredOnly", "Only criteria that are required", { initial: true }),
    ],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId),
      evidence: x.evidenceOf(v.portfolioId),
      requiredOnly: v.requiredOnly !== false,
    }),
    summarise: (o: any[]) =>
      yesNo(
        o.length === 0,
        "Every criterion checked has usable evidence.",
        `${label(o.length, "criterion", "criteria")} without usable evidence.`,
        o.map(
          (r) =>
            [
              r.code,
              r.reason === "no_evidence" ? "No evidence linked" : "Linked evidence cannot be used",
            ] as [string, string],
        ),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, requiredOnly: true }),
  },
  {
    code: "POE-MAP-016",
    screen: "curriculum",
    group: "mapping",
    title: "Evidence with no valid criterion",
    personas: [...ALL],
    purpose:
      "Finds evidence items in this portfolio that are linked to no criterion, or only to criteria that do not exist.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId),
      evidence: x.evidenceOf(v.portfolioId),
    }),
    summarise: (o: any[], v, x) =>
      yesNo(
        o.length === 0,
        "Every evidence item is linked to a real criterion.",
        `${label(o.length, "evidence item")} need a criterion.`,
        o.map((r) => {
          let title = r.evidenceId;
          try {
            title = x.evidence(r.evidenceId).title || title;
          } catch {
            /* the item was removed since the run: keep the id */
          }
          return [
            title,
            r.problem === "no_mapping"
              ? "Not linked to any criterion"
              : "Linked only to unknown criteria",
          ] as [string, string];
        }),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-MAP-018",
    screen: "curriculum",
    group: "mapping",
    title: "Required units left out",
    personas: [...STAFF],
    purpose:
      "Checks that the portfolio includes every unit of its programme. A unit may be left out only with an approver’s name beside it.",
    fields: [
      F.portfolio(),
      F.rows(
        "waivers",
        "Units approved to be left out",
        [F.unit(), F.text("approvedBy", "Approved by (name or staff number)")],
        { required: false, help: "Leave empty if no unit has been waived." },
      ),
    ],
    build: (v, x) => ({
      requiredUnits: x
        .units()
        .filter((u) => !u.programmeId || u.programmeId === x.portfolio(v.portfolioId).programmeId)
        .map((u) => ({ id: u.id, code: u.code, required: true })),
      portfolioUnitIds: x.portfolio(v.portfolioId).unitIds ?? [],
      waivers: (v.waivers ?? []).map((w: any) => ({ unitId: w.unitId, approvedBy: w.approvedBy })),
    }),
    summarise: (o: any) =>
      yesNo(
        o.ok,
        "No required unit is missing.",
        `${label(o.omitted.length, "required unit")} missing.`,
        (o.waived as string[]).map((u) => [u, "Left out with approval"] as [string, string]),
        o.omitted.length
          ? [{ title: "Missing units", items: o.omitted.map((u: any) => u.code) }]
          : undefined,
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-MAP-022",
    screen: "curriculum",
    group: "mapping",
    title: "Covered is not the same as competent",
    personas: [...ALL],
    purpose:
      "For each criterion: is there evidence, and has a final decision confirmed competence? Shows where evidence exists but nobody has judged it yet.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId),
      evidence: x.evidenceOf(v.portfolioId),
      decisions: x
        .decisions(v.portfolioId)
        .filter((d) => d.criterionId)
        .map((d) => ({
          criterionId: d.criterionId!,
          outcome: d.outcome,
          status: d.status,
        })),
    }),
    summarise: (o: any[], v, x) => {
      const code = new Map(portfolioCriteria(x, v.portfolioId).map((k) => [k.id, k.code]));
      const words: Record<string, string> = {
        verified_competent: "Evidence and a competent decision",
        verified_not_yet_competent: "Decided not yet competent",
        verified_without_coverage: "Decision recorded but no evidence is linked",
        covered_unverified: "Evidence linked, not yet judged",
        no_coverage: "No evidence yet",
      };
      const n = (s: string) => o.filter((r) => r.state === s).length;
      return sum(
        `${n("verified_competent")} of ${o.length} criteria are verified competent.`,
        n("verified_without_coverage") ? "warning" : "neutral",
        o.map(
          (r) =>
            [code.get(r.criterionId) ?? r.criterionId, words[r.state] ?? r.state] as [
              string,
              string,
            ],
        ),
      );
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-SUB-003",
    screen: "tracking",
    group: "readiness",
    title: "Criteria still unmapped before submission",
    personas: ["learner", "trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Before you submit: which required criteria still have no live evidence, which optional ones have none, and which rely only on drafts or withdrawn items.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      criteria: portfolioCriteria(x, v.portfolioId).map((k) => ({
        id: k.id,
        code: k.code,
        required: k.required,
      })),
      evidence: x
        .evidenceOf(v.portfolioId)
        .map((e) => ({ id: e.id, status: e.status as string, criterionIds: e.criterionIds ?? [] })),
    }),
    summarise: (o: any) =>
      yesNo(
        !o.blocking,
        "Nothing required is unmapped. This portfolio can go forward.",
        `${label(o.unmappedRequired.length, "required criterion", "required criteria")} still unmapped. Submission is blocked.`,
        undefined,
        [
          { title: "Required, no evidence", items: o.unmappedRequired },
          { title: "Optional, no evidence", items: o.unmappedOptional },
          { title: "Only drafts or withdrawn items", items: o.mappedOnlyToInactive },
        ].filter((l) => l.items.length),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
];
