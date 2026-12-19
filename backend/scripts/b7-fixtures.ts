// B7 flow fixtures: create the minimum academic records the flows need. Safe to call repeatedly.
import { prisma } from "../src/lib/prisma.js";

export const day = (n: number) => new Date(Date.now() + n * 86_400_000);
export async function userId(role: string, email?: string) {
  const u = await prisma.user.findFirst({
    where: email ? { email } : { role: role as never, isActive: true },
    select: { id: true },
  });
  if (!u) throw new Error(`no user ${role}`);
  return u.id;
}
export async function trainerRow() {
  const uid = await userId("TRAINER");
  return prisma.trainer.upsert({
    where: { userId: uid },
    create: { userId: uid, fullName: "Trainer Seed" },
    update: {},
  });
}
export async function courseFixture(title = "B7 Fixture Course") {
  const st = await prisma.student.findFirst({ select: { programmeId: true } });
  const t = await trainerRow();
  let unit = await prisma.unit.findFirst({ where: { code: "B7-FIX" } });
  if (!unit)
    unit = await prisma.unit.create({
      data: {
        programmeId: st!.programmeId,
        code: "B7-FIX",
        title: "B7 fixture unit",
        semester: 1,
        learningOutcomes: [],
      },
    });
  let course = await prisma.course.findFirst({ where: { title, unitId: unit.id } });
  if (!course)
    course = await prisma.course.create({
      data: { unitId: unit.id, title, trainerId: t.id, publishedAt: new Date() } as never,
    });
  return { course, unit, trainer: t };
}
