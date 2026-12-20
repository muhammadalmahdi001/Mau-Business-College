import { defineService, ensure } from "../../core/service";

export interface ApprovedQualification {
  qualificationCode: string;
  title: string;
  courseCodes: string[];
  validFrom: string;
  validTo?: string;
  status: "approved" | "withdrawn" | "draft";
}
export interface LinkCodesInput {
  qualificationCode: string;
  courseCodes: string[];
  approved: ApprovedQualification[];
  asOf: string;
  codePattern?: string;
}
export interface LinkCodesOutput {
  valid: boolean;
  problems: string[];
  resolved: { qualificationCode: string; title: string; courseCodes: string[] } | null;
}

/** Validates qualification and course codes against the approved register on a given date. */
export default defineService<LinkCodesInput, LinkCodesOutput>(
  {
    code: "POE-ID-004",
    name: "Link the approved qualification and course codes",
    roles: ["registrar", "programme_coordinator", "institution_admin"],
  },
  ({ qualificationCode, courseCodes, approved, asOf, codePattern }) => {
    ensure(!isNaN(Date.parse(asOf)), "asOf must be a valid date");
    const problems: string[] = [];
    const re = codePattern ? new RegExp(codePattern) : null;
    const qc = qualificationCode.trim().toUpperCase();
    if (re && !re.test(qc))
      problems.push(`qualification code '${qc}' does not match the configured pattern`);
    const matches = approved.filter((a) => a.qualificationCode.toUpperCase() === qc);
    if (matches.length === 0) {
      problems.push(`qualification code '${qc}' is not in the approved register`);
      return { valid: false, problems, resolved: null };
    }
    const inForce = matches.filter(
      (m) =>
        m.status === "approved" &&
        Date.parse(m.validFrom) <= Date.parse(asOf) &&
        (!m.validTo || Date.parse(asOf) <= Date.parse(m.validTo)),
    );
    if (inForce.length === 0) {
      const m = matches[0];
      problems.push(
        m.status !== "approved"
          ? `qualification is ${m.status}`
          : "qualification is outside its validity dates",
      );
      return { valid: false, problems, resolved: null };
    }
    if (inForce.length > 1)
      problems.push(
        "more than one approved record is in force for this code; the register needs correcting",
      );
    const q = inForce[0];
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const raw of courseCodes) {
      const c = raw.trim().toUpperCase();
      if (seen.has(c)) {
        problems.push(`course code '${c}' is listed twice`);
        continue;
      }
      seen.add(c);
      if (re && !re.test(c))
        problems.push(`course code '${c}' does not match the configured pattern`);
      if (!q.courseCodes.map((x) => x.toUpperCase()).includes(c))
        problems.push(`course code '${c}' does not belong to ${q.qualificationCode}`);
      cleaned.push(c);
    }
    if (cleaned.length === 0) problems.push("at least one course code is required");
    return {
      valid: problems.length === 0,
      problems,
      resolved:
        problems.length === 0
          ? { qualificationCode: q.qualificationCode, title: q.title, courseCodes: cleaned }
          : null,
    };
  },
);
