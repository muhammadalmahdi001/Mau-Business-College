import { defineService } from "../../core/service";
export default defineService<
  {
    profileId: string;
    standardVersion: string;
    candidate: { candidateNo?: string; unitCodes: string[] };
    items: Array<{ ref: string; unitCode: string; criterionCodes: string[]; kind: string }>;
  },
  {
    header: { profileId: string; standardVersion: string; candidateNo: string };
    sections: Array<{
      unitCode: string;
      rows: Array<{ ref: string; kind: string; criteria: string }>;
    }>;
    warnings: string[];
  }
>(
  {
    code: "POE-CDACC-017",
    name: "Generate configurable CDACC-oriented evidence indexes",
    roles: "any",
    covers: ["POE-CDACC-018"],
  },
  ({ profileId, standardVersion, candidate, items }) => {
    const warnings: string[] = [];
    if (!candidate.candidateNo)
      warnings.push("candidate number not recorded; index is not suitable for submission");
    const known = new Set(candidate.unitCodes);
    const sections = candidate.unitCodes.map((u) => ({
      unitCode: u,
      rows: items
        .filter((i) => i.unitCode === u)
        .map((i) => ({
          ref: i.ref,
          kind: i.kind,
          criteria: [...i.criterionCodes].sort().join(", "),
        })),
    }));
    for (const i of items)
      if (!known.has(i.unitCode))
        warnings.push(`item ${i.ref} references unit ${i.unitCode} outside the candidate's units`);
    for (const s of sections)
      if (!s.rows.length) warnings.push(`unit ${s.unitCode} has no indexed evidence`);
    return {
      header: { profileId, standardVersion, candidateNo: candidate.candidateNo ?? "" },
      sections,
      warnings,
    };
  },
);
