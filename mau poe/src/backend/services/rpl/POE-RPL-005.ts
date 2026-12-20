import { defineService } from "../../core/service";
export default defineService<
  {
    documents: Array<{
      id: string;
      kind: "certificate" | "transcript" | "training_record" | "licence";
      issuer: string;
      issuedOn: string;
      expiresOn?: string;
      originalSighted: boolean;
      issuerVerified: boolean;
      relevantUnitCodes: string[];
    }>;
    asOf: string;
    maxAgeYears?: number;
  },
  Array<{ id: string; usable: boolean; issues: string[]; ageYears: number }>
>(
  {
    code: "POE-RPL-005",
    name: "Capture prior training and qualification evidence",
    roles: ["rpl_assessor", "student"],
  },
  ({ documents, asOf, maxAgeYears = 10 }) =>
    documents.map((d) => {
      const age = Math.floor((Date.parse(asOf) - Date.parse(d.issuedOn)) / (365.25 * 86400000));
      const issues: string[] = [];
      if (!d.originalSighted) issues.push("original not sighted");
      if (!d.issuerVerified) issues.push("issuer not verified");
      if (d.expiresOn && d.expiresOn < asOf.slice(0, 10)) issues.push("expired");
      if (age > maxAgeYears) issues.push(`older than ${maxAgeYears} years - check currency`);
      if (!d.relevantUnitCodes.length) issues.push("not linked to any unit");
      return { id: d.id, usable: !issues.length, issues, ageYears: age };
    }),
);
