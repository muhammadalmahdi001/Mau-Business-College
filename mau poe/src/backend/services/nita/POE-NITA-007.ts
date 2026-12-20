import { defineService } from "../../core/service";
export interface Slot {
  id: string;
  label: string;
  evidenceKinds: string[];
  minCount: number;
  required: boolean;
  criterionIds?: string[];
}
export interface Template {
  tradeCode: string;
  version: string;
  slots: Slot[];
}
/** A trade-specific practical evidence template says which pieces of evidence a task needs (e.g. 2 photos + 1 checklist). This reports what a candidate still lacks and which evidence fits no slot. */
export default defineService<
  {
    template: Template;
    evidence: Array<{ id: string; kind: string; status: string; criterionIds?: string[] }>;
  },
  {
    slots: Array<{
      id: string;
      label: string;
      have: number;
      need: number;
      met: boolean;
      required: boolean;
      evidenceIds: string[];
    }>;
    unplaced: string[];
    complete: boolean;
    missingRequired: string[];
  }
>(
  {
    code: "POE-NITA-007",
    name: "Support trade-specific practical evidence templates",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ template, evidence }) => {
    const usable = evidence.filter((e) => ["submitted", "accepted"].includes(e.status));
    const used = new Set<string>();
    const slots = template.slots.map((s) => {
      const hits = usable
        .filter(
          (e) =>
            s.evidenceKinds.includes(e.kind) &&
            (!s.criterionIds?.length ||
              (e.criterionIds ?? []).some((c) => s.criterionIds!.includes(c))) &&
            !used.has(e.id),
        )
        .slice(0, Math.max(s.minCount, 1) * 3);
      const take = hits.slice(0, s.minCount);
      take.forEach((e) => used.add(e.id));
      return {
        id: s.id,
        label: s.label,
        have: take.length,
        need: s.minCount,
        met: take.length >= s.minCount,
        required: s.required,
        evidenceIds: take.map((e) => e.id),
      };
    });
    const missing = slots.filter((s) => s.required && !s.met).map((s) => s.id);
    return {
      slots,
      unplaced: usable.filter((e) => !used.has(e.id)).map((e) => e.id),
      complete: !missing.length,
      missingRequired: missing,
    };
  },
);
