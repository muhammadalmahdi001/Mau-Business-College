import { defineService, ensure } from "../../core/service";
import { findCycle } from "../../core/validate";
import type { Role } from "../../core/types";

export interface CorrectiveAction {
  id: string;
  description: string;
  ownerId: string;
  ownerRole: Role;
  dueOn: string;
  dependsOn?: string[];
}
export interface CorrectiveActionsInput {
  finding: { id: string; severity: "minor" | "major" | "critical"; raisedOn: string };
  actions: CorrectiveAction[];
  staff: Array<{ id: string; roles: Role[]; active: boolean }>;
  slaDays: Record<"minor" | "major" | "critical", number>;
}
export interface CorrectiveActionsOutput {
  valid: boolean;
  problems: string[];
  executionOrder: string[];
  latestDue: string | null;
}

/** Assigns corrective actions to named, active staff who hold the right role; the verifier cannot own the fix, due dates respect severity SLAs and dependencies cannot loop. */
export default defineService<CorrectiveActionsInput, CorrectiveActionsOutput>(
  {
    code: "POE-VER-013",
    name: "Assign corrective actions to responsible staff",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
  },
  ({ finding, actions, staff, slaDays }, ctx) => {
    ensure(actions.length > 0, "at least one corrective action is required");
    const problems: string[] = [];
    const ids = new Set(actions.map((a) => a.id));
    const limit = Date.parse(finding.raisedOn) + slaDays[finding.severity] * 86400000;
    for (const a of actions) {
      const s = staff.find((x) => x.id === a.ownerId);
      if (!s) problems.push(`${a.id}: owner ${a.ownerId} is not a known staff member`);
      else if (!s.active) problems.push(`${a.id}: owner ${a.ownerId} is not active`);
      else if (!s.roles.includes(a.ownerRole))
        problems.push(`${a.id}: ${a.ownerId} does not hold the ${a.ownerRole} role`);
      if (a.ownerId === ctx.actor.id)
        problems.push(`${a.id}: the person raising the finding cannot own the corrective action`);
      if (a.description.trim().length < 15)
        problems.push(`${a.id}: describe the action (15+ characters)`);
      if (Date.parse(a.dueOn) > limit)
        problems.push(
          `${a.id}: due ${a.dueOn.slice(0, 10)} is beyond the ${slaDays[finding.severity]}-day limit for a ${finding.severity} finding`,
        );
      (a.dependsOn ?? [])
        .filter((d) => !ids.has(d))
        .forEach((d) => problems.push(`${a.id}: depends on unknown action ${d}`));
    }
    const graph = Object.fromEntries(actions.map((a) => [a.id, a.dependsOn ?? []]));
    const cycle = findCycle(graph);
    if (cycle) problems.push(`actions depend on each other in a loop: ${cycle.join(" → ")}`);
    const order: string[] = [];
    const done = new Set<string>();
    let left = [...actions];
    while (!cycle && left.length) {
      const ready = left
        .filter((a) => (a.dependsOn ?? []).every((d) => done.has(d) || !ids.has(d)))
        .sort((x, y) => x.dueOn.localeCompare(y.dueOn) || x.id.localeCompare(y.id));
      if (!ready.length) break;
      ready.forEach((a) => {
        order.push(a.id);
        done.add(a.id);
      });
      left = left.filter((a) => !done.has(a.id));
    }
    return {
      valid: problems.length === 0,
      problems,
      executionOrder: cycle ? [] : order,
      latestDue:
        actions
          .map((a) => a.dueOn)
          .sort()
          .pop() ?? null,
    };
  },
);
