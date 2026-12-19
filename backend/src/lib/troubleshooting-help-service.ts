// A39 ONB013 — troubleshooting guides in the help centre. Lists the published guided troubleshooting flows (A37) alongside troubleshooting articles staff write, grouped by problem area and filtered to what the reader's role can use; records "did this solve it?" per article; and surfaces the flows that most often end in escalation so the guide behind them can be rewritten.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { visibleTo } from "./a39-onb-rules.js";
type Actor = { id: string; role: string };
const VIEW = ["SUPER_ADMIN", "QA_OFFICER", "ICT_ADMIN", "COUNSELLOR", "REGISTRAR"];
export async function guides(user: Actor, category?: string) {
  const [flows, articles] = await Promise.all([
    prisma.troubleshootFlow.findMany({
      where: { published: true, ...(category ? { category } : {}) },
      orderBy: { title: "asc" },
      take: 100,
    }),
    prisma.helpArticle.findMany({
      where: { kind: "troubleshooting", status: "published" },
      orderBy: { title: "asc" },
      take: 100,
    }),
  ]);
  const items = [
    ...flows.map((f) => ({
      type: "flow" as const,
      slug: f.slug,
      title: f.title,
      category: f.category,
    })),
    ...articles
      .filter((a) => visibleTo({ audience: a.audience as string[] }, user.role))
      .map((a) => ({
        type: "article" as const,
        slug: a.slug,
        title: a.title,
        category: a.escalationCategory ?? "technical",
      })),
  ].filter((i) => !category || i.category === category);
  const byCategory: Record<string, typeof items> = {};
  for (const i of items) (byCategory[i.category] ??= []).push(i);
  return { count: items.length, byCategory };
}
export async function feedback(user: Actor, slug: string, helpful: boolean, comment?: string) {
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a || a.status !== "published") return fail(404, "No such guide.");
  await prisma.helpFeedback.upsert({
    where: { articleId_userId: { articleId: a.id, userId: user.id } },
    create: { articleId: a.id, userId: user.id, helpful, comment: comment?.slice(0, 500) ?? null },
    update: { helpful, comment: comment?.slice(0, 500) ?? null, at: new Date() },
  });
  return { recorded: true };
}
export async function weakSpots(actor: { role: string }, days = 90, now = new Date()) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const since = new Date(now.getTime() - days * 86_400_000);
  const runs = await prisma.troubleshootRun
    .findMany({
      where: { createdAt: { gte: since } },
      select: { flowId: true, outcome: true },
      take: 20_000,
    })
    .catch(() => [] as { flowId: string; outcome: string }[]);
  const by = new Map<string, { total: number; escalated: number }>();
  for (const r of runs) {
    const a = by.get(r.flowId) ?? { total: 0, escalated: 0 };
    a.total++;
    if (r.outcome === "escalated") a.escalated++;
    by.set(r.flowId, a);
  }
  const flows = await prisma.troubleshootFlow.findMany({
    where: { id: { in: [...by.keys()] } },
    select: { id: true, slug: true, title: true },
  });
  const fb = await prisma.helpFeedback.groupBy({
    by: ["articleId", "helpful"],
    _count: { _all: true },
  });
  const arts = await prisma.helpArticle.findMany({
    where: { id: { in: [...new Set(fb.map((f) => f.articleId))] }, kind: "troubleshooting" },
    select: { id: true, slug: true, title: true },
  });
  return {
    flows: flows
      .map((f) => ({
        ...f,
        ...by.get(f.id)!,
        escalationPct: Math.round((by.get(f.id)!.escalated / by.get(f.id)!.total) * 100),
      }))
      .filter((f) => f.total >= 5)
      .sort((a, b) => b.escalationPct - a.escalationPct)
      .slice(0, 10),
    articles: arts
      .map((a) => ({
        ...a,
        helpful: fb.find((f) => f.articleId === a.id && f.helpful)?._count._all ?? 0,
        notHelpful: fb.find((f) => f.articleId === a.id && !f.helpful)?._count._all ?? 0,
      }))
      .filter((a) => a.notHelpful > a.helpful),
  };
}
