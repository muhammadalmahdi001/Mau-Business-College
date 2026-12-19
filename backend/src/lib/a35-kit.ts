// A35 — shared helpers; re-exports the A34 kit so A35 services import from one place.
export * from "./a34-kit.js";
import { prisma } from "./prisma.js";
export const QA_OVERSIGHT = [
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
];
export const activeUsersWithRole = async (role: string, take = 20) =>
  (
    await prisma.user.findMany({
      where: { role: role as never, isActive: true },
      select: { id: true },
      take,
    })
  ).map((u) => u.id);
export const displayName = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { fullName: true } }))?.fullName ??
  (await prisma.trainer.findUnique({ where: { userId }, select: { fullName: true } }))?.fullName ??
  "User";
