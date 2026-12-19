// A39 ONB019 — help-content revision history. Every save of a help article keeps a numbered version with who changed it and a note saying what changed (starter text is version 1). history() lists versions, compare() says how many lines were added and removed between two, and restore() brings an old version back as a NEW version (history is never rewritten), so a bad edit is undone without losing anything.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { lineDiff, versionNoteProblem } from "./a39-onb-rules.js";
import { HELP_AUTHORS, type Actor } from "./help-article-kit.js";
const art = (slug: string) => prisma.helpArticle.findUnique({ where: { slug } });
export async function history(actor: Actor, slug: string) {
  if (!HELP_AUTHORS.includes(actor.role) && actor.role !== "AUDITOR")
    return fail(403, "Not allowed.");
  const a = await art(slug);
  if (!a) return fail(404, "No such article.");
  return {
    slug,
    current: a.version,
    versions: await prisma.helpArticleVersion.findMany({
      where: { articleId: a.id },
      orderBy: { version: "desc" },
      select: { version: true, title: true, note: true, changedById: true, at: true },
      take: 100,
    }),
  };
}
export async function compare(actor: Actor, slug: string, from: number, to: number) {
  if (!HELP_AUTHORS.includes(actor.role) && actor.role !== "AUDITOR")
    return fail(403, "Not allowed.");
  const a = await art(slug);
  if (!a) return fail(404, "No such article.");
  const [x, y] = await Promise.all([
    prisma.helpArticleVersion.findUnique({
      where: { articleId_version: { articleId: a.id, version: from } },
    }),
    prisma.helpArticleVersion.findUnique({
      where: { articleId_version: { articleId: a.id, version: to } },
    }),
  ]);
  if (!x || !y) return fail(404, "Version not found.");
  return {
    from,
    to,
    titleChanged: x.title !== y.title,
    ...lineDiff(x.body, y.body),
    stepsChanged: JSON.stringify(x.steps) !== JSON.stringify(y.steps),
  };
}
export async function restore(
  actor: Actor,
  slug: string,
  version: number,
  note: string,
  now = new Date(),
) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = versionNoteProblem(note);
  if (bad) return fail(400, bad);
  const a = await art(slug);
  if (!a) return fail(404, "No such article.");
  const old = await prisma.helpArticleVersion.findUnique({
    where: { articleId_version: { articleId: a.id, version } },
  });
  if (!old) return fail(404, "Version not found.");
  if (old.version === a.version) return fail(409, "That is already the current version.");
  const next = a.version + 1;
  await prisma.helpArticle.update({
    where: { id: a.id },
    data: {
      title: old.title,
      body: old.body,
      steps: old.steps as never,
      version: next,
      updatedAt: now,
    },
  });
  await prisma.helpArticleVersion.create({
    data: {
      articleId: a.id,
      version: next,
      title: old.title,
      body: old.body,
      steps: old.steps as never,
      note: `Restored version ${version}: ${note.trim()}`,
      changedById: actor.id,
      at: now,
    },
  });
  await audit(actor.id, "HELP_ARTICLE_RESTORED", "HelpArticle", a.id, {
    restored: version,
    now: next,
  });
  return { slug, version: next, restoredFrom: version };
}
