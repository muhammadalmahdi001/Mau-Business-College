import { defineService } from "../../core/service";

export interface ReviewTemplateItem {
  id: string;
  label: string;
  appliesToKinds?: string[];
  critical?: boolean;
}
export interface ReviewAnswer {
  itemId: string;
  answer: "yes" | "no" | "na";
  note?: string;
}
export interface ReviewChecklistOutput {
  applicable: string[];
  outstanding: string[];
  failing: string[];
  criticalFailing: string[];
  problems: string[];
  complete: boolean;
}

/** Instantiates a review checklist for an evidence kind and checks it is answered, with notes wherever the answer is 'no' or 'n/a'. */
export default defineService<
  { template: ReviewTemplateItem[]; evidenceKind: string; answers: ReviewAnswer[] },
  ReviewChecklistOutput
>(
  {
    code: "POE-ASSR-008",
    name: "Support structured review checklists",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "internal_verifier"],
  },
  ({ template, evidenceKind, answers }) => {
    const applicable = template.filter(
      (t) => !t.appliesToKinds || t.appliesToKinds.includes(evidenceKind),
    );
    const byItem = new Map(answers.map((a) => [a.itemId, a]));
    const problems: string[] = [];
    answers
      .filter((a) => !template.some((t) => t.id === a.itemId))
      .forEach((a) => problems.push(`${a.itemId}: not on the checklist`));
    answers
      .filter(
        (a) =>
          template.some((t) => t.id === a.itemId) && !applicable.some((t) => t.id === a.itemId),
      )
      .forEach((a) => problems.push(`${a.itemId}: does not apply to ${evidenceKind} evidence`));
    for (const t of applicable) {
      const a = byItem.get(t.id);
      if (a && a.answer !== "yes" && (a.note ?? "").trim().length < 8)
        problems.push(
          `${t.id}: a '${a.answer === "na" ? "n/a" : "no"}' answer needs a note (8+ characters)`,
        );
      if (a?.answer === "na" && t.critical)
        problems.push(`${t.id}: a critical item cannot be marked n/a`);
    }
    const outstanding = applicable.filter((t) => !byItem.has(t.id)).map((t) => t.id);
    const failing = applicable.filter((t) => byItem.get(t.id)?.answer === "no").map((t) => t.id);
    return {
      applicable: applicable.map((t) => t.id),
      outstanding,
      failing,
      criticalFailing: applicable
        .filter((t) => t.critical && failing.includes(t.id))
        .map((t) => t.id),
      problems,
      complete: outstanding.length === 0 && problems.length === 0,
    };
  },
);
