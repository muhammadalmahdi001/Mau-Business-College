import { defineService } from "../../core/service";

export interface WorkSample {
  id: string;
  title: string;
  producedOn: string;
  producedFor: "employer" | "client" | "self_employed" | "volunteer";
  authenticityStatement: boolean;
  referee?: { name: string; contact: string };
  criterionIds: string[];
  sizeBytes: number;
}
export interface WorkSampleOutput {
  usable: Array<{ id: string; weight: "strong" | "moderate" | "weak" }>;
  rejected: Array<{ id: string; why: string }>;
  criteriaCovered: string[];
}

/** Screens RPL work samples: dated, current, backed by an authenticity statement and (where produced for others) a referee; weight reflects how verifiable each one is. */
export default defineService<
  { samples: WorkSample[]; asOf: string; maxAgeYears: number },
  WorkSampleOutput
>(
  {
    code: "POE-RPL-006",
    name: "Capture work samples and practical evidence",
    roles: ["student", "rpl_assessor"],
  },
  ({ samples, asOf, maxAgeYears }) => {
    const usable: WorkSampleOutput["usable"] = [];
    const rejected: WorkSampleOutput["rejected"] = [];
    for (const s of samples) {
      const age = (Date.parse(asOf) - Date.parse(s.producedOn)) / (365.25 * 86400000);
      if (isNaN(age) || age < 0) {
        rejected.push({ id: s.id, why: "production date is invalid or in the future" });
        continue;
      }
      if (age > maxAgeYears) {
        rejected.push({
          id: s.id,
          why: `produced ${age.toFixed(1)} years ago; limit is ${maxAgeYears}`,
        });
        continue;
      }
      if (!s.authenticityStatement) {
        rejected.push({ id: s.id, why: "no authenticity statement" });
        continue;
      }
      if (s.criterionIds.length === 0) {
        rejected.push({ id: s.id, why: "not linked to any criterion" });
        continue;
      }
      const verifiable = !!s.referee && /\S+@\S+\.\S+|\+?\d[\d\s-]{7,}/.test(s.referee.contact);
      if (s.producedFor !== "self_employed" && s.producedFor !== "volunteer" && !verifiable) {
        rejected.push({
          id: s.id,
          why: "work for an employer or client needs a referee with contact details",
        });
        continue;
      }
      usable.push({
        id: s.id,
        weight: verifiable && age <= maxAgeYears / 2 ? "strong" : verifiable ? "moderate" : "weak",
      });
    }
    return {
      usable,
      rejected,
      criteriaCovered: [
        ...new Set(
          samples.filter((s) => usable.some((u) => u.id === s.id)).flatMap((s) => s.criterionIds),
        ),
      ].sort(),
    };
  },
);
