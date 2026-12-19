// A22 (SRCH013) — which units a caller's search may reach. Pure. Trainers see only units they teach; QA, programme coordinators and
// super admins review across the institution. Anyone else gets nothing.
export const SEARCH_ALL_UNITS_ROLES = [
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
] as const;

export type UnitScope = { unitIds: string[] | null; problem: string | null };

export function resolveUnitScope(f: {
  role: string;
  requestedUnitId?: string | null;
  taughtUnitIds: string[];
}): UnitScope {
  if ((SEARCH_ALL_UNITS_ROLES as readonly string[]).includes(f.role))
    return { unitIds: f.requestedUnitId ? [f.requestedUnitId] : null, problem: null };
  if (f.role !== "TRAINER") return { unitIds: [], problem: "You cannot search course material." };
  if (f.requestedUnitId) {
    return f.taughtUnitIds.includes(f.requestedUnitId)
      ? { unitIds: [f.requestedUnitId], problem: null }
      : { unitIds: [], problem: "You can only search units you teach." };
  }
  return { unitIds: f.taughtUnitIds, problem: null };
}
