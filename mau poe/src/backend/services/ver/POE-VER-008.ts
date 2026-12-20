import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    criteria: Array<{
      id: string;
      text: string;
      dimension: "authenticity" | "validity" | "currency" | "sufficiency" | "consistency";
      method:
        | "inspect_original"
        | "interview"
        | "cross_check"
        | "recalculate"
        | "compare_assessors";
      evidenceNeeded: string;
    }>;
    versionLabel: string;
    approvedBy?: string;
  },
  { valid: boolean; problems: string[]; approved: boolean }
>(
  {
    code: "POE-VER-008",
    name: "Record verification criteria",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ criteria, approvedBy }) => {
    const p = new Problems();
    const ids = new Set<string>();
    for (const c of criteria) {
      p.check(!ids.has(c.id), `duplicate ${c.id}`);
      ids.add(c.id);
      p.check(c.text.trim().length >= 10, `${c.id}: text too short`);
      p.check(c.evidenceNeeded.trim().length >= 5, `${c.id}: state what evidence is needed`);
    }
    for (const d of ["authenticity", "validity", "currency", "sufficiency", "consistency"])
      p.check(
        criteria.some((c) => c.dimension === d),
        `no criterion for ${d}`,
      );
    return { valid: p.ok, problems: p.list, approved: p.ok && !!approvedBy };
  },
);
