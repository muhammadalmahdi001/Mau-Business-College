// A6 (CMP001/CMP021) — structural rules for a programme's curriculum, kept out of the route so they can be tested.
//
// Gaps these close:
//  * a unit could be created for semester 9 of a 4-semester programme, and the programme's duration could later be
//    shortened below its existing units, leaving units that belong to no semester;
//  * creating a unit with a code already used in the programme answered "That programme doesn't exist";
//  * the same programme could be sent for approval repeatedly, or after it was already accredited.

export function semesterProblem(semester: number, durationSemesters: number): string | null {
  if (!Number.isInteger(semester) || semester < 1) return "Semester must be 1 or higher.";
  if (semester > durationSemesters)
    return `This programme runs for ${durationSemesters} semester${durationSemesters === 1 ? "" : "s"}, so a unit can't be placed in semester ${semester}.`;
  return null;
}

export function durationProblem(newDuration: number, unitSemesters: number[]): string | null {
  const latest = unitSemesters.length ? Math.max(...unitSemesters) : 0;
  if (newDuration < latest)
    return `Units already exist in semester ${latest}. Move or remove them before shortening the programme to ${newDuration} semester${newDuration === 1 ? "" : "s"}.`;
  return null;
}

export function normaliseUnitCode(code: string): string {
  return code.trim().replace(/\s+/g, " ").toUpperCase();
}

export type ApprovalContext = { approvalStatus: string; instances: { status: string }[] };

export function approvalRoutingProblem(
  ctx: ApprovalContext,
): { status: 409; message: string } | null {
  if (ctx.approvalStatus === "accredited")
    return { status: 409, message: "This programme is already accredited." };
  if (ctx.instances.some((i) => i.status === "in_progress"))
    return {
      status: 409,
      message:
        "An approval is already in progress for this programme. Wait for it to finish or cancel it first.",
    };
  return null;
}

// ---------------------------------------------------------------------------
// A5 rules (CMP011/CMP020/CMP022). These were dropped when this file was rewritten for A6, which left
// routes/curriculum.ts importing names that no longer existed and so stopped the API from starting; restored here.
// ---------------------------------------------------------------------------

export type UnitLink = { id: string; prerequisiteUnitIds: string[] };

/** Why `unitId` cannot have these prerequisites, or null. `siblings` are the programme's units (the only ones allowed). */
export function validateUnitPrerequisites(
  unitId: string,
  prerequisiteIds: string[],
  siblings: UnitLink[],
): string | null {
  if (prerequisiteIds.includes(unitId)) return "A unit cannot be its own prerequisite.";
  if (new Set(prerequisiteIds).size !== prerequisiteIds.length)
    return "Each prerequisite can only be listed once.";
  const known = new Set(siblings.map((u) => u.id));
  if (prerequisiteIds.some((id) => !known.has(id)))
    return "Prerequisites must be units in the same programme.";
  // A loop exists if any chosen prerequisite already depends (directly or through others) on this unit.
  const requires = new Map(siblings.map((u) => [u.id, u.prerequisiteUnitIds]));
  for (const start of prerequisiteIds) {
    const stack = [start];
    const seen = new Set<string>();
    while (stack.length) {
      const cur = stack.pop() as string;
      if (cur === unitId)
        return "Those prerequisites would create a loop (a unit would end up requiring itself).";
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const next of requires.get(cur) ?? []) stack.push(next);
    }
  }
  return null;
}

/** Units that directly or indirectly require `unitId` (what a change to it could affect). */
export function dependantUnitIds(unitId: string, units: UnitLink[]): string[] {
  const out = new Set<string>();
  let frontier = [unitId];
  while (frontier.length) {
    const next: string[] = [];
    for (const u of units) {
      if (out.has(u.id) || u.id === unitId) continue;
      if (u.prerequisiteUnitIds.some((p) => frontier.includes(p))) {
        out.add(u.id);
        next.push(u.id);
      }
    }
    frontier = next;
  }
  return [...out];
}

export type SnapshotUnit = {
  id: string;
  code: string;
  title: string;
  semester: number;
  creditHours: number;
  learningOutcomes: string[];
  prerequisiteUnitIds: string[];
};
export type Snapshot = { programme: Record<string, unknown>; units: SnapshotUnit[] };

const UNIT_FIELDS = [
  "code",
  "title",
  "semester",
  "creditHours",
  "learningOutcomes",
  "prerequisiteUnitIds",
] as const;

/** What changed between two frozen copies of a programme's curriculum. */
export function diffSnapshots(a: Snapshot, b: Snapshot) {
  const before = new Map(a.units.map((u) => [u.id, u]));
  const after = new Map(b.units.map((u) => [u.id, u]));
  const added = b.units.filter((u) => !before.has(u.id));
  const removed = a.units.filter((u) => !after.has(u.id));
  const changed: {
    id: string;
    code: string;
    fields: Record<string, { from: unknown; to: unknown }>;
  }[] = [];
  for (const u of b.units) {
    const old = before.get(u.id);
    if (!old) continue;
    const fields: Record<string, { from: unknown; to: unknown }> = {};
    for (const f of UNIT_FIELDS)
      if (JSON.stringify(old[f]) !== JSON.stringify(u[f])) fields[f] = { from: old[f], to: u[f] };
    if (Object.keys(fields).length) changed.push({ id: u.id, code: u.code, fields });
  }
  const programme: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set([...Object.keys(a.programme), ...Object.keys(b.programme)])) {
    if (JSON.stringify(a.programme[k]) !== JSON.stringify(b.programme[k]))
      programme[k] = { from: a.programme[k], to: b.programme[k] };
  }
  return { added, removed, changed, programme };
}
