// A40 APL010 — independent reviewer assignment. Ranks the reviewers who have no conflict with the appeal (not the marker, not teaching the course, not a guardian, not an earlier decider) by current open cases and picks the least loaded; `assignIndependent` then assigns through the case service as an "independent" review. The ranking is shown so the choice can be explained.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { conflictsFor } from "./appeal-conflict-check-kit.js";
import { REVIEWER_ROLES, pickReviewer } from "./a40-apl-rules.js";
import { assign } from "./appeal-case-assignment-service.js";
const ASSIGNERS = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL"];
type Actor = { id: string; role: string };
export async function rank(appealId: string) {
  const users = await prisma.user.findMany({
      where: { role: { in: REVIEWER_ROLES as never[] }, isActive: true },
      select: { id: true, role: true },
      take: 100,
    }),
    loads = await prisma.appealCase.groupBy({
      by: ["reviewerUserId"],
      where: { status: "open" },
      _count: { _all: true },
    }),
    load = new Map(loads.map((l) => [l.reviewerUserId, l._count._all]));
  const out = [];
  for (const u of users) {
    const c = await conflictsFor(appealId, u.id);
    if (!c) return null;
    out.push({ id: u.id, role: u.role, openCases: load.get(u.id) ?? 0, conflicts: c.reasons });
  }
  return out;
}
export async function suggest(actor: Actor, appealId: string) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await rank(appealId);
  if (!r) return fail(404, "Appeal not found.");
  const pick = pickReviewer(r);
  return {
    suggested: pick ? { userId: pick.id, role: pick.role, openCases: pick.openCases } : null,
    ranking: r.map((x) => ({
      userId: x.id,
      role: x.role,
      openCases: x.openCases,
      clear: !x.conflicts.length,
      conflicts: x.conflicts,
    })),
  };
}
export async function assignIndependent(actor: Actor, appealId: string, now = new Date()) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await rank(appealId);
  if (!r) return fail(404, "Appeal not found.");
  const pick = pickReviewer(r.filter((x) => x.id !== actor.id || actor.role === "SUPER_ADMIN"));
  if (!pick) return fail(409, "No reviewer is free of conflict: ask the Principal to appoint one.");
  return assign(actor, appealId, pick.id, "independent", now);
}
