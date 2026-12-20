import { defineService } from "../../core/service";
import { findCycle } from "../../core/validate";
export default defineService<
  {
    standards: Array<{
      id: string;
      standardCode: string;
      version: string;
      effectiveFrom: string;
      supersedes?: string;
      sourceReference: string;
    }>;
    asOf: string;
  },
  { valid: boolean; problems: string[]; currentByCode: Record<string, string> }
>(
  {
    code: "POE-MAP-005",
    name: "Maintain occupational standards and their versions",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ standards, asOf }) => {
    const problems: string[] = [];
    const byId = new Map(standards.map((s) => [s.id, s]));
    const g: Record<string, string[]> = {};
    for (const s of standards) {
      if (!s.sourceReference.trim()) problems.push(`${s.id}: no official source reference`);
      if (s.supersedes) {
        const o = byId.get(s.supersedes);
        if (!o) problems.push(`${s.id}: supersedes unknown ${s.supersedes}`);
        else {
          if (o.standardCode !== s.standardCode)
            problems.push(`${s.id}: supersedes a different standard`);
          if (o.effectiveFrom >= s.effectiveFrom)
            problems.push(`${s.id}: not effective after the version it supersedes`);
        }
        g[s.id] = [s.supersedes];
      } else g[s.id] = [];
    }
    const cyc = findCycle(g);
    if (cyc) problems.push(`supersession cycle: ${cyc.join(" -> ")}`);
    const current: Record<string, string> = {};
    const superseded = new Set(standards.map((s) => s.supersedes).filter(Boolean) as string[]);
    for (const s of standards.filter((x) => !superseded.has(x.id) && x.effectiveFrom <= asOf)) {
      if (current[s.standardCode])
        problems.push(`${s.standardCode}: more than one current version`);
      current[s.standardCode] = s.id;
    }
    return { valid: !problems.length, problems, currentByCode: current };
  },
);
