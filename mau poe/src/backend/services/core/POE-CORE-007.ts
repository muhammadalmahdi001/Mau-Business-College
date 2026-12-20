import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    curriculumUnits: Array<{ id: string; required: boolean; elective?: boolean }>;
    chosenUnitIds: string[];
    electiveMin?: number;
    electiveMax?: number;
  },
  {
    valid: boolean;
    problems: string[];
    unknown: string[];
    missingRequired: string[];
    electivesChosen: number;
  }
>(
  {
    code: "POE-CORE-007",
    name: "Associate portfolios with units or modules of competency",
    roles: ["programme_coordinator", "registrar", "trainer"],
  },
  ({ curriculumUnits, chosenUnitIds, electiveMin = 0, electiveMax = Infinity }) => {
    const known = new Set(curriculumUnits.map((u) => u.id));
    const chosen = new Set(chosenUnitIds);
    const p = new Problems();
    const unknown = chosenUnitIds.filter((u) => !known.has(u));
    const missing = curriculumUnits.filter((u) => u.required && !chosen.has(u.id)).map((u) => u.id);
    const el = curriculumUnits.filter((u) => u.elective && chosen.has(u.id)).length;
    p.check(chosen.size === chosenUnitIds.length, "duplicate units selected");
    p.check(!unknown.length, `units not in curriculum: ${unknown.join(", ")}`);
    p.check(!missing.length, `required units missing: ${missing.join(", ")}`);
    p.check(el >= electiveMin, `at least ${electiveMin} elective unit(s) required`);
    p.check(el <= electiveMax, `at most ${electiveMax} elective unit(s) allowed`);
    return {
      valid: p.ok,
      problems: p.list,
      unknown,
      missingRequired: missing,
      electivesChosen: el,
    };
  },
);
