import { defineService } from "../../core/service";
export interface Q {
  assessorId: string;
  qualificationIds: string[];
  unitCodes?: string[];
  validFrom: string;
  validTo?: string;
  accreditationRef?: string;
  status: "active" | "suspended" | "lapsed";
}
export default defineService<
  { assessor: Q; qualificationId: string; unitCode?: string; asOf?: string },
  { authorised: boolean; reasons: string[] }
>(
  {
    code: "POE-ASSR-002",
    name: "Validate assessor permissions and applicable qualifications",
    roles: "any",
  },
  ({ assessor: a, qualificationId, unitCode, asOf }, ctx) => {
    const d = (asOf ?? ctx.now().toISOString()).slice(0, 10);
    const r: string[] = [];
    if (a.status !== "active") r.push(`assessor status is ${a.status}`);
    if (!a.qualificationIds.includes(qualificationId))
      r.push("not authorised for this qualification");
    if (unitCode && a.unitCodes && !a.unitCodes.includes(unitCode))
      r.push("not authorised for this unit");
    if (d < a.validFrom || (a.validTo && d > a.validTo))
      r.push("authorisation outside validity period");
    if (!a.accreditationRef) r.push("no accreditation reference recorded");
    return { authorised: r.length === 0, reasons: r };
  },
);
