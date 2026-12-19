// A39 ONB016 — role-specific help content. home() builds the help front page for the signed-in role: the tutorials they have not finished (first), what they have started, and everything else ordered by type — learners see learner guides, trainers see teaching guides, administrators see operations guides. Staff can change who an article is for with setAudience().
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { AUDIENCES, feedFor } from "./a39-onb-rules.js";
import { HELP_AUTHORS, type Actor } from "./help-article-kit.js";
import { seedStarter } from "./help-seed.js";
export async function home(user: Actor) {
  await seedStarter();
  const arts = await prisma.helpArticle.findMany({ where: { status: "published" }, take: 500 });
  const prog = await prisma.helpProgress.findMany({ where: { userId: user.id }, take: 1000 });
  const byId = new Map(arts.map((a) => [a.id, a]));
  const pct: Record<string, number> = {};
  for (const p of prog) {
    const a = byId.get(p.articleId);
    if (!a) continue;
    const total = (a.steps as string[]).length;
    pct[a.slug] = p.completedAt
      ? 100
      : total
        ? Math.round((new Set(p.stepsDone as number[]).size / total) * 100)
        : 0;
  }
  return feedFor(
    user.role,
    arts.map((a) => ({
      slug: a.slug,
      kind: a.kind,
      title: a.title,
      summary: a.summary,
      audience: a.audience as string[],
      updatedAt: a.updatedAt,
    })),
    pct,
  );
}
export async function setAudience(actor: Actor, slug: string, audience: string[]) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  for (const a of audience)
    if (!(AUDIENCES as readonly string[]).includes(a))
      return fail(400, `Audience is ${AUDIENCES.join(", ")} (empty means everyone).`);
  const r = await prisma.helpArticle.updateMany({
    where: { slug },
    data: { audience: audience as never },
  });
  if (!r.count) return fail(404, "No such article.");
  await audit(actor.id, "HELP_AUDIENCE_SET", "HelpArticle", slug, { audience });
  return { slug, audience };
}
