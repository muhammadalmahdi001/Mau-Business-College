import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    checklist: {
      id: string;
      version: number;
      items: Array<{
        id: string;
        dimension: "authenticity" | "validity" | "currency" | "sufficiency";
        text: string;
        mandatory: boolean;
        weight: number;
      }>;
      passMarkPct: number;
    };
  },
  { valid: boolean; problems: string[]; dimensionsCovered: string[] }
>(
  {
    code: "POE-ADM-016",
    name: "Configure evidence-quality checklists",
    roles: ["qa_officer", "institution_admin", "internal_verifier"],
  },
  ({ checklist: c }) => {
    const p = new Problems();
    const ids = new Set<string>();
    for (const i of c.items) {
      p.check(!ids.has(i.id), `duplicate item ${i.id}`);
      ids.add(i.id);
      p.check(i.text.trim().length >= 10, `${i.id}: text too short`);
      p.check(i.weight > 0, `${i.id}: weight must be positive`);
    }
    const dims = [...new Set(c.items.map((i) => i.dimension))];
    for (const d of ["authenticity", "validity", "currency", "sufficiency"])
      p.check(dims.includes(d as never), `no item covers ${d}`);
    p.check(c.passMarkPct > 0 && c.passMarkPct <= 100, "pass mark 1-100");
    p.check(
      c.items.some((i) => i.mandatory),
      "at least one mandatory item",
    );
    return { valid: p.ok, problems: p.list, dimensionsCovered: dims };
  },
);
