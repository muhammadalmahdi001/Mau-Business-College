import { defineService } from "../../core/service";
export default defineService<
  {
    incident: {
      dataCategories: Array<
        | "identity"
        | "assessment_results"
        | "evidence_files"
        | "employer_confidential"
        | "accommodation_details"
        | "credentials"
      >;
      affectedPeople: number;
      externalDisclosure: boolean;
      containmentConfirmed: boolean;
      involvesMinors?: boolean;
    };
  },
  {
    severity: "low" | "medium" | "high" | "critical";
    score: number;
    actions: string[];
    notifyLegalOrDpo: boolean;
  }
>(
  {
    code: "POE-SEC-027",
    name: "Support privacy incident investigation",
    roles: ["qa_officer", "institution_admin", "system_admin"],
    covers: ["POE-SEC-034"],
  },
  ({ incident: i }) => {
    const W: Record<string, number> = {
      identity: 2,
      assessment_results: 2,
      evidence_files: 2,
      employer_confidential: 3,
      accommodation_details: 4,
      credentials: 5,
    };
    let s = i.dataCategories.reduce((a, c) => a + (W[c] ?? 1), 0);
    s += i.affectedPeople >= 100 ? 4 : i.affectedPeople >= 10 ? 2 : 0;
    if (i.externalDisclosure) s += 3;
    if (!i.containmentConfirmed) s += 2;
    if (i.involvesMinors) s += 2;
    const severity =
      s >= 12
        ? ("critical" as const)
        : s >= 8
          ? ("high" as const)
          : s >= 4
            ? ("medium" as const)
            : ("low" as const);
    const actions = [
      "record timeline and affected scope",
      ...(i.containmentConfirmed ? [] : ["contain: revoke access / rotate secrets immediately"]),
      ...(i.dataCategories.includes("credentials") ? ["force credential reset"] : []),
      ...(severity === "high" || severity === "critical"
        ? [
            "notify legal/data-protection officer to decide on regulator and individual notification",
          ]
        : []),
    ];
    return {
      severity,
      score: s,
      actions,
      notifyLegalOrDpo: severity === "high" || severity === "critical",
    };
  },
);
