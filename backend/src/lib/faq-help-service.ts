// A39 ONB014 — frequently asked questions in the help centre. Builds on the A37 FAQ store: forRole() returns the published questions that apply to the reader's role (fee questions are not shown to trainers, administration questions not to learners), pinned first; ask() lets a signed-in person propose a question the FAQ does not answer, which lands in the staff candidate list as a draft; unanswered() shows staff what people asked in the last 30 days.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { faqRelevant } from "./a39-onb-rules.js";
type Actor = { id: string; role: string };
const STAFF = [
  "SUPER_ADMIN",
  "COUNSELLOR",
  "REGISTRAR",
  "QA_OFFICER",
  "ICT_ADMIN",
  "PROGRAMME_COORDINATOR",
];
export async function forRole(user: Actor) {
  const rows = await prisma.faqEntry.findMany({
    where: { published: true },
    orderBy: [{ pinned: "desc" }, { sortOrder: "asc" }, { helpful: "desc" }],
    take: 500,
  });
  const mine = rows.filter((r) => faqRelevant(r.category, user.role));
  const g: Record<string, { id: string; question: string; answer: string; pinned: boolean }[]> = {};
  for (const r of mine)
    (g[r.category] ??= []).push({
      id: r.id,
      question: r.question,
      answer: r.answer,
      pinned: r.pinned,
    });
  return { count: mine.length, categories: g };
}
export async function ask(user: Actor, question: string, category = "general") {
  const q = question.trim();
  if (q.length < 10 || q.length > 300)
    return fail(400, "Write your question in 10 to 300 characters.");
  if (!/[a-z]/i.test(q)) return fail(400, "Write your question in words.");
  const dup = await prisma.faqEntry.findFirst({
    where: { question: { equals: q, mode: "insensitive" } },
  });
  if (dup) return { exists: true, id: dup.id, published: dup.published };
  const recent = await prisma.faqEntry.count({
    where: {
      createdById: user.id,
      published: false,
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
    },
  });
  if (recent >= 3)
    return fail(429, "You have asked three questions today. Please wait for an answer.");
  const row = await prisma.faqEntry.create({
    data: {
      question: q,
      answer: "(awaiting an answer from staff)",
      category,
      published: false,
      createdById: user.id,
    },
  });
  await audit(user.id, "FAQ_QUESTION_ASKED", "FaqEntry", row.id);
  return { exists: false, id: row.id, published: false };
}
export async function unanswered(actor: { role: string }, now = new Date()) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.faqEntry.findMany({
    where: {
      published: false,
      answer: "(awaiting an answer from staff)",
      createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, question: true, category: true, createdAt: true },
    take: 100,
  });
}
