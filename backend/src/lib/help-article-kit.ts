// A39 ONB — shared mechanics for help articles: seed a starter article without overwriting staff edits, save with a numbered version, open one for a reader, tick tutorial steps, acknowledge a guidance page. Each help feature (a tutorial, a guide, a video…) has its own service on top.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  articleProblem,
  audienceOf,
  isDone,
  markStep,
  nextStepIndex,
  progressPct,
  nextReviewFrom,
  visibleTo,
  versionNoteProblem,
  type ArticleInput,
} from "./a39-onb-rules.js";
export const HELP_AUTHORS = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "REGISTRAR",
  "LIBRARIAN",
  "COUNSELLOR",
  "PRINCIPAL",
];
export type Actor = { id: string; role: string };
export async function ensure(def: ArticleInput, now = new Date()) {
  const have = await prisma.helpArticle.findUnique({ where: { slug: def.slug } });
  if (have) return have;
  const bad = articleProblem(def);
  if (bad) throw Object.assign(new Error(`Starter article ${def.slug}: ${bad}`), { status: 500 });
  const row = await prisma.helpArticle.create({
    data: {
      slug: def.slug,
      kind: def.kind,
      title: def.title,
      summary: def.summary,
      body: def.body,
      audience: (def.audience ?? []) as never,
      steps: (def.steps ?? []) as never,
      mediaUrl: def.mediaUrl ?? null,
      mediaAssetId: def.mediaAssetId ?? null,
      durationSec: def.durationSec ?? null,
      transcript: def.transcript ?? null,
      format: def.format ?? null,
      status: "published",
      ownerId: "system",
      createdById: "system",
      nextReviewAt: nextReviewFrom(now, 180),
    },
  });
  await prisma.helpArticleVersion.create({
    data: {
      articleId: row.id,
      version: 1,
      title: row.title,
      body: row.body,
      steps: row.steps as never,
      note: "Starter content",
      changedById: "system",
    },
  });
  return row;
}
export async function save(
  actor: Actor,
  input: ArticleInput & {
    audience?: string[];
    escalationCategory?: string | null;
    reviewEveryDays?: number;
  },
  note: string,
  now = new Date(),
) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = articleProblem(input);
  if (bad) return fail(400, bad);
  const prev = await prisma.helpArticle.findUnique({ where: { slug: input.slug } });
  const nb = prev ? versionNoteProblem(note) : null;
  if (nb) return fail(400, nb);
  const data = {
    kind: input.kind,
    title: input.title.trim(),
    summary: input.summary.trim(),
    body: input.body,
    audience: (input.audience ?? []) as never,
    steps: (input.steps ?? []) as never,
    mediaUrl: input.mediaUrl ?? null,
    mediaAssetId: input.mediaAssetId ?? null,
    durationSec: input.durationSec ?? null,
    transcript: input.transcript ?? null,
    format: input.format ?? null,
    escalationCategory: input.escalationCategory ?? null,
    updatedAt: now,
    ...(input.reviewEveryDays ? { reviewEveryDays: input.reviewEveryDays } : {}),
  };
  const row = prev
    ? await prisma.helpArticle.update({
        where: { slug: input.slug },
        data: {
          ...data,
          version: prev.version + 1,
          status: prev.status === "published" ? "published" : "draft",
        },
      })
    : await prisma.helpArticle.create({
        data: {
          ...data,
          slug: input.slug,
          ownerId: actor.id,
          createdById: actor.id,
          nextReviewAt: nextReviewFrom(now, input.reviewEveryDays ?? 180),
        },
      });
  await prisma.helpArticleVersion.create({
    data: {
      articleId: row.id,
      version: row.version,
      title: row.title,
      body: row.body,
      steps: row.steps as never,
      note: note.trim() || "First version",
      changedById: actor.id,
      at: now,
    },
  });
  await audit(actor.id, "HELP_ARTICLE_SAVED", "HelpArticle", row.id, {
    slug: row.slug,
    version: row.version,
  });
  return { id: row.id, slug: row.slug, version: row.version, status: row.status };
}
export async function setStatus(actor: Actor, slug: string, status: "published" | "draft") {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.helpArticle.updateMany({ where: { slug }, data: { status } });
  if (!r.count) return fail(404, "No such article.");
  await audit(actor.id, "HELP_ARTICLE_SAVED", "HelpArticle", slug, { status });
  return { slug, status };
}
export async function open(user: Actor, slug: string, kinds?: string[]) {
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  const staff = HELP_AUTHORS.includes(user.role);
  if (!a || (a.status !== "published" && !staff) || (kinds && !kinds.includes(a.kind)))
    return fail(404, "No such help article.");
  if (!staff && !visibleTo({ audience: a.audience as string[] }, user.role))
    return fail(404, "No such help article.");
  const p = await prisma.helpProgress.findUnique({
      where: { userId_articleId: { userId: user.id, articleId: a.id } },
    }),
    steps = a.steps as string[],
    done = (p?.stepsDone ?? []) as number[];
  return {
    id: a.id,
    slug: a.slug,
    kind: a.kind,
    title: a.title,
    summary: a.summary,
    body: a.body,
    steps,
    mediaUrl: a.mediaUrl,
    mediaAssetId: a.mediaAssetId,
    durationSec: a.durationSec,
    transcript: a.transcript,
    format: a.format,
    version: a.version,
    updatedAt: a.updatedAt,
    escalationCategory: a.escalationCategory,
    progress: {
      stepsDone: done,
      pct: steps.length ? progressPct(done, steps.length) : p?.completedAt ? 100 : 0,
      next: nextStepIndex(done, steps.length),
      completedAt: p?.completedAt ?? null,
    },
  };
}
export async function tick(
  user: Actor,
  slug: string,
  index: number,
  done = true,
  now = new Date(),
) {
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a || a.status !== "published") return fail(404, "No such help article.");
  const steps = a.steps as string[];
  if (!steps.length) return fail(400, 'This page has no steps. Use "I have read this".');
  const p = await prisma.helpProgress.findUnique({
    where: { userId_articleId: { userId: user.id, articleId: a.id } },
  });
  let next: number[];
  try {
    next = markStep((p?.stepsDone ?? []) as number[], index, steps.length, done);
  } catch {
    return fail(400, "No such step.");
  }
  const complete = isDone(next, steps.length);
  await prisma.helpProgress.upsert({
    where: { userId_articleId: { userId: user.id, articleId: a.id } },
    create: {
      userId: user.id,
      articleId: a.id,
      stepsDone: next as never,
      completedAt: complete ? now : null,
    },
    update: {
      stepsDone: next as never,
      completedAt: complete ? (p?.completedAt ?? now) : null,
      updatedAt: now,
    },
  });
  return { stepsDone: next, pct: progressPct(next, steps.length), complete };
}
export async function acknowledge(user: Actor, slug: string, now = new Date()) {
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a || a.status !== "published") return fail(404, "No such help article.");
  const p = await prisma.helpProgress.upsert({
    where: { userId_articleId: { userId: user.id, articleId: a.id } },
    create: { userId: user.id, articleId: a.id, stepsDone: [] as never, completedAt: now },
    update: { completedAt: now, updatedAt: now },
  });
  await audit(user.id, "HELP_ACKNOWLEDGED", "HelpArticle", a.id, { slug });
  return { slug, acknowledgedAt: p.completedAt };
}
export async function completionOf(slug: string) {
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a) return null;
  const [started, completed] = await Promise.all([
    prisma.helpProgress.count({ where: { articleId: a.id } }),
    prisma.helpProgress.count({ where: { articleId: a.id, completedAt: { not: null } } }),
  ]);
  return {
    slug,
    started,
    completed,
    completionPct: started ? Math.round((completed / started) * 100) : 0,
  };
}
export const listPublished = (role: string, kind?: string) =>
  prisma.helpArticle
    .findMany({
      where: { status: "published", ...(kind ? { kind } : {}) },
      orderBy: { title: "asc" },
      take: 300,
    })
    .then((rows) => rows.filter((r) => visibleTo({ audience: r.audience as string[] }, role)));
export { audienceOf };
