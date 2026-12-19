// A34 TRN047 — teaching-resource sharing: a trainer shares a link or content privately, with their department or with all trainers; others browse what they may see, and copy a resource into their own collection (the original keeps a copy count).
import { prisma } from "./prisma.js";
import { canViewResource, copyProblem, resourceProblem } from "./a34-trn-rules.js";
import { audit, fail } from "./a34-kit.js";

type Actor = { id: string; role: string };
async function sameDept(a: string, b: string) {
  if (a === b) return true;
  const [x, y] = await Promise.all([
    prisma.trainer
      .findUnique({ where: { userId: a }, select: { department: true } as never })
      .catch(() => null),
    prisma.trainer
      .findUnique({ where: { userId: b }, select: { department: true } as never })
      .catch(() => null),
  ]);
  const dx = (x as { department?: string | null } | null)?.department,
    dy = (y as { department?: string | null } | null)?.department;
  return !!dx && dx === dy;
}
export async function shareResource(
  input: {
    title: string;
    kind: string;
    url?: string | null;
    body?: string | null;
    visibility: string;
    courseId?: string | null;
    tags?: string[];
  },
  actor: Actor,
) {
  if (actor.role !== "TRAINER") fail(403, "Only trainers share teaching resources.");
  const tags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const bad = resourceProblem({ ...input, tags });
  if (bad) fail(400, bad);
  const row = await prisma.teachingResource.create({
    data: {
      ownerUserId: actor.id,
      title: input.title.trim(),
      kind: input.kind,
      url: input.url ?? null,
      body: input.body?.trim() || null,
      visibility: input.visibility,
      courseId: input.courseId ?? null,
      tags: tags as unknown as object,
    },
  });
  await audit(actor.id, "TEACHING_RESOURCE_SHARED", "TeachingResource", row.id, {
    visibility: input.visibility,
  });
  return row;
}
export async function setVisibility(id: string, visibility: string, actor: Actor) {
  const r = await prisma.teachingResource.findUnique({ where: { id } });
  if (!r || r.ownerUserId !== actor.id) return fail(404, "Resource not found.");
  const bad = resourceProblem({
    title: r.title,
    kind: r.kind,
    url: r.url,
    body: r.body,
    visibility,
    tags: r.tags as string[],
  });
  if (bad) fail(400, bad);
  return prisma.teachingResource.update({ where: { id }, data: { visibility } });
}
export async function browse(
  actor: Actor,
  filter: { q?: string; kind?: string; tag?: string } = {},
) {
  const rows = await prisma.teachingResource.findMany({
    where: {
      archivedAt: null,
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.q ? { title: { contains: filter.q, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const out = [];
  for (const r of rows) {
    if (
      filter.tag &&
      !(r.tags as string[]).some((t) => t.toLowerCase() === filter.tag!.toLowerCase())
    )
      continue;
    if (
      canViewResource(r, {
        id: actor.id,
        role: actor.role,
        sameDepartmentAsOwner:
          r.visibility === "department" ? await sameDept(actor.id, r.ownerUserId) : false,
      })
    )
      out.push({ ...r, mine: r.ownerUserId === actor.id });
    if (out.length >= 100) break;
  }
  return out;
}
export async function copyResource(id: string, actor: Actor) {
  if (actor.role !== "TRAINER") fail(403, "Only trainers copy resources.");
  const r = await prisma.teachingResource.findUnique({ where: { id } });
  if (!r) return fail(404, "Resource not found.");
  const may = canViewResource(r, {
    id: actor.id,
    role: actor.role,
    sameDepartmentAsOwner:
      r.visibility === "department" ? await sameDept(actor.id, r.ownerUserId) : false,
  });
  const bad = copyProblem(r, actor.id, may);
  if (bad) fail(may ? 409 : 404, bad);
  const [copy] = await prisma.$transaction([
    prisma.teachingResource.create({
      data: {
        ownerUserId: actor.id,
        title: `${r.title} (copy)`.slice(0, 120),
        kind: r.kind,
        url: r.url,
        body: r.body,
        visibility: "private",
        tags: r.tags as unknown as object,
        copiedFromId: r.id,
      },
    }),
    prisma.teachingResource.update({ where: { id: r.id }, data: { copies: { increment: 1 } } }),
  ]);
  await audit(actor.id, "TEACHING_RESOURCE_COPIED", "TeachingResource", copy.id, { from: r.id });
  return copy;
}
export async function archiveResource(id: string, actor: Actor) {
  const r = await prisma.teachingResource.findUnique({ where: { id } });
  if (!r || (r.ownerUserId !== actor.id && actor.role !== "SUPER_ADMIN"))
    return fail(404, "Resource not found.");
  await prisma.teachingResource.update({ where: { id }, data: { archivedAt: new Date() } });
  return { archived: true };
}
