// B3 HRM-027 — who may handle a grievance, given who raised it and who it names. Pure and tested.
export type Party = { id: string; role: string } | null;
export type Route = { handlerRoles: string[]; conflicts: string[]; reason: string };

const HR = "HR_OFFICER";
const TOP = "PRINCIPAL";
const DEPUTY = "DEPUTY_PRINCIPAL";
const ROOT = "SUPER_ADMIN";

export function routeGrievance(raiser: Party, subject: Party, category: string): Route {
  const roles = new Set<string>();
  const conflicts: string[] = [];
  let reason = "Handled by HR in the normal way.";
  if (category === "discrimination" || category === "safety") {
    roles.add(TOP);
    reason = "Discrimination and safety complaints go to the Principal.";
  } else roles.add(HR);
  const involved = [raiser, subject].filter((p): p is { id: string; role: string } => !!p);
  if (involved.some((p) => p.role === HR)) {
    roles.delete(HR);
    roles.add(TOP);
    conflicts.push("An HR officer is a party, so HR cannot handle this.");
    reason = "An HR officer is involved, so the Principal handles it.";
  }
  if (involved.some((p) => p.role === DEPUTY)) {
    roles.delete(DEPUTY);
    roles.add(TOP);
    conflicts.push("The Deputy Principal is a party.");
  }
  if (involved.some((p) => p.role === TOP)) {
    roles.delete(TOP);
    roles.delete(DEPUTY);
    roles.delete(HR);
    roles.add(ROOT);
    conflicts.push("The Principal is a party, so it goes outside the management line.");
    reason = "The Principal is involved, so the system administrator routes it to the board.";
  }
  return { handlerRoles: [...roles], conflicts, reason };
}

export function mayHandle(
  route: Route,
  handlerRole: string,
  handlerId: string,
  raiserId: string,
  subjectId: string | null,
): boolean {
  if (handlerId === raiserId || handlerId === subjectId) return false;
  return route.handlerRoles.includes(handlerRole);
}

export function leastLoaded(
  candidates: { id: string; open: number }[],
  excludeIds: string[],
): string | null {
  const ok = candidates
    .filter((c) => !excludeIds.includes(c.id))
    .sort((a, b) => a.open - b.open || a.id.localeCompare(b.id));
  return ok[0]?.id ?? null;
}
