// A37 REG006 — requirement-to-course mapping. Builds on the register's mapping table: the quality office can map requirements to many courses at once (up to 200 courses × 20 requirements), and every
// course gets a compliance card showing the requirements that apply to it directly, through its unit, or through its programme (inherited), with their status and owner. Trainers can see their own
// courses' cards read-only, so they know what the regulator expects of their class.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { bulkMapProblem, inheritedFor } from "./a37-reg-rules.js";
import { mayRead, mayWrite } from "./reg-core-37.js";
export async function bulkMap(
  actor: { id: string; role: string },
  courseIds: string[],
  requirementIds: string[],
  note?: string,
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const bad = bulkMapProblem(courseIds.length, requirementIds.length);
  if (bad) return fail(400, bad);
  const courses = await prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true },
    }),
    reqs = await prisma.complianceRequirement.findMany({
      where: { id: { in: requirementIds } },
      select: { id: true },
    });
  if (courses.length !== courseIds.length) return fail(404, "One or more courses were not found.");
  if (reqs.length !== requirementIds.length)
    return fail(404, "One or more requirements were not found.");
  const data = courses.flatMap((c) =>
    reqs.map((r) => ({
      requirementId: r.id,
      targetType: "course",
      targetId: c.id,
      targetLabel: c.title,
      note: note?.trim() || null,
      createdById: actor.id,
    })),
  );
  const r = await prisma.complianceMapping.createMany({ data, skipDuplicates: true });
  await audit(actor.id, "COMPLIANCE_COURSES_BULK_MAPPED", "ComplianceMapping", "bulk", {
    courses: courses.length,
    requirements: reqs.length,
    created: r.count,
  });
  return { created: r.count, alreadyMapped: data.length - r.count };
}
export async function card(actor: { id: string; role: string }, courseId: string) {
  const c =
    (await prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        unitId: true,
        unit: { select: { programmeId: true } },
        trainer: { select: { userId: true } },
      },
    })) ?? fail(404, "Course not found.");
  if (!mayRead(actor.role) && c.trainer?.userId !== actor.id)
    return fail(403, "You can only see the compliance card for courses you teach.");
  const maps = await prisma.complianceMapping.findMany({
    where: {
      OR: [
        { targetType: "course", targetId: courseId },
        { targetType: "unit", targetId: c.unitId },
        { targetType: "programme", targetId: c.unit.programmeId },
      ],
    },
    select: { requirementId: true, targetType: true },
    take: 500,
  });
  const inh = inheritedFor(
    maps.filter((m) => m.targetType === "programme").map((m) => m.requirementId),
    maps.filter((m) => m.targetType === "unit").map((m) => m.requirementId),
    maps.filter((m) => m.targetType === "course").map((m) => m.requirementId),
  );
  const reqs = await prisma.complianceRequirement.findMany({
    where: { id: { in: inh.map((i) => i.requirementId) } },
    select: {
      id: true,
      regulator: true,
      requirement: true,
      status: true,
      mandatory: true,
      nextReviewDue: true,
    },
    take: 500,
  });
  const via = new Map(inh.map((i) => [i.requirementId, i.via]));
  return {
    course: { id: c.id, title: c.title },
    requirements: reqs.map((r) => ({ ...r, via: via.get(r.id) })),
    notMet: reqs.filter((r) => r.status !== "met" && r.mandatory).length,
  };
}
export async function coverage(actor: { role: string }) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const courses = await prisma.course.findMany({
      where: { archivedAt: null },
      select: { id: true, title: true, unitId: true, unit: { select: { programmeId: true } } },
      take: 3000,
    }),
    maps = await prisma.complianceMapping.findMany({
      where: { targetType: { in: ["course", "unit", "programme"] } },
      select: { targetType: true, targetId: true },
      take: 50_000,
    });
  const has = new Set(maps.map((m) => `${m.targetType}:${m.targetId}`));
  const bare = courses.filter(
    (c) =>
      !has.has(`course:${c.id}`) &&
      !has.has(`unit:${c.unitId}`) &&
      !has.has(`programme:${c.unit.programmeId}`),
  );
  return {
    courses: courses.length,
    withRequirements: courses.length - bare.length,
    withoutAny: bare.slice(0, 100).map((c) => ({ id: c.id, title: c.title })),
  };
}
