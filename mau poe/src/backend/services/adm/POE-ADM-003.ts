import { defineService, ensure } from "../../core/service";
export interface TemplateSection {
  id: string;
  title: string;
  kind: "evidence" | "reflection" | "statement" | "checklist" | "declaration";
  required: boolean;
  criterionIds?: string[];
  minItems?: number;
  maxItems?: number;
  evidenceKinds?: string[];
}
export interface PortfolioTemplate {
  id: string;
  name: string;
  programmeId: string;
  version: number;
  sections: TemplateSection[];
}
/** Validates a portfolio template and instantiates it for a learner: checks structure (unique ids, sane limits, required declaration present), and, given a portfolio's contents, reports which sections are satisfied. */
export default defineService<
  {
    template: PortfolioTemplate;
    allCriterionIds?: string[];
    contents?: Record<string, { items: number; kinds?: string[] }>;
  },
  {
    valid: boolean;
    problems: string[];
    uncoveredCriteria: string[];
    sectionStatus?: Array<{ id: string; satisfied: boolean; why?: string }>;
    complete?: boolean;
  }
>(
  {
    code: "POE-ADM-003",
    name: "Configure portfolio templates",
    roles: ["programme_coordinator", "institution_admin", "qa_officer"],
  },
  ({ template: t, allCriterionIds, contents }) => {
    ensure(t.sections.length > 0 && t.sections.length <= 60, "a template needs 1-60 sections");
    const problems: string[] = [];
    const ids = new Set<string>();
    for (const s of t.sections) {
      if (!/^[a-z0-9_-]{2,40}$/.test(s.id)) problems.push(`section id '${s.id}' is invalid`);
      if (ids.has(s.id)) problems.push(`duplicate section '${s.id}'`);
      ids.add(s.id);
      if (!s.title.trim()) problems.push(`${s.id}: title required`);
      if (s.minItems !== undefined && s.maxItems !== undefined && s.minItems > s.maxItems)
        problems.push(`${s.id}: min exceeds max`);
      if (s.kind === "evidence" && s.required && !(s.minItems ?? 0))
        problems.push(`${s.id}: a required evidence section needs minItems`);
    }
    if (!t.sections.some((s) => s.kind === "declaration" && s.required))
      problems.push("a required authenticity declaration section is needed");
    const used = new Set(t.sections.flatMap((s) => s.criterionIds ?? []));
    const unc = (allCriterionIds ?? []).filter((c) => !used.has(c));
    const unknown = [...used].filter((c) => allCriterionIds && !allCriterionIds.includes(c));
    if (unknown.length) problems.push(`unknown criteria: ${unknown.join(", ")}`);
    let status: Array<{ id: string; satisfied: boolean; why?: string }> | undefined;
    if (contents)
      status = t.sections.map((s) => {
        const c = contents[s.id] ?? { items: 0 };
        const min = s.minItems ?? (s.required ? 1 : 0);
        if (c.items < min) return { id: s.id, satisfied: false, why: `${c.items} of ${min} items` };
        if (s.maxItems !== undefined && c.items > s.maxItems)
          return { id: s.id, satisfied: false, why: `over the maximum of ${s.maxItems}` };
        if (s.evidenceKinds?.length && c.kinds?.some((k) => !s.evidenceKinds!.includes(k)))
          return {
            id: s.id,
            satisfied: false,
            why: "contains a kind of evidence this section does not allow",
          };
        return { id: s.id, satisfied: true };
      });
    return {
      valid: !problems.length,
      problems,
      uncoveredCriteria: unc,
      sectionStatus: status,
      complete: status
        ? status.every((s) => s.satisfied || !t.sections.find((x) => x.id === s.id)!.required)
        : undefined,
    };
  },
);
