// A13 — the students currently enrolled in a unit (withdrawn students left out, one row per person).
// Moved out of routes/lms-extras.ts so the gradebook service and the routes use the same definition.
import { prisma } from "./prisma.js";

export async function enrolledStudents(unitId: string) {
  const rows = await prisma.enrollment.findMany({
    where: { unitId, status: { not: "withdrawn" } },
    select: {
      student: {
        select: { id: true, userId: true, fullName: true, studentNumber: true, intake: true },
      },
    },
  });
  return [...new Map(rows.map((r) => [r.student.userId, r.student])).values()];
}
