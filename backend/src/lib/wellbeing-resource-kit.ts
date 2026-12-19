// A41 WEL — shared plumbing for WellbeingResource rows (study skills, time management, exam preparation, self-help guides, support services): create, list by kind, record a view.
import { prisma } from "./prisma.js";
import { resourceProblem } from "./a41-wel-rules.js";
import { audit, fail, mustBeRole, type Actor } from "./a41-kit.js";
export const AUTHORS = [
  "COUNSELLOR",
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "LIBRARIAN",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PRINCIPAL",
];
export async function create(
  actor: Actor,
  kind: string,
  o: {
    title: string;
    summary: string;
    body?: string;
    url?: string;
    tags?: string[];
    audience?: string;
    sortOrder?: number;
  },
) {
  mustBeRole(actor, AUTHORS, "Only support and teaching staff add resources.");
  const bad = resourceProblem({ kind, ...o });
  if (bad) return fail(400, bad);
  const dup = await prisma.wellbeingResource.findFirst({
    where: { kind, title: { equals: o.title.trim(), mode: "insensitive" } },
  });
  if (dup) return fail(409, "A resource with that title already exists.");
  const row = await prisma.wellbeingResource.create({
    data: {
      kind,
      title: o.title.trim(),
      summary: o.summary.trim(),
      body: o.body?.trim() || null,
      url: o.url ?? null,
      tags: (o.tags ?? [])
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 8),
      audience: o.audience ?? "all",
      sortOrder: o.sortOrder ?? 0,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "WELLBEING_RESOURCE_ADDED", "WellbeingResource", row.id, { kind });
  return row;
}
export const listKind = (kind: string, audience: string[] = ["all"]) =>
  prisma.wellbeingResource.findMany({
    where: { kind, published: true, audience: { in: audience } },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    take: 200,
  });
export async function retire(actor: Actor, id: string) {
  mustBeRole(actor, AUTHORS);
  const r = await prisma.wellbeingResource.updateMany({
    where: { id },
    data: { published: false, updatedAt: new Date() },
  });
  if (!r.count) return fail(404, "Resource not found.");
  await audit(actor.id, "WELLBEING_RESOURCE_RETIRED", "WellbeingResource", id, {});
  return { retired: true };
}
export const view = async (userId: string, resourceId: string, helpful?: boolean) => {
  if (
    !(await prisma.wellbeingResource.findUnique({
      where: { id: resourceId },
      select: { id: true },
    }))
  )
    return fail(404, "Resource not found.");
  return prisma.wellbeingResourceView.create({
    data: { userId, resourceId, helpful: helpful ?? null },
  });
};
export const audiencesFor = (role: string) =>
  role === "STUDENT" ? ["all", "students"] : ["all", "students", "staff"];
export async function openCategories(userId: string) {
  const s = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!s) return [];
  return (
    await prisma.academicDifficultyReport.findMany({
      where: { studentId: s.id, status: { not: "resolved" } },
      select: { category: true },
      take: 20,
    })
  ).map((r) => r.category);
}
