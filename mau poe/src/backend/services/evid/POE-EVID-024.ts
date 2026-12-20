import { defineService } from "../../core/service";

export interface CriterionEvidenceItem {
  id: string;
  source: string;
  kind: string;
  direct: boolean;
  status: string;
  collectedAt: string;
}
export interface SufficiencyRule {
  minItems: number;
  minDistinctSources?: number;
  minDistinctKinds?: number;
  minDirect?: number;
  withinDays?: number;
}
export interface MultiEvidenceOutput {
  sufficient: boolean;
  counted: string[];
  excluded: Array<{ id: string; why: string }>;
  shortfalls: string[];
}

/** Decides whether several evidence items together meet a criterion's sufficiency rule (volume, variety, directness, currency). */
export default defineService<
  { criterionId: string; evidence: CriterionEvidenceItem[]; rule: SufficiencyRule; asOf: string },
  MultiEvidenceOutput
>(
  {
    code: "POE-EVID-024",
    name: "Support multiple evidence items for one criterion",
    roles: ["internal_assessor", "trainer", "internal_verifier", "student"],
  },
  ({ evidence, rule, asOf }) => {
    const excluded: Array<{ id: string; why: string }> = [];
    const counted: CriterionEvidenceItem[] = [];
    for (const e of evidence) {
      if (!["submitted", "accepted"].includes(e.status)) {
        excluded.push({ id: e.id, why: `status is ${e.status}` });
        continue;
      }
      if (
        rule.withinDays !== undefined &&
        (Date.parse(asOf) - Date.parse(e.collectedAt)) / 86400000 > rule.withinDays
      ) {
        excluded.push({ id: e.id, why: `older than ${rule.withinDays} days` });
        continue;
      }
      counted.push(e);
    }
    const shortfalls: string[] = [];
    if (counted.length < rule.minItems)
      shortfalls.push(`${counted.length} of ${rule.minItems} required items`);
    const sources = new Set(counted.map((e) => e.source)).size;
    if (rule.minDistinctSources !== undefined && sources < rule.minDistinctSources)
      shortfalls.push(`${sources} of ${rule.minDistinctSources} required sources`);
    const kinds = new Set(counted.map((e) => e.kind)).size;
    if (rule.minDistinctKinds !== undefined && kinds < rule.minDistinctKinds)
      shortfalls.push(`${kinds} of ${rule.minDistinctKinds} required evidence kinds`);
    const direct = counted.filter((e) => e.direct).length;
    if (rule.minDirect !== undefined && direct < rule.minDirect)
      shortfalls.push(`${direct} of ${rule.minDirect} required direct items`);
    return {
      sufficient: shortfalls.length === 0,
      counted: counted.map((e) => e.id),
      excluded,
      shortfalls,
    };
  },
);
