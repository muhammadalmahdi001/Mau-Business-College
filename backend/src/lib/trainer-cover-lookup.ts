// A34 TRN046 — tiny lookup kept free of other imports so course-access.ts can ask "does this user currently cover this course?" without a cycle.
import { prisma } from "./prisma.js";
export async function hasActiveCover(
  userId: string,
  courseId: string,
  now = new Date(),
): Promise<boolean> {
  return !!(await prisma.trainerHandover
    .findFirst({
      where: {
        courseId,
        toUserId: userId,
        status: "scheduled",
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      select: { id: true },
    })
    .catch(() => null));
}
