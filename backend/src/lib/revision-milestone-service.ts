// A41 GAM005 — revision milestones. Staff set milestones ("attend 5 revision sessions"); a revision session counts when it has taken place (a study event of kind revision that ended). Reaching a milestone is recorded once, pays its reward points and triggers a celebration (if the learner allows them).
import { prisma } from "./prisma.js";
import * as kit from "./milestone-kit.js";
import type { Actor } from "./a41-kit.js";
const attended = async (userId: string, courseId: string | null, now = new Date()) =>
  prisma.studyEvent.count({
    where: { userId, kind: "revision", endsAt: { lte: now }, ...(courseId ? { courseId } : {}) },
  });
export const define = (
  actor: Actor,
  o: { courseId?: string; title: string; threshold: number; rewardPoints: number },
) => kit.define(actor, "revision", o);
export const mine = (actor: Actor) =>
  kit.listWithProgress(actor, "revision", (courseId, _sid, uid) => attended(uid, courseId));
export const check = (student: { id: string; userId: string }, courseId: string | null) =>
  kit.award(student, "revision", courseId, (c) => attended(student.userId, c));
export const sessionsAttended = attended;
