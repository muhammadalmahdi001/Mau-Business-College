import { defineService } from "../../core/service";
import type { Row } from "./POE-MAP-026";
export default defineService<
  { rows: Row[]; knownUnitCodes: string[]; unitCodePattern?: string },
  { valid: Row[]; errors: Array<{ line: number; message: string }> }
>(
  {
    code: "POE-MAP-027",
    name: "Validate imported curriculum codes and relationships",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ rows, knownUnitCodes, unitCodePattern }) => {
    const known = new Set(knownUnitCodes);
    const re = unitCodePattern ? new RegExp(unitCodePattern) : null;
    const seen = new Set<string>();
    const errors: Array<{ line: number; message: string }> = [];
    const valid: Row[] = [];
    for (const r of rows) {
      const key = `${r.unitCode}|${r.criterionCode}`;
      if (re && !re.test(r.unitCode))
        errors.push({ line: r.line, message: `unit code ${r.unitCode} fails configured pattern` });
      else if (!known.has(r.unitCode))
        errors.push({ line: r.line, message: `unit ${r.unitCode} not in curriculum registry` });
      else if (seen.has(key)) errors.push({ line: r.line, message: `duplicate criterion ${key}` });
      else {
        seen.add(key);
        valid.push(r);
      }
    }
    return { valid, errors };
  },
);
