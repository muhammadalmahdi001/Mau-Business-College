import { defineService } from "../../core/service";
export interface In {
  identity: {
    officialNames?: string;
    registrationNo?: string;
    candidateNo?: string;
    qualificationId?: string;
    photoRef?: string;
    centreId?: string;
  };
  require: { candidateNo?: boolean; photo?: boolean; centre?: boolean };
}
export default defineService<In, { valid: boolean; missing: string[]; problems: string[] }>(
  { code: "POE-ID-010", name: "Validate required identity fields before submission", roles: "any" },
  ({ identity: d, require: r }) => {
    const missing: string[] = [];
    const problems: string[] = [];
    if (!d.officialNames?.trim()) missing.push("officialNames");
    else if (d.officialNames.trim().split(/\s+/).length < 2)
      problems.push("official names should include at least two names");
    if (!d.registrationNo?.trim()) missing.push("registrationNo");
    if (!d.qualificationId?.trim()) missing.push("qualificationId");
    if (r.candidateNo && !d.candidateNo?.trim()) missing.push("candidateNo");
    if (r.photo && !d.photoRef) missing.push("photoRef");
    if (r.centre && !d.centreId) missing.push("centreId");
    return { valid: !missing.length && !problems.length, missing, problems };
  },
);
