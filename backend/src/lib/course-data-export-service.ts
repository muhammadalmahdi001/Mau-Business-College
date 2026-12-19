// A35 DATA024 — course export: one row per course (code, title, programme, semester, credit hours, trainer, published date, enrolments, assessments). Optional programme filter. No learner identities.
import { prisma } from "./prisma.js";
import type { JobParams } from "./a35-dex-rules.js";

export const COURSE_COLS = [
  "courseId",
  "code",
  "title",
  "programme",
  "semester",
  "creditHours",
  "trainer",
  "published",
  "enrolments",
  "assessments",
];
export async function buildCourseExport(p: JobParams) {
  const rows = await prisma.course.findMany({
    where: {
      ...(p.courseId ? { id: p.courseId } : {}),
      ...(p.programmeId ? { unit: { programmeId: p.programmeId } } : {}),
    },
    select: {
      id: true,
      title: true,
      publishedAt: true,
      unit: {
        select: {
          code: true,
          semester: true,
          creditHours: true,
          programme: { select: { name: true } },
        },
      },
      trainer: { select: { fullName: true } },
      _count: { select: { enrollments: true, assessments: true } },
    },
    orderBy: { title: "asc" },
    take: 20001,
  });
  return {
    cols: COURSE_COLS,
    rows: rows.map((c) => ({
      courseId: c.id,
      code: c.unit?.code,
      title: c.title,
      programme: c.unit?.programme?.name,
      semester: c.unit?.semester,
      creditHours: c.unit?.creditHours,
      trainer: c.trainer?.fullName ?? "",
      published: c.publishedAt,
      enrolments: c._count.enrollments,
      assessments: c._count.assessments,
    })),
  };
}
