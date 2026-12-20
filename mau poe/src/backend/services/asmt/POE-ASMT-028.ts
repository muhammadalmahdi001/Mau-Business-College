import { defineService, ensure } from "../../core/service";

export interface ChecklistItem {
  id: string;
  label: string;
  critical: boolean;
  weight?: number;
  met?: boolean;
  note?: string;
}
export interface ProductChecklistOutput {
  complete: boolean;
  unanswered: string[];
  criticalFailures: string[];
  scorePct: number;
  indicative: "meets_checklist" | "does_not_meet_checklist" | "incomplete";
  notesMissing: string[];
}

/** Scores a product checklist: every critical item must be met, weights are respected, and a miss needs an explanatory note. */
export default defineService<
  { items: ChecklistItem[]; thresholdPct: number },
  ProductChecklistOutput
>(
  {
    code: "POE-ASMT-028",
    name: "Support product checklists",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "trainer"],
  },
  ({ items, thresholdPct }) => {
    ensure(items.length > 0, "a checklist needs at least one item");
    ensure(thresholdPct >= 0 && thresholdPct <= 100, "threshold must be between 0 and 100");
    const unanswered = items.filter((i) => i.met === undefined).map((i) => i.id);
    const criticalFailures = items.filter((i) => i.critical && i.met === false).map((i) => i.id);
    const notesMissing = items
      .filter((i) => i.met === false && (i.note ?? "").trim().length < 5)
      .map((i) => i.id);
    const totalW = items.reduce((a, i) => a + (i.weight ?? 1), 0);
    const gotW = items.filter((i) => i.met === true).reduce((a, i) => a + (i.weight ?? 1), 0);
    const scorePct = Math.round((gotW / totalW) * 1000) / 10;
    const complete = unanswered.length === 0;
    const indicative = !complete
      ? "incomplete"
      : criticalFailures.length || scorePct < thresholdPct
        ? "does_not_meet_checklist"
        : "meets_checklist";
    return { complete, unanswered, criticalFailures, scorePct, indicative, notesMissing };
  },
);
