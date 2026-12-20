import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    elements: Array<{ code: string; unitId: string; title: string; order: number }>;
    unitIds: string[];
    criteriaCountByElement: Record<string, number>;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-MAP-006",
    name: "Maintain elements of competency where applicable",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ elements, unitIds, criteriaCountByElement }) => {
    const p = new Problems();
    const codes = new Set<string>();
    for (const e of elements) {
      p.check(!codes.has(e.code), `duplicate element ${e.code}`);
      codes.add(e.code);
      p.check(unitIds.includes(e.unitId), `${e.code}: unknown unit`);
      p.check((criteriaCountByElement[e.code] ?? 0) >= 1, `${e.code}: no performance criteria`);
    }
    for (const u of unitIds) {
      const es = elements.filter((e) => e.unitId === u).sort((a, b) => a.order - b.order);
      p.check(es.length > 0, `unit ${u} has no elements`);
      es.forEach((e, i) =>
        p.check(e.order === i + 1, `${u}: element order must be 1..n (${e.code})`),
      );
    }
    return { valid: p.ok, problems: p.list };
  },
);
