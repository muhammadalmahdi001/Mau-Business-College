import { defineService } from "../../core/service";

export interface QualUnit {
  unitId: string;
  code: string;
  type: "core" | "elective" | "common";
  credits?: number;
}
export interface UnitLinkInput {
  qualification: {
    code: string;
    units: QualUnit[];
    minElectives?: number;
    maxElectives?: number;
    creditsRequired?: number;
  };
  selectedUnitIds: string[];
}
export interface UnitLinkOutput {
  valid: boolean;
  problems: string[];
  missingCore: string[];
  unknown: string[];
  electiveCount: number;
  credits: number;
}

/** Checks that a learner's linked competency units satisfy the qualification's core/elective/credit structure. */
export default defineService<UnitLinkInput, UnitLinkOutput>(
  {
    code: "POE-ID-005",
    name: "Link the relevant competency-unit identifiers",
    roles: ["registrar", "programme_coordinator", "institution_admin", "trainer"],
  },
  ({ qualification, selectedUnitIds }) => {
    const problems: string[] = [];
    const byId = new Map(qualification.units.map((u) => [u.unitId, u]));
    const dup = selectedUnitIds.filter((id, i) => selectedUnitIds.indexOf(id) !== i);
    dup.forEach((d) => problems.push(`unit ${d} selected more than once`));
    const unique = [...new Set(selectedUnitIds)];
    const unknown = unique.filter((id) => !byId.has(id));
    unknown.forEach((u) =>
      problems.push(`unit ${u} is not part of qualification ${qualification.code}`),
    );
    const chosen = unique.map((id) => byId.get(id)).filter((u): u is QualUnit => !!u);
    const missingCore = qualification.units
      .filter((u) => u.type === "core" && !unique.includes(u.unitId))
      .map((u) => u.code);
    if (missingCore.length) problems.push(`core units not linked: ${missingCore.join(", ")}`);
    const electiveCount = chosen.filter((u) => u.type === "elective").length;
    if (qualification.minElectives !== undefined && electiveCount < qualification.minElectives)
      problems.push(
        `needs at least ${qualification.minElectives} elective unit(s); ${electiveCount} linked`,
      );
    if (qualification.maxElectives !== undefined && electiveCount > qualification.maxElectives)
      problems.push(
        `allows at most ${qualification.maxElectives} elective unit(s); ${electiveCount} linked`,
      );
    const credits = chosen.reduce((a, u) => a + (u.credits ?? 0), 0);
    if (qualification.creditsRequired !== undefined && credits < qualification.creditsRequired)
      problems.push(`needs ${qualification.creditsRequired} credits; ${credits} linked`);
    return { valid: problems.length === 0, problems, missingCore, unknown, electiveCount, credits };
  },
);
