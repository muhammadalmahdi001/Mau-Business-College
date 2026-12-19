// A14 (COM007/COM008) — display names for user ids. `User` has no name column (names live on the Student, Trainer and
// StaffProfile rows), but the messaging code selected `fullName` from User, which Prisma rejects: sending a direct
// message and loading the inbox both failed at runtime. Forum posts by staff who are neither student nor trainer
// (department heads, registrar, admins) also showed as "Former member".
import { prisma } from "./prisma.js";

export type PersonName = { name: string; staff: boolean };

export async function namesForUsers(userIds: string[]): Promise<Map<string, PersonName>> {
  const ids = [...new Set(userIds)];
  const out = new Map<string, PersonName>();
  if (ids.length === 0) return out;
  const [students, trainers, staff] = await Promise.all([
    prisma.student.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, fullName: true },
    }),
    prisma.trainer.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, fullName: true },
    }),
    prisma.staffProfile.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, fullName: true },
    }),
  ]);
  for (const s of students) out.set(s.userId, { name: s.fullName, staff: false });
  for (const s of staff) out.set(s.userId, { name: s.fullName, staff: true });
  for (const t of trainers) out.set(t.userId, { name: t.fullName, staff: true });
  return out;
}
