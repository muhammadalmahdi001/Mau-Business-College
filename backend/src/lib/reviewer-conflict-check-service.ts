// A40 APL011 — reviewer conflict-of-interest checks. Before anyone is assigned (or decides) an appeal: the reviewer must not be the appellant, the marker, a trainer on the course, a linked guardian or sponsor, or someone who decided an earlier appeal on the same result. Every check is recorded in the audit log, and `candidates` shows which reviewers are clear.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { conflictsFor } from "./appeal-conflict-check-kit.js";
import { REVIEWER_ROLES } from "./a40-apl-rules.js";
const STAFF = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "PRINCIPAL",
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
];
type Actor = { id: string; role: string };
export async function check(actor: Actor, appealId: string, reviewerId: string) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const c = await conflictsFor(appealId, reviewerId);
  if (!c) return fail(404, "Appeal not found.");
  await audit(actor.id, "APPEAL_CONFLICT_CHECKED", "Appeal", appealId, {
    reviewerId,
    conflicts: c.reasons.length,
  });
  return { appealId, reviewerId, clear: c.reasons.length === 0, reasons: c.reasons };
}
export async function candidates(actor: Actor, appealId: string) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const users = await prisma.user.findMany({
    where: { role: { in: REVIEWER_ROLES as never[] }, isActive: true },
    select: { id: true, role: true, email: true },
    take: 100,
  });
  const out = [];
  for (const u of users) {
    const c = await conflictsFor(appealId, u.id);
    if (!c) return fail(404, "Appeal not found.");
    out.push({ userId: u.id, role: u.role, clear: c.reasons.length === 0, reasons: c.reasons });
  }
  return out;
}
export const assertClear = async (appealId: string, reviewerId: string) => {
  const c = await conflictsFor(appealId, reviewerId);
  if (!c) return fail(404, "Appeal not found.");
  if (c.reasons.length) return fail(409, `Conflict of interest: ${c.reasons.join(" ")}`);
  return true;
};
