// A37 SUP008 — ticket conversation history. One chronological timeline per ticket that merges replies, status/priority/assignment events, attachments and (for staff) referrals; learners
// never see internal notes, assignment events or referrals. Supports paging, in-ticket search and a plain-text transcript for the learner's own records or a staff hand-over.
import { prisma } from "./prisma.js";
import {
  buildTimeline,
  pageTimeline,
  searchTimeline,
  transcriptText,
  type TItem,
} from "./a37-sup-rules.js";
import { ticketFor } from "./ticket-access-37.js";
async function items(ticketId: string): Promise<TItem[]> {
  const [ms, es, as, rs] = await Promise.all([
    prisma.ticketMessage.findMany({ where: { ticketId }, take: 2000 }),
    prisma.ticketEvent.findMany({ where: { ticketId }, take: 2000 }),
    prisma.ticketAttachment.findMany({ where: { ticketId, deletedAt: null }, take: 100 }),
    prisma.ticketReferral.findMany({ where: { ticketId }, take: 100 }),
  ]);
  return [
    ...ms.map(
      (m): TItem => ({
        kind: "message",
        id: `m${m.id}`,
        at: m.createdAt,
        by: m.authorId,
        role: m.authorRole === "STUDENT" ? "Learner" : "Staff",
        text: m.body,
        internal: m.internal,
      }),
    ),
    ...es.map(
      (e): TItem => ({
        kind: "event",
        id: `e${e.id}`,
        at: e.createdAt,
        by: e.actorId,
        text: `${e.type}${e.fromValue ? ` ${e.fromValue} →` : ""}${e.toValue ? ` ${e.toValue}` : ""}`,
      }),
    ),
    ...as.map(
      (a): TItem => ({
        kind: "attachment",
        id: `a${a.id}`,
        at: a.createdAt,
        by: a.uploadedById,
        text: `File attached: ${a.fileName} (${Math.ceil(a.sizeBytes / 1024)} KB)`,
      }),
    ),
    ...rs.map(
      (r): TItem => ({
        kind: "referral",
        id: `r${r.id}`,
        at: r.createdAt,
        by: r.createdById,
        text: `Referred (${r.type}): ${r.note}`,
        internal: true,
      }),
    ),
  ];
}
export async function history(
  actor: { id: string; role: string },
  id: string,
  o: { q?: string; after?: string | null; size?: number } = {},
) {
  const { ticket, viewer } = await ticketFor(actor, id);
  const tl = searchTimeline(buildTimeline(await items(id), viewer), o.q ?? "");
  const page = pageTimeline(tl, o.after ?? null, Math.min(o.size ?? 50, 200));
  return {
    ticket: {
      id: ticket.id,
      subject: ticket.subject,
      status: ticket.status,
      createdAt: ticket.createdAt,
    },
    viewer,
    ...page,
    items: page.items.map((i) => ({ ...i, by: viewer === "staff" ? i.by : undefined })),
  };
}
export async function transcript(actor: { id: string; role: string }, id: string) {
  const { ticket, viewer } = await ticketFor(actor, id);
  return {
    filename: `ticket-${id}.txt`,
    text: transcriptText(ticket, buildTimeline(await items(id), viewer)),
  };
}
