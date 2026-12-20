import { defineService } from "../../core/service";
export default defineService<
  {
    coveragePct: number;
    coverageThresholdPct: number;
    unitsDecidedByTrainer: number;
    unitsTotal: number;
    declarationsSigned: boolean;
    documentation: { required: number; verified: number };
    openReturns: number;
    physicalEvidenceHeld: boolean;
    indexGenerated: boolean;
  },
  { ready: boolean; blockers: string[]; advisories: string[] }
>(
  {
    code: "POE-CDACC-008",
    name: "Support evidence compilation before summative assessment",
    roles: "any",
  },
  (i) => {
    const b: string[] = [];
    const a: string[] = [];
    if (i.coveragePct < i.coverageThresholdPct)
      b.push(`coverage ${i.coveragePct}% below ${i.coverageThresholdPct}%`);
    if (!i.declarationsSigned) b.push("declarations unsigned");
    if (i.documentation.verified < i.documentation.required)
      b.push(
        `${i.documentation.required - i.documentation.verified} required document(s) unverified`,
      );
    if (i.openReturns) b.push(`${i.openReturns} returned item(s) open`);
    if (!i.indexGenerated) b.push("evidence index not generated");
    if (i.unitsDecidedByTrainer < i.unitsTotal)
      a.push("not all units have completed unit-level review");
    if (!i.physicalEvidenceHeld) a.push("physical evidence custody not confirmed");
    return { ready: !b.length, blockers: b, advisories: a };
  },
);
