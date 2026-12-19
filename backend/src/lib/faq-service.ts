// A37 SUP023 — frequently asked questions. Published FAQs are searchable by learners (ranked by question match, then answer match, then helpfulness) and grouped by category; support staff
// write and publish entries; candidates() lists what learners keep asking in tickets (3+ similar subjects in 90 days) that no FAQ answers yet, so the FAQ grows from real demand.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { faqCandidates, faqProblem, rankFaq } from "./a37-sup-rules.js";
const EDIT = [
  "SUPER_ADMIN",
  "COUNSELLOR",
  "REGISTRAR",
  "QA_OFFICER",
  "ICT_ADMIN",
  "PROGRAMME_COORDINATOR",
];
export async function search(q: string, category?: string) {
  const rows = await prisma.faqEntry.findMany({
    where: { published: true, ...(category ? { category } : {}) },
    take: 500,
  });
  return rankFaq(rows, q)
    .slice(0, 30)
    .map((f) => ({
      id: f.id,
      question: f.question,
      answer: f.answer,
      category: f.category,
      pinned: f.pinned,
    }));
}
export async function grouped() {
  const rows = await prisma.faqEntry.findMany({
    where: { published: true },
    orderBy: [{ pinned: "desc" }, { sortOrder: "asc" }, { helpful: "desc" }],
    take: 500,
  });
  const g: Record<string, typeof rows> = {};
  for (const r of rows) (g[r.category] ??= []).push(r);
  return g;
}
export async function rate(id: string, helpful: boolean) {
  const r = await prisma.faqEntry.updateMany({
    where: { id, published: true },
    data: helpful ? { helpful: { increment: 1 } } : { notHelpful: { increment: 1 } },
  });
  return r.count ? { rated: true } : fail(404, "FAQ not found.");
}
export async function save(
  actor: { id: string; role: string },
  f: {
    id?: string;
    question: string;
    answer: string;
    category: string;
    pinned?: boolean;
    published?: boolean;
    sortOrder?: number;
  },
) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = faqProblem(f);
  if (bad) return fail(400, bad);
  const data = {
    question: f.question.trim(),
    answer: f.answer.trim(),
    category: f.category,
    pinned: !!f.pinned,
    published: !!f.published,
    sortOrder: f.sortOrder ?? 100,
    updatedAt: new Date(),
    reviewedAt: new Date(),
  };
  const row = f.id
    ? await prisma.faqEntry.update({ where: { id: f.id }, data })
    : await prisma.faqEntry.create({ data: { ...data, createdById: actor.id } });
  await audit(actor.id, "FAQ_SAVED", "FaqEntry", row.id, { published: data.published });
  return row;
}
export const remove = async (actor: { id: string; role: string }, id: string) => {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  await prisma.faqEntry.delete({ where: { id } });
  await audit(actor.id, "FAQ_REMOVED", "FaqEntry", id);
  return { removed: true };
};
export const listAll = (actor: { role: string }) =>
  EDIT.includes(actor.role)
    ? prisma.faqEntry.findMany({ orderBy: [{ category: "asc" }, { sortOrder: "asc" }], take: 1000 })
    : fail(403, "Not allowed.");
export async function candidates(actor: { role: string }, now = new Date()) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  const ts = await prisma.helpdeskTicket.findMany({
    where: { createdAt: { gt: new Date(now.getTime() - 90 * 86_400_000) } },
    select: { subject: true },
    take: 5000,
  });
  const have = await prisma.faqEntry.findMany({ select: { question: true }, take: 1000 });
  return faqCandidates(
    ts.map((t) => t.subject),
    have.map((h) => h.question),
  );
}
