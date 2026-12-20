import { defineService } from "../../core/service";
import { pct } from "../../core/text";

export interface KnowledgeItem {
  id: string;
  unitId: string;
  text: string;
  assessedBy: string[];
  evidenceIds: string[];
}
export interface KnowledgeInput {
  items: KnowledgeItem[];
  requiredMethodsByUnit?: Record<string, string[]>;
}
export interface KnowledgeOutput {
  perUnit: Array<{
    unitId: string;
    total: number;
    withMethod: number;
    withEvidence: number;
    evidencePct: number;
    missingMethods: string[];
  }>;
  withoutMethod: string[];
  withoutEvidence: string[];
  duplicates: string[];
}

/** Maintains the register of required knowledge and understanding, showing what has a method and evidence behind it. */
export default defineService<KnowledgeInput, KnowledgeOutput>(
  {
    code: "POE-MAP-008",
    name: "Maintain required knowledge and understanding",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "qa_officer"],
  },
  ({ items, requiredMethodsByUnit = {} }) => {
    const units = [...new Set(items.map((i) => i.unitId))].sort();
    const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const i of items) {
      const k = `${i.unitId}|${norm(i.text)}`;
      if (seen.has(k)) duplicates.push(i.id);
      else seen.set(k, i.id);
    }
    const perUnit = units.map((unitId) => {
      const mine = items.filter((i) => i.unitId === unitId);
      const used = new Set(mine.flatMap((i) => i.assessedBy));
      const missingMethods = (requiredMethodsByUnit[unitId] ?? []).filter((m) => !used.has(m));
      const withEvidence = mine.filter((i) => i.evidenceIds.length > 0).length;
      return {
        unitId,
        total: mine.length,
        withMethod: mine.filter((i) => i.assessedBy.length > 0).length,
        withEvidence,
        evidencePct: pct(withEvidence, mine.length),
        missingMethods,
      };
    });
    return {
      perUnit,
      withoutMethod: items.filter((i) => i.assessedBy.length === 0).map((i) => i.id),
      withoutEvidence: items.filter((i) => i.evidenceIds.length === 0).map((i) => i.id),
      duplicates,
    };
  },
);
