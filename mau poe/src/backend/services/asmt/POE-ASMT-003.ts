import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    context: {
      unitCode: string;
      setting: "workshop" | "classroom" | "workplace" | "simulation" | "online";
      purpose: "formative" | "summative" | "reassessment" | "rpl";
      scenario: string;
      resourcesProvided: string[];
      supervision: "direct" | "indirect" | "remote";
      durationMin: number;
      conditionsFromStandard: string[];
      conditionsMet: string[];
    };
  },
  { valid: boolean; problems: string[]; unmetConditions: string[] }
>(
  {
    code: "POE-ASMT-003",
    name: "Record assessment context",
    roles: ["trainer", "internal_assessor", "rpl_assessor"],
  },
  ({ context: c }) => {
    const p = new Problems();
    p.check(words(c.scenario) >= 10, "describe the scenario in at least 10 words");
    p.check(c.durationMin > 0 && c.durationMin <= 600, "duration 1-600 minutes");
    p.check(c.resourcesProvided.length > 0, "list resources provided");
    if (c.purpose !== "formative")
      p.check(
        c.supervision === "direct",
        "summative, reassessment and RPL assessments require direct supervision",
      );
    if (c.setting === "simulation")
      p.check(c.purpose !== "rpl", "simulation is not accepted for RPL practical evidence");
    const unmet = c.conditionsFromStandard.filter((x) => !c.conditionsMet.includes(x));
    p.check(!unmet.length, `assessment conditions not met: ${unmet.join("; ")}`);
    return { valid: p.ok, problems: p.list, unmetConditions: unmet };
  },
);
