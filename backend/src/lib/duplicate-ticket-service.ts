// A37 SUP028 — duplicate-ticket detection. Before a learner submits, check() compares the draft with their own recent tickets (14 days, 50% trigram similarity) and with other learners' on
// the same course and category (70%); after submission scan() flags probable duplicates for staff. Staff confirm (merging the newer ticket into the older: it is resolved with a pointer and its
// replies are copied across) or dismiss. A learner is asked, not blocked — they can still submit.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { duplicateCandidates, mergeProblem, type Cand } from "./a37-sup-rules.js";
import { hiddenFrom } from "./ticket-access-37.js";
const STAFF = [
  "SUPER_ADMIN",
  "COUNSELLOR",
  "REGISTRAR",
  "ICT_ADMIN",
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
];
const recent = async (now: Date): Promise<Cand[]> =>
  (await prisma.helpdeskTicket.findMany({
    where: { createdAt: { gt: new Date(now.getTime() - 14 * 86_400_000) } },
    select: {
      id: true,
      subject: true,
      body: true,
      raisedById: true,
      category: true,
      courseId: true,
      createdAt: true,
      status: true,
    },
    take: 3000,
  })) as Cand[];
export async function check(
  actor: { id: string },
  d: { subject: string; body: string; category: string; courseId?: string },
  now = new Date(),
) {
  const own = (await recent(now)).filter(
    (c) => c.raisedById === actor.id || (c.courseId && c.courseId === (d.courseId ?? null)),
  );
  return duplicateCandidates(
    {
      subject: d.subject,
      body: d.body,
      raisedById: actor.id,
      category: d.category,
      courseId: d.courseId ?? null,
    },
    own,
    now,
  ).map((c) => ({
    id: c.id,
    subject: c.sameRaiser ? c.subject : "A similar question has been asked on this course",
    score: c.score,
    yours: c.sameRaiser,
    status: c.status,
  }));
}
/** After a ticket is created: flag probable duplicates (no merge without staff). */
export async function scan(ticketId: string, now = new Date()) {
  const t = await prisma.helpdeskTicket.findUnique({ where: { id: ticketId } });
  if (!t) return { flagged: 0 };
  const cands = duplicateCandidates(
    {
      subject: t.subject,
      body: t.body,
      raisedById: t.raisedById,
      category: t.category,
      courseId: t.courseId,
    },
    (await recent(now)).filter((c) => c.id !== t.id && c.createdAt < t.createdAt),
    now,
  );
  for (const c of cands)
    await prisma.ticketDuplicateLink.createMany({
      data: [{ ticketId, duplicateOfId: c.id, score: c.score }],
      skipDuplicates: true,
    });
  return { flagged: cands.length };
}
export async function suggestions(actor: { id: string; role: string }) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const hide = await hiddenFrom(actor);
  const links = await prisma.ticketDuplicateLink.findMany({
    where: { status: "suggested" },
    orderBy: { score: "desc" },
    take: 100,
  });
  const ts = await prisma.helpdeskTicket.findMany({
    where: { id: { in: links.flatMap((l) => [l.ticketId, l.duplicateOfId]) } },
    select: { id: true, subject: true, status: true },
  });
  const by = new Map(ts.map((t) => [t.id, t]));
  return links
    .filter((l) => !hide.has(l.ticketId) && !hide.has(l.duplicateOfId))
    .map((l) => ({
      id: l.id,
      score: l.score,
      newer: by.get(l.ticketId),
      older: by.get(l.duplicateOfId),
    }));
}
export async function decide(
  actor: { id: string; role: string },
  linkId: string,
  merge: boolean,
  now = new Date(),
) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const l =
    (await prisma.ticketDuplicateLink.findUnique({ where: { id: linkId } })) ??
    fail(404, "Suggestion not found.");
  if (l.status !== "suggested") return fail(409, `Already ${l.status}.`);
  if (!merge) {
    await prisma.ticketDuplicateLink.update({
      where: { id: linkId },
      data: { status: "dismissed", decidedById: actor.id, decidedAt: now },
    });
    return { status: "dismissed" };
  }
  const [a, b] = await Promise.all([
    prisma.helpdeskTicket.findUniqueOrThrow({ where: { id: l.ticketId } }),
    prisma.helpdeskTicket.findUniqueOrThrow({ where: { id: l.duplicateOfId } }),
  ]);
  const bad = mergeProblem(a, b);
  if (bad) return fail(400, bad);
  const msgs = await prisma.ticketMessage.findMany({
    where: { ticketId: a.id, internal: false },
    take: 200,
  });
  for (const m of msgs)
    await prisma.ticketMessage.create({
      data: {
        ticketId: b.id,
        authorId: m.authorId,
        authorRole: m.authorRole,
        body: `[from duplicate ticket ${a.id}] ${m.body}`,
        internal: false,
      },
    });
  await prisma.helpdeskTicket.update({
    where: { id: a.id },
    data: { status: "resolved", resolvedAt: now },
  });
  await prisma.ticketEvent.create({
    data: { ticketId: a.id, actorId: actor.id, type: "merged", toValue: b.id },
  });
  await prisma.ticketDuplicateLink.update({
    where: { id: linkId },
    data: { status: "confirmed", decidedById: actor.id, decidedAt: now },
  });
  await audit(actor.id, "TICKET_MERGED", "HelpdeskTicket", a.id, { into: b.id });
  return { status: "confirmed", mergedInto: b.id };
}
