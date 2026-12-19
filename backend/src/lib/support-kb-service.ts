// A30 SUP022 — support knowledge base service.
import { prisma } from "./prisma.js";
import { checkArticle, normaliseTags, rankArticles } from "./support-kb-rules.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export async function searchPublished(q: string, category?: string) {
  const rows = await prisma.supportArticle.findMany({
    where: { published: true, ...(category ? { category } : {}) },
    select: {
      id: true,
      title: true,
      body: true,
      category: true,
      tags: true,
      helpful: true,
      notHelpful: true,
    },
    take: 500,
  });
  const text = q.trim();
  const hits = text
    ? rankArticles(rows, text)
    : rows.sort((a, b) => b.helpful - a.helpful).slice(0, 10);
  return hits.map((h) => ({
    id: h.id,
    title: h.title,
    category: h.category,
    tags: h.tags,
    excerpt: h.body.slice(0, 220),
  }));
}

export async function readArticle(id: string) {
  const a = await prisma.supportArticle.findFirst({ where: { id, published: true } });
  if (!a) fail(404, "Article not found.");
  await prisma.supportArticle.update({ where: { id }, data: { views: { increment: 1 } } });
  return { id: a.id, title: a.title, body: a.body, category: a.category, tags: a.tags };
}

export async function rateArticle(id: string, helpful: boolean) {
  const a = await prisma.supportArticle.findFirst({
    where: { id, published: true },
    select: { id: true },
  });
  if (!a) fail(404, "Article not found.");
  await prisma.supportArticle.update({
    where: { id },
    data: helpful ? { helpful: { increment: 1 } } : { notHelpful: { increment: 1 } },
  });
  return { ok: true };
}

export async function listAll() {
  return prisma.supportArticle.findMany({ orderBy: { updatedAt: "desc" }, take: 300 });
}

export async function saveArticle(
  input: {
    id?: string;
    title: string;
    body: string;
    category?: string;
    tags?: string[];
    published?: boolean;
  },
  actorId: string,
) {
  const bad = checkArticle(input);
  if (bad) fail(400, bad);
  const data = {
    title: input.title.trim(),
    body: input.body.trim(),
    category: input.category ?? "general",
    tags: normaliseTags(input.tags),
    published: !!input.published,
  };
  const row = input.id
    ? await prisma.supportArticle.update({ where: { id: input.id }, data })
    : await prisma.supportArticle.create({ data: { ...data, createdById: actorId } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: input.id ? "SUPPORT_ARTICLE_UPDATED" : "SUPPORT_ARTICLE_CREATED",
      entityType: "SupportArticle",
      entityId: row.id,
    },
  });
  return row;
}

export async function removeArticle(id: string, actorId: string) {
  await prisma.supportArticle.delete({ where: { id } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "SUPPORT_ARTICLE_DELETED",
      entityType: "SupportArticle",
      entityId: id,
    },
  });
}

// Gaps: articles students keep rating unhelpful, for the editor to rewrite.
export async function weakArticles() {
  const rows = await prisma.supportArticle.findMany({
    where: { published: true, notHelpful: { gt: 0 } },
    orderBy: { notHelpful: "desc" },
    take: 10,
  });
  return rows.filter((r) => r.notHelpful > r.helpful);
}
