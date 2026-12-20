import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    vocabulary: {
      id: string;
      bodyId: string;
      version: string;
      outcomes: Array<{ value: string; label: string; competent: boolean; final: boolean }>;
      sourceReference: string;
      verifiedBy?: string;
    };
  },
  { valid: boolean; problems: string[]; status: "unverified" | "verified" }
>(
  {
    code: "POE-ADM-006",
    name: "Configure assessment outcome vocabularies",
    roles: ["qa_officer", "institution_admin"],
  },
  ({ vocabulary: v }) => {
    const p = new Problems();
    p.check(
      v.sourceReference.trim().length > 0,
      "a source reference is required (vocabulary content must come from the awarding body)",
    );
    p.check(v.outcomes.length >= 2, "at least two outcomes");
    p.check(
      v.outcomes.some((o) => o.competent),
      "at least one outcome must denote competence",
    );
    p.check(
      v.outcomes.some((o) => !o.competent),
      "at least one outcome must denote not-yet-competent",
    );
    const seen = new Set<string>();
    for (const o of v.outcomes) {
      p.check(/^[a-z][a-z0-9_]{1,30}$/.test(o.value), `${o.value}: value must be lower_snake_case`);
      p.check(!seen.has(o.value), `duplicate value ${o.value}`);
      seen.add(o.value);
      p.check(o.label.trim().length > 1, `${o.value}: label required`);
    }
    return {
      valid: p.ok,
      problems: p.list,
      status: v.verifiedBy ? ("verified" as const) : ("unverified" as const),
    };
  },
);
