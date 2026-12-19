// A37 DATA020 — import rollback. Within 7 days of the commit, an import can be undone as a whole if nothing it created has been used since (no marks,
// submissions, enrolments or classes hang off it). Created records are deleted newest-first; bulk user updates are reverted from their before/after rows.
// Grade imports are not rolled back here (they go through grade-change requests) and sensitive-account imports keep their audit trail.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { mayImport } from "./data-import-rules.js";
import { ROLLBACKABLE, rollbackDeadline, rollbackProblem } from "./a37-data-rules.js";
import type { Created } from "./import-kit-37.js";
const ids = (c: Created[], t: string) => c.filter((x) => x.type === t).map((x) => x.id);
/** How many created records have been used since the import. */
export async function touchedCount(c: Created[]): Promise<number> {
  let n = 0;
  const s = ids(c, "student");
  if (s.length)
    n +=
      (await prisma.enrollment.count({ where: { studentId: { in: s } } })) +
      (await prisma.attendanceRecord.count({ where: { studentId: { in: s } } })) +
      (await prisma.competencyRecord.count({ where: { studentId: { in: s } } }));
  const co = ids(c, "course");
  if (co.length)
    n +=
      (await prisma.enrollment.count({ where: { courseId: { in: co } } })) +
      (await prisma.assignment.count({ where: { courseId: { in: co } } })) +
      (await prisma.courseModule.count({ where: { courseId: { in: co } } }));
  const tr = ids(c, "trainer");
  if (tr.length) n += await prisma.course.count({ where: { trainerId: { in: tr } } });
  const un = ids(c, "unit");
  if (un.length)
    n +=
      (await prisma.enrollment.count({ where: { unitId: { in: un } } })) +
      (await prisma.course.count({ where: { unitId: { in: un } } }));
  const asg = ids(c, "assignment");
  if (asg.length) n += await prisma.submission.count({ where: { assignmentId: { in: asg } } });
  const les = ids(c, "lesson");
  if (les.length)
    n +=
      (await prisma.lesson.count({
        where: { id: { in: les }, OR: [{ isPublished: true }, { approvalStatus: "approved" }] },
      })) + (await prisma.lessonProgress.count({ where: { lessonId: { in: les } } }));
  const cr = ids(c, "competencyRecord");
  if (cr.length)
    n += await prisma.competencyRecord.count({
      where: {
        id: { in: cr },
        OR: [
          { trainerVerifiedById: { not: null } },
          { industryVerifiedByEmployerId: { not: null } },
        ],
      },
    });
  const ch = ids(c, "cohort");
  if (ch.length) {
    const codes = (
      await prisma.cohortGroup.findMany({ where: { id: { in: ch } }, select: { code: true } })
    ).map((x) => x.code);
    if (codes.length)
      n += await prisma.enrolmentAllocation.count({ where: { cohortCode: { in: codes } } });
  }
  return n;
}
export async function status(
  actor: { id: string; role: string },
  sessionId: string,
  now = new Date(),
) {
  const [s, m] = await Promise.all([
    prisma.dataImportSession.findUnique({ where: { id: sessionId } }),
    prisma.importSessionMeta.findUnique({ where: { sessionId } }),
  ]);
  if (!s || !m) return fail(404, "Import not found.");
  if (!mayImport(actor.role, s.importType as never))
    return fail(403, "Your role cannot see this import.");
  const created = (m.createdIds as unknown as Created[]) ?? [];
  const isUpdate = m.entity === "userupdates";
  const touched = isUpdate ? 0 : await touchedCount(created),
    createdCount = isUpdate
      ? await prisma.importChange.count({ where: { sessionId, revertedAt: null } })
      : created.length;
  const problem = rollbackProblem(
    {
      status: m.status,
      committedAt: m.committedAt ?? s.createdAt,
      entity: m.entity,
      canRollback: ROLLBACKABLE[m.entity] === true,
      touched,
      createdCount,
    },
    now,
  );
  return {
    sessionId,
    entity: m.entity,
    canRollback: !problem,
    reason: problem,
    deadline: rollbackDeadline(m.committedAt ?? s.createdAt),
    created: createdCount,
    touched,
  };
}
const ORDER = [
  "attendanceRecord",
  "competencyRecord",
  "lesson",
  "courseModule",
  "assignment",
  "course",
  "unit",
  "cohort",
  "trainer",
  "student",
];
export async function rollback(
  actor: { id: string; role: string },
  sessionId: string,
  now = new Date(),
) {
  const st = await status(actor, sessionId, now);
  if (!st.canRollback) return fail(409, st.reason ?? "Cannot roll back.");
  const m = await prisma.importSessionMeta.findUniqueOrThrow({ where: { sessionId } }),
    created = (m.createdIds as unknown as Created[]) ?? [];
  let removed = 0,
    reverted = 0;
  if (m.entity === "userupdates") {
    for (const c of await prisma.importChange.findMany({
      where: { sessionId, revertedAt: null },
    })) {
      if (c.field === "fullName") {
        const w = { where: { userId: c.userId }, data: { fullName: c.before } };
        await prisma.student.updateMany(w);
        await prisma.trainer.updateMany(w);
        await prisma.staffProfile.updateMany(w);
      } else
        await prisma.user.update({
          where: { id: c.userId },
          data: { [c.field]: c.field === "phone" ? c.before || null : c.before === "true" },
        });
      await prisma.importChange.update({ where: { id: c.id }, data: { revertedAt: now } });
      reverted++;
    }
  } else {
    for (const type of ORDER)
      for (const id of ids(created, type).reverse()) {
        const del = (type === "attendanceRecord"
          ? prisma.attendanceRecord
          : type === "competencyRecord"
            ? prisma.competencyRecord
            : type === "lesson"
              ? prisma.lesson
              : type === "courseModule"
                ? prisma.courseModule
                : type === "assignment"
                  ? prisma.assignment
                  : type === "course"
                    ? prisma.course
                    : type === "unit"
                      ? prisma.unit
                      : type === "cohort"
                        ? prisma.cohortGroup
                        : type === "trainer"
                          ? prisma.trainer
                          : prisma.student) as unknown as {
          deleteMany: (a: unknown) => Promise<{ count: number }>;
        };
        removed += (await del.deleteMany({ where: { id } })).count;
      }
  }
  await prisma.importSessionMeta.update({
    where: { sessionId },
    data: { status: "rolled_back", rolledBackAt: now, rolledBackById: actor.id },
  });
  await prisma.dataImportSession.update({
    where: { id: sessionId },
    data: { status: "rolled_back" },
  });
  await audit(actor.id, "DATA_IMPORT_ROLLED_BACK", "DataImportSession", sessionId, {
    entity: m.entity,
    removed,
    reverted,
  });
  return { rolledBack: true, removed, reverted };
}
