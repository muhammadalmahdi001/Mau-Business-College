// A6b (CRS042) — rules for configuring a learning path (an ordered, programme-scoped route through units).
//
// Gaps these close:
//  * a path could be created and published but never edited — fixing a step meant deleting and rebuilding it;
//  * steps could be ordered against the units' own prerequisites (a unit listed before the unit it requires);
//  * a path could be made of optional steps only, or published with no steps;
//  * an unpublished (draft) path could be read by any signed-in learner who had its id;
//  * path create / publish / delete left no audit trail and deleting an unknown id answered 204;
//  * the "optional step" flag existed in the model and API but nothing in the screen could set it.
// Pure functions, no database imports.

export type PathStepInput = { unitId: string; isOptional?: boolean; note?: string | null };
export type UnitFacts = {
  id: string;
  code: string;
  programmeId: string;
  prerequisiteUnitIds: string[];
};

/** Everything wrong with a proposed step list; empty when it can be saved. */
export function pathStepProblems(
  steps: PathStepInput[],
  units: UnitFacts[],
  programmeId: string,
): string[] {
  const out: string[] = [];
  const byId = new Map(units.map((u) => [u.id, u]));
  const seen = new Set<string>();
  for (const s of steps) {
    if (seen.has(s.unitId)) {
      out.push(`${byId.get(s.unitId)?.code ?? s.unitId} appears more than once.`);
      continue;
    }
    seen.add(s.unitId);
    const u = byId.get(s.unitId);
    if (!u) out.push("A step refers to a unit that does not exist.");
    else if (u.programmeId !== programmeId)
      out.push(`${u.code} does not belong to this programme.`);
  }
  if (out.length) return out;
  const position = new Map(steps.map((s, i) => [s.unitId, i]));
  for (const s of steps) {
    const u = byId.get(s.unitId)!;
    for (const pre of u.prerequisiteUnitIds) {
      const at = position.get(pre);
      if (at !== undefined && at > (position.get(s.unitId) as number))
        out.push(`${u.code} is listed before its prerequisite ${byId.get(pre)?.code ?? pre}.`);
    }
  }
  if (steps.length > 0 && steps.every((s) => s.isOptional))
    out.push("At least one step must be required.");
  return out;
}

/** A path can only go live with at least one step, and its order must still respect the units' prerequisites. */
export function publishProblems(
  steps: PathStepInput[],
  units: UnitFacts[],
  programmeId: string,
): string[] {
  if (steps.length === 0) return ["A path needs at least one step before it can be published."];
  return pathStepProblems(steps, units, programmeId);
}

const STAFF_BLOCKED = ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"];

/** Drafts are for staff only; learners see published paths. */
export function canReadPath(role: string, isPublished: boolean): boolean {
  return isPublished || !STAFF_BLOCKED.includes(role);
}
