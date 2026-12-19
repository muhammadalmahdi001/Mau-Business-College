// A37 SUP029 — ticket privacy controls. A ticket can be marked confidential (by the learner, the assigned staff member, a counsellor, the principal or a super administrator): only the person
// who raised it, the assignee, people named on the ticket (max 10) and counsellors/principal/super administrators can open it; everyone else — including other support staff — gets "not found"
// in lists and a refusal on direct access. Tickets that mention sensitive topics are flagged for confidential handling. Every change is audited.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { PRIVACY_ROLES, privacyProblem, suggestConfidential } from "./a37-sup-rules.js";
import { privacyOf, ticketFor } from "./ticket-access-37.js";
export async function setConfidential(
  actor: { id: string; role: string },
  ticketId: string,
  p: { confidential: boolean; allowedUserIds: string[]; reason: string },
) {
  const t =
    (await prisma.helpdeskTicket.findUnique({ where: { id: ticketId } })) ??
    fail(404, "Ticket not found.");
  const system = actor.id === "system";
  if (
    !system &&
    actor.id !== t.raisedById &&
    actor.id !== t.assignedToId &&
    !PRIVACY_ROLES.includes(actor.role)
  )
    return fail(
      403,
      "Only the learner, the assigned staff member, a counsellor or the principal can change privacy.",
    );
  const bad = privacyProblem(p);
  if (bad) return fail(400, bad);
  const ids = [...new Set(p.allowedUserIds)];
  if (
    ids.length &&
    (await prisma.user.count({ where: { id: { in: ids }, isActive: true } })) !== ids.length
  )
    return fail(400, "Every shared person must be an active user.");
  await prisma.ticketPrivacy.upsert({
    where: { ticketId },
    create: {
      ticketId,
      confidential: p.confidential,
      allowedUserIds: ids as never,
      reason: p.reason.trim() || "not confidential",
      setById: actor.id,
    },
    update: {
      confidential: p.confidential,
      allowedUserIds: ids as never,
      reason: p.reason.trim() || "not confidential",
      setById: actor.id,
    },
  });
  if (!system)
    await audit(
      actor.id,
      p.confidential ? "TICKET_MADE_CONFIDENTIAL" : "TICKET_CONFIDENTIALITY_REMOVED",
      "HelpdeskTicket",
      ticketId,
      { shared: ids.length },
    );
  return { ticketId, confidential: p.confidential, sharedWith: ids.length };
}
export async function status(actor: { id: string; role: string }, ticketId: string) {
  await ticketFor(actor, ticketId);
  const p = await privacyOf(ticketId);
  return { confidential: p.confidential, sharedWith: p.allowedUserIds.length, reason: p.reason };
}
export function suggest(category: string, subject: string, body: string) {
  return { suggestConfidential: suggestConfidential(category, `${subject} ${body}`) };
}
