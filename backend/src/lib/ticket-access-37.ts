// A37 SUP — one place that decides who may open a ticket: the person who raised it, or support staff the existing ticket filter lets in — and, for a confidential ticket (SUP029),
// only the people the privacy rules name. Used by every A37 support service so a rule change lands everywhere.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { staffTicketFilter } from "./support-rules.js";
import { canViewTicket } from "./a37-sup-rules.js";
export const SUPPORT_STAFF = [
  "COUNSELLOR",
  "REGISTRAR",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "FINANCE_OFFICER",
  "PRINCIPAL",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
];
export async function privacyOf(ticketId: string) {
  const p = await prisma.ticketPrivacy.findUnique({ where: { ticketId } });
  return {
    confidential: !!p?.confidential,
    allowedUserIds: (p?.allowedUserIds as string[] | undefined) ?? [],
    reason: p?.reason ?? "",
  };
}
export async function ticketFor(actor: { id: string; role: string }, id: string) {
  const t = await prisma.helpdeskTicket.findUnique({ where: { id } });
  if (!t) return fail(404, "Ticket not found.");
  if (t.raisedById === actor.id) return { ticket: t, viewer: "raiser" as const };
  if (!SUPPORT_STAFF.includes(actor.role)) return fail(404, "Ticket not found.");
  const f = staffTicketFilter(actor.role, actor.id);
  if (f && !(await prisma.helpdeskTicket.findFirst({ where: { id, ...f }, select: { id: true } })))
    return fail(404, "Ticket not found.");
  const p = await privacyOf(id);
  if (
    !canViewTicket(
      { role: actor.role, userId: actor.id },
      { raisedById: t.raisedById, assignedToId: t.assignedToId, ...p },
    )
  )
    return fail(403, "This ticket is confidential and has not been shared with you.");
  return { ticket: t, viewer: "staff" as const };
}
/** Ids of confidential tickets this staff member may NOT see (used to filter lists). */
export async function hiddenFrom(actor: { id: string; role: string }): Promise<Set<string>> {
  const ps = await prisma.ticketPrivacy.findMany({
    where: { confidential: true },
    select: { ticketId: true, allowedUserIds: true },
    take: 5000,
  });
  if (!ps.length) return new Set();
  const ts = await prisma.helpdeskTicket.findMany({
    where: { id: { in: ps.map((p) => p.ticketId) } },
    select: { id: true, raisedById: true, assignedToId: true },
  });
  const by = new Map(ts.map((t) => [t.id, t]));
  return new Set(
    ps
      .filter((p) => {
        const t = by.get(p.ticketId);
        return t
          ? !canViewTicket(
              { role: actor.role, userId: actor.id },
              {
                raisedById: t.raisedById,
                assignedToId: t.assignedToId,
                confidential: true,
                allowedUserIds: p.allowedUserIds as string[],
              },
            )
          : false;
      })
      .map((p) => p.ticketId),
  );
}
