import { defineService } from "../../core/service";
import type { Role } from "../../core/types";

export interface EscalationRule {
  id: string;
  priority: number;
  severity?: Array<"minor" | "major" | "critical">;
  types?: string[];
  minAgeDays?: number;
  escalateTo: Role;
}
export interface EscalationCase {
  id: string;
  severity: "minor" | "major" | "critical";
  type: string;
  ageDays: number;
}
export interface EscalationOutput {
  ruleProblems: string[];
  assignments: Array<{ caseId: string; ruleId: string; escalateTo: Role }>;
  unmatched: string[];
}

const matches = (r: EscalationRule, c: EscalationCase) =>
  (!r.severity || r.severity.includes(c.severity)) &&
  (!r.types || r.types.includes(c.type)) &&
  (r.minAgeDays === undefined || c.ageDays >= r.minAgeDays);

/** Validates a configurable escalation rule set (no empty, duplicate or tied rules) and applies it: the lowest-numbered matching rule decides. */
export default defineService<
  { rules: EscalationRule[]; cases: EscalationCase[] },
  EscalationOutput
>(
  {
    code: "POE-VER-028",
    name: "Support configurable escalation rules",
    roles: ["qa_officer", "programme_coordinator", "institution_admin"],
  },
  ({ rules, cases }) => {
    const ruleProblems: string[] = [];
    rules.forEach((r, i) => {
      if (rules.findIndex((x) => x.id === r.id) !== i)
        ruleProblems.push(`rule id ${r.id} is used twice`);
      if (!r.severity && !r.types && r.minAgeDays === undefined)
        ruleProblems.push(`${r.id}: a rule with no conditions would catch every case`);
      if (r.minAgeDays !== undefined && r.minAgeDays < 0)
        ruleProblems.push(`${r.id}: minimum age cannot be negative`);
      if (r.severity && r.severity.length === 0)
        ruleProblems.push(`${r.id}: severity list is empty`);
      rules
        .slice(i + 1)
        .filter((o) => o.priority === r.priority && o.escalateTo !== r.escalateTo)
        .forEach((o) =>
          ruleProblems.push(
            `${r.id} and ${o.id} share priority ${r.priority} but escalate to different roles`,
          ),
        );
    });
    const ordered = [...rules].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    const assignments: EscalationOutput["assignments"] = [];
    const unmatched: string[] = [];
    for (const c of cases) {
      const hit = ordered.find((r) => matches(r, c));
      if (hit) assignments.push({ caseId: c.id, ruleId: hit.id, escalateTo: hit.escalateTo });
      else unmatched.push(c.id);
    }
    return { ruleProblems, assignments, unmatched };
  },
);
