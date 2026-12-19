// A41 PORT — shared helpers: load an item with its owner, decide who may act as reviewer, write the access log.
import { prisma } from "./prisma.js";
import { reviewerMayOpen } from "./portfolio-review-service.js";
import { fail, type Actor } from "./a41-kit.js";
export async function itemOf(id: string) {
  const it = await prisma.portfolioItem.findUnique({
    where: { id },
    include: { student: { select: { id: true, userId: true, fullName: true } } },
  });
  return it ?? fail(404, "Portfolio item not found.");
}
export async function ownItem(actor: Actor, id: string) {
  const it = await itemOf(id);
  if (it.student.userId !== actor.id) return fail(403, "That item is not in your portfolio.");
  return it;
}
export const mayReview = (actor: Actor, studentId: string) => reviewerMayOpen(actor, studentId);
export async function logAccess(
  viewer: Actor,
  studentId: string,
  itemId: string | null,
  via: string,
  action: string,
) {
  await prisma.portfolioAccessLog
    .create({
      data: { studentId, itemId, viewerUserId: viewer.id, viewerRole: viewer.role, via, action },
    })
    .catch(() => undefined);
}
export async function studentOfUser(userId: string) {
  return (
    (await prisma.student.findUnique({
      where: { userId },
      select: { id: true, userId: true, fullName: true, programmeId: true },
    })) ?? fail(403, "This is for enrolled learners.")
  );
}
export const isAssessorFor = async (userId: string, competencyId: string | null) =>
  !!competencyId &&
  !!(await prisma.competencyAssessor.findUnique({
    where: { competencyId_userId: { competencyId, userId } },
  }));
