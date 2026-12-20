import { defineService } from "../../core/service";

export interface FolioSection {
  id: string;
  title: string;
  required: boolean;
  minItems: number;
  introduction?: string;
  requiresIntroduction?: boolean;
  items: Array<{ id: string; status: string }>;
}
export interface IncompleteSectionsOutput {
  incomplete: Array<{ id: string; title: string; reasons: string[] }>;
  completeCount: number;
  blocking: boolean;
}

/** Finds folio sections that are not ready: too few live items, a missing introduction, or only draft material. */
export default defineService<{ sections: FolioSection[] }, IncompleteSectionsOutput>(
  {
    code: "POE-SUB-004",
    name: "Identify incomplete folio sections",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ sections }) => {
    const incomplete: IncompleteSectionsOutput["incomplete"] = [];
    for (const s of sections) {
      const live = s.items.filter((i) => ["submitted", "accepted", "staged"].includes(i.status));
      const reasons: string[] = [];
      if (live.length < s.minItems)
        reasons.push(`${live.length} of ${s.minItems} required item(s)`);
      if (s.items.length > 0 && live.length === 0)
        reasons.push("contains only draft or withdrawn items");
      if (s.requiresIntroduction && (s.introduction ?? "").trim().length < 20)
        reasons.push("introduction is missing or too short");
      if (reasons.length && (s.required || s.items.length > 0))
        incomplete.push({ id: s.id, title: s.title, reasons });
    }
    return {
      incomplete,
      completeCount: sections.length - incomplete.length,
      blocking: incomplete.some((i) => sections.find((s) => s.id === i.id)!.required),
    };
  },
);
