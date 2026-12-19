// A41 ANA026 — student progression: units passed, failed and withdrawn, credits against the programme total and a plain band (on track / watch / at risk) for each learner, filterable by programme and intake. Counts only the learners the caller may see.
import { prisma } from "./prisma.js";
import { progression } from "./a41-ana-rules.js";
import { ANALYTICS_ROLES, table } from "./analytics-report-kit.js";
import { mustBeRole, scopeOf, type Actor } from "./a41-kit.js";
export async function report(
  actor: Actor,
  o: { programmeId?: string; intake?: string; band?: string } = {},
) {
  mustBeRole(actor, ANALYTICS_ROLES, "Analytics are for staff.");
  const s = await scopeOf(actor);
  let studentFilter: object = {};
  if (!s.all) {
    const en = await prisma.enrollment.findMany({
      where: { courseId: { in: s.courseIds } },
      select: { studentId: true },
      distinct: ["studentId"],
      take: 5000,
    });
    studentFilter = { id: { in: en.map((e) => e.studentId) } };
  }
  const students = await prisma.student.findMany({
    where: {
      ...studentFilter,
      ...(o.programmeId ? { programmeId: o.programmeId } : {}),
      ...(o.intake ? { intake: o.intake } : {}),
    },
    select: {
      id: true,
      fullName: true,
      studentNumber: true,
      intake: true,
      programme: { select: { id: true, name: true } },
      enrollments: {
        select: {
          status: true,
          semester: true,
          finalGrade: true,
          creditsAtRegistration: true,
          unit: { select: { creditHours: true } },
        },
      },
    },
    take: 3000,
    orderBy: { studentNumber: "asc" },
  });
  const totals = new Map<string, number>();
  for (const pid of new Set(students.map((x) => x.programme.id)))
    totals.set(
      pid,
      (await prisma.unit.aggregate({ where: { programmeId: pid }, _sum: { creditHours: true } }))
        ._sum.creditHours ?? 0,
    );
  const r = progression(
    students.map((x) => ({
      id: x.id,
      name: x.fullName,
      studentNumber: x.studentNumber,
      intake: x.intake,
      programme: x.programme.name,
      requiredCredits: totals.get(x.programme.id) || null,
      enrolments: x.enrollments.map((e) => ({
        status: e.status,
        semester: e.semester,
        finalGrade: e.finalGrade,
        credits: e.creditsAtRegistration ?? e.unit.creditHours,
      })),
    })),
  );
  return o.band ? { ...r, rows: r.rows.filter((x) => x.band === o.band) } : r;
}
export async function asTable(
  actor: Actor,
  o: { programmeId?: string; intake?: string; band?: string } = {},
) {
  const r = await report(actor, o);
  return table(
    "progression",
    "Student progression",
    [
      { key: "studentNumber", label: "Number" },
      { key: "student", label: "Learner" },
      { key: "programme", label: "Programme" },
      { key: "intake", label: "Intake" },
      { key: "unitsPassed", label: "Passed" },
      { key: "unitsFailed", label: "Failed" },
      { key: "unitsInProgress", label: "In progress" },
      { key: "creditsPassed", label: "Credits passed" },
      { key: "creditRate", label: "Credit pass %" },
      { key: "programmePercent", label: "Programme %" },
      { key: "band", label: "Band" },
    ],
    r.rows,
    "Bands are prompts to look at a learner, not decisions.",
  );
}
