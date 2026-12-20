import { defineService } from "../../core/service";
import { words } from "../../core/validate";
export default defineService<
  {
    feedback: { text: string; criterionIds: string[]; outcomeStated: boolean };
    summative: boolean;
  },
  { ok: boolean; problems: string[]; label: "formative" | "provisional" }
>(
  {
    code: "POE-ASMT-031",
    name: "Support task-level feedback",
    roles: ["trainer", "internal_assessor", "rpl_assessor"],
    covers: ["POE-CONT-004"],
  },
  ({ feedback: f, summative }) => {
    const p: string[] = [];
    if (words(f.text) < 15) p.push("feedback needs at least 15 words");
    if (!f.criterionIds.length) p.push("refer to the criteria the feedback relates to");
    if (!/\b(next|should|could|try|improve|practi[sc]e|review|add|include)\b/i.test(f.text))
      p.push("include a specific next step for the learner");
    if (!summative && f.outcomeStated)
      p.push("formative feedback must not state a competence outcome");
    return { ok: !p.length, problems: p, label: summative ? "provisional" : "formative" };
  },
);
