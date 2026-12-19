// A34 TRN044 — trainer reflection and self-evaluation: private reflective-practice entries (optionally about a course) with tags and a mood score, writing prompts, and a summary that nudges after 30 quiet days. Only the author reads them.
import { prisma } from "./prisma.js";
import { REFLECTION_PROMPTS, reflectionProblem, reflectionSummary } from "./a34-trn-rules.js";
import { audit, fail, teachingCourse } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function addReflection(
  input: { body: string; courseId?: string | null; tags?: string[]; mood?: number | null },
  actor: Actor,
) {
  if (actor.role !== "TRAINER") fail(403, "Reflection journals are for trainers.");
  const tags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const bad = reflectionProblem({ body: input.body, tags, mood: input.mood });
  if (bad) fail(400, bad);
  if (input.courseId) await teachingCourse(actor, input.courseId);
  const row = await prisma.trainerReflection.create({
    data: {
      trainerUserId: actor.id,
      courseId: input.courseId ?? null,
      body: input.body.trim(),
      tags: tags as unknown as object,
      mood: input.mood ?? null,
    },
  });
  await audit(actor.id, "TRAINER_REFLECTION_ADDED", "TrainerReflection", row.id, {
    courseId: input.courseId ?? null,
  });
  return row;
}
export async function listReflections(
  actor: Actor,
  filter: { courseId?: string; tag?: string } = {},
) {
  const rows = await prisma.trainerReflection.findMany({
    where: { trainerUserId: actor.id, ...(filter.courseId ? { courseId: filter.courseId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return filter.tag
    ? rows.filter((r) =>
        (r.tags as string[]).some((t) => t.toLowerCase() === filter.tag!.toLowerCase()),
      )
    : rows;
}
export async function updateReflection(
  id: string,
  patch: { body?: string; tags?: string[]; mood?: number | null },
  actor: Actor,
) {
  const r = await prisma.trainerReflection.findUnique({ where: { id } });
  if (!r || r.trainerUserId !== actor.id) return fail(404, "Entry not found.");
  const next = {
    body: patch.body ?? r.body,
    tags: patch.tags ?? (r.tags as string[]),
    mood: patch.mood === undefined ? r.mood : patch.mood,
  };
  const bad = reflectionProblem(next);
  if (bad) fail(400, bad);
  return prisma.trainerReflection.update({
    where: { id },
    data: { body: next.body.trim(), tags: next.tags as unknown as object, mood: next.mood },
  });
}
export async function deleteReflection(id: string, actor: Actor) {
  const r = await prisma.trainerReflection.findUnique({ where: { id } });
  if (!r || r.trainerUserId !== actor.id) return fail(404, "Entry not found.");
  await prisma.trainerReflection.delete({ where: { id } });
  return { deleted: true };
}
export async function reflectionOverview(actor: Actor) {
  const rows = await prisma.trainerReflection.findMany({
    where: { trainerUserId: actor.id },
    select: { tags: true, mood: true, createdAt: true },
    take: 1000,
  });
  return {
    prompts: REFLECTION_PROMPTS,
    ...reflectionSummary(
      rows.map((r) => ({ ...r, tags: r.tags as string[] })),
      new Date(),
    ),
  };
}
