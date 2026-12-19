// A20 (SIM026) — Lab completion synchronisation. `db` is injected (no prisma import) so the handler is testable.
// VBL tells us a student finished the whole practical component for a unit. The event is tied to a real student and unit
// (it used to be audited against "unknown" and lost on a bad id), stored as a VirtualLabActivity so progress and the
// activity feed show it, and the student is told once. It changes no grade or status: grades only move through approval.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type CompletionEvent = {
  eventId: string;
  portalStudentId?: string;
  registrationNumber?: string;
  unitId?: string;
  competenciesCompleted?: number;
  completedAt?: string;
};

/** Short human summary for a completion activity row. */
export function completionSummary(competencies?: number): string {
  return typeof competencies === "number" && competencies > 0
    ? `Completed the practical component (${competencies} competenc${competencies === 1 ? "y" : "ies"}).`
    : "Completed the practical component.";
}

export async function handleSimulationCompleted(db: Db, event: CompletionEvent): Promise<void> {
  const student = event.portalStudentId
    ? await db.student.findUnique({ where: { id: event.portalStudentId } })
    : event.registrationNumber
      ? await db.student.findUnique({ where: { studentNumber: event.registrationNumber } })
      : null;
  if (!student)
    throw new Error(`No matching student for simulation.completed (eventId=${event.eventId})`);
  if (!event.unitId)
    throw new Error(`simulation.completed is missing unitId (eventId=${event.eventId})`);
  const already = await db.virtualLabActivity.findUnique({
    where: { sourceEventId: event.eventId },
  });
  const occurred = event.completedAt ? new Date(event.completedAt) : new Date();
  await db.virtualLabActivity.upsert({
    where: { sourceEventId: event.eventId },
    create: {
      studentId: student.id,
      unitId: event.unitId,
      activityType: "simulation.completed",
      entityType: "Unit",
      entityRef: event.unitId,
      summary: completionSummary(event.competenciesCompleted),
      occurredAt: Number.isNaN(occurred.getTime()) ? new Date() : occurred,
      sourceEventId: event.eventId,
    },
    update: {},
  });
  if (already) return; // redelivery: nothing more to do
  await db.auditLog.create({
    data: {
      userId: null,
      action: "VBL_SIMULATION_COMPLETED",
      entityType: "Student",
      entityId: student.id,
      metadata: { unitId: event.unitId, competenciesCompleted: event.competenciesCompleted },
    },
  });
  if (student.userId) {
    await db.notification
      .create({
        data: {
          userId: student.userId,
          channel: "in_app",
          title: "Practical component completed",
          body: "The Virtual Business Lab reports that you have finished the practical component for a unit. Your trainer will review your results.",
          sentAt: new Date(),
        },
      })
      .catch((err: unknown) => console.error("Failed to notify student of Lab completion", err));
  }
}
