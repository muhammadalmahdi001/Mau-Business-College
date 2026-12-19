// A33 ASN035 — anonymous marking: students see feedback from "Your marker" rather than a named trainer (protects markers on contested results). The audit trail still records who marked.
import { prisma } from "./prisma.js";
import { studentFeedbackView } from "./a33-assignment-rules.js";
import { audit, teachingAssignment } from "./a33-kit.js";

export async function setAnonymousMarkers(
  assignmentId: string,
  anonymous: boolean,
  actor: { id: string; role: string },
) {
  await teachingAssignment(actor, assignmentId);
  const row = await prisma.assignmentMarkingMode.upsert({
    where: { assignmentId },
    create: { assignmentId, anonymousMarkers: anonymous, setById: actor.id },
    update: { anonymousMarkers: anonymous, setById: actor.id },
  });
  await audit(
    actor.id,
    anonymous ? "ASSIGNMENT_ANON_MARKERS_ON" : "ASSIGNMENT_ANON_MARKERS_OFF",
    "Assignment",
    assignmentId,
  );
  return row;
}
export async function isAnonymousMarking(assignmentId: string) {
  return (
    (
      await prisma.assignmentMarkingMode.findUnique({
        where: { assignmentId },
        select: { anonymousMarkers: true },
      })
    )?.anonymousMarkers === true
  );
}
/** Hook for any student-facing submission view. */
export async function studentView<T extends { gradedById?: string | null }>(
  assignmentId: string,
  row: T,
) {
  return studentFeedbackView(row, await isAnonymousMarking(assignmentId));
}
