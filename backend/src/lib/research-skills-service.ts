// A38 LIB032 — research skills materials. The library publishes step-by-step skills guides (finding sources, evaluating them, note-taking, writing a literature review). A learner works through the steps and
// their progress is saved; the guide shows completion and the librarian sees how many learners finished each guide. Guides are authored by librarians and trainers.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { guideProblem, progressPct } from "./a38-lib-rules.js";
const AUTHORS = ["LIBRARIAN", "TRAINER", "SUPER_ADMIN", "QA_OFFICER", "PROGRAMME_COORDINATOR"];
export async function save(
  actor: { id: string; role: string },
  g: {
    kind: string;
    slug: string;
    title: string;
    body: string;
    steps?: string[];
    url?: string;
    published?: boolean;
  },
) {
  if (!AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const steps = g.steps ?? [],
    bad = guideProblem(g.kind, g.slug, g.title, g.body, steps);
  if (bad) return fail(400, bad);
  if (g.url && !/^https:\/\//.test(g.url)) return fail(400, "Links must be https.");
  const data = {
    kind: g.kind,
    title: g.title.trim(),
    body: g.body.trim(),
    steps: steps as never,
    url: g.url ?? null,
    published: g.published ?? true,
  };
  const row = await prisma.libraryGuide.upsert({
    where: { slug: g.slug },
    create: { slug: g.slug, ...data, createdById: actor.id },
    update: data,
  });
  await audit(actor.id, "LIBRARY_GUIDE_SAVED", "LibraryGuide", row.id, { kind: g.kind });
  return row;
}
export const list = async (kind?: string) =>
  prisma.libraryGuide.findMany({
    where: { published: true, ...(kind ? { kind } : {}) },
    orderBy: { title: "asc" },
    take: 200,
    select: { id: true, kind: true, slug: true, title: true, url: true },
  });
export async function open(userId: string, slug: string) {
  const g = await prisma.libraryGuide.findUnique({ where: { slug } });
  if (!g || !g.published) return fail(404, "No such guide.");
  const p = await prisma.libraryGuideProgress.findUnique({
      where: { userId_guideId: { userId, guideId: g.id } },
    }),
    steps = g.steps as string[],
    done = (p?.stepsDone as number[] | undefined) ?? [];
  return {
    ...g,
    progress: {
      done,
      percent: progressPct(done, steps.length),
      completedAt: p?.completedAt ?? null,
    },
  };
}
export async function markStep(
  userId: string,
  slug: string,
  index: number,
  done = true,
  now = new Date(),
) {
  const g = await prisma.libraryGuide.findUnique({ where: { slug } });
  if (!g || !g.published) return fail(404, "No such guide.");
  const steps = g.steps as string[];
  if (!Number.isInteger(index) || index < 0 || index >= steps.length)
    return fail(400, "No such step.");
  const p = await prisma.libraryGuideProgress.findUnique({
      where: { userId_guideId: { userId, guideId: g.id } },
    }),
    cur = new Set((p?.stepsDone as number[] | undefined) ?? []);
  done ? cur.add(index) : cur.delete(index);
  const arr = [...cur].sort((a, b) => a - b),
    pct = progressPct(arr, steps.length);
  await prisma.libraryGuideProgress.upsert({
    where: { userId_guideId: { userId, guideId: g.id } },
    create: {
      userId,
      guideId: g.id,
      stepsDone: arr as never,
      completedAt: pct === 100 ? now : null,
    },
    update: { stepsDone: arr as never, completedAt: pct === 100 ? (p?.completedAt ?? now) : null },
  });
  return { done: arr, percent: pct };
}
export async function completion(actor: { role: string }) {
  if (![...AUTHORS, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const gs = await prisma.libraryGuide.findMany({
    where: { kind: "skills" },
    select: { id: true, title: true },
    take: 200,
  });
  const ps = await prisma.libraryGuideProgress.findMany({
    where: { guideId: { in: gs.map((g) => g.id) } },
    select: { guideId: true, completedAt: true },
    take: 50_000,
  });
  return gs.map((g) => ({
    title: g.title,
    started: ps.filter((p) => p.guideId === g.id).length,
    completed: ps.filter((p) => p.guideId === g.id && p.completedAt).length,
  }));
}
