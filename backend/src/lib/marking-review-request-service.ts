// A40 APL003 — assignment marking review requests. A learner asks for their marked assignment to be looked at again: eligibility and the window are checked (all problems listed), the request is filed as a result appeal on the assignment, and an independent second reviewer — never the marker or a trainer on the course — is assigned automatically when the registrar is not a conflict.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { forAssignment } from "./appeal-eligibility-service.js";
import { fileAssignmentAppeal } from "./exam-service.js";
import { rank } from "./independent-reviewer-assignment-service.js";
import { pickReviewer } from "./a40-apl-rules.js";
import { assign } from "./appeal-case-assignment-service.js";
type Actor = { id: string; role: string };
export async function request(
  user: Actor,
  o: { assignmentId: string; reason: string; evidenceUrl?: string },
  now = new Date(),
) {
  const e = (await forAssignment(user.id, o.assignmentId, now)) as {
    eligible: boolean;
    problems: string[];
  };
  if (!e.eligible) return fail(409, e.problems.join(" "));
  const appeal = await fileAssignmentAppeal(user, o);
  const ranking = await rank(appeal.id),
    pick = ranking ? pickReviewer(ranking) : null;
  let reviewer: string | null = null;
  if (pick) {
    const sys =
      (await prisma.user.findFirst({
        where: { role: "REGISTRAR", isActive: true },
        select: { id: true },
      })) ??
      (await prisma.user.findFirst({
        where: { role: "SUPER_ADMIN", isActive: true },
        select: { id: true },
      }));
    if (sys) {
      await assign({ id: sys.id, role: "REGISTRAR" }, appeal.id, pick.id, "independent", now)
        .then(() => {
          reviewer = pick.id;
        })
        .catch(() => undefined);
    }
  }
  return {
    appeal,
    independentReviewerAssigned: !!reviewer,
    deadline: (e as unknown as { deadline: unknown }).deadline,
  };
}
export const status = async (user: Actor, appealId: string) => {
  const st = await prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
  const a = st
    ? await prisma.appeal.findFirst({ where: { id: appealId, studentId: st.id } })
    : null;
  if (!a) return fail(404, "Request not found.");
  const c = await prisma.appealCase.findFirst({
    where: { appealId },
    orderBy: { assignedAt: "desc" },
    select: { status: true, dueAt: true, kind: true },
  });
  return { id: a.id, status: a.status, outcome: a.outcome, decision: a.decision, review: c };
};
