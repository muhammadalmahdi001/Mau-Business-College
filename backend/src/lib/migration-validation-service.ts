// A37 DATA034 — migration validation. After moving data from an old system, the registrar declares how many rows the old system had per entity; this service counts
// what the platform now holds, looks for soft-reference orphans (records whose student/course/unit no longer exists) and duplicate keys, and stores a pass/fail report.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { validateMigration, migrationVerdict, type ValidationFinding } from "./a37-data-rules.js";
const ROLES = ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"];
const n = async (rows: Promise<unknown>) =>
  Number(((await rows) as { c: bigint | number }[])[0]?.c ?? 0); // every query below is a fixed tagged template: no interpolated SQL
type Check = {
  target: () => Promise<number>;
  orphans: () => Promise<number>;
  duplicates: () => Promise<number>;
};
export const CHECKS: Record<string, Check> = {
  students: {
    target: () => prisma.student.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "Student" s LEFT JOIN "Programme" p ON p.id=s."programmeId" WHERE p.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "Student" GROUP BY lower("fullName"), "programmeId", "intake" HAVING COUNT(*)>1) d`,
      ),
  },
  trainers: {
    target: () => prisma.trainer.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "Trainer" t LEFT JOIN "User" u ON u.id=t."userId" WHERE u.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "Trainer" GROUP BY lower("fullName") HAVING COUNT(*)>1) d`,
      ),
  },
  units: {
    target: () => prisma.unit.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "Unit" u LEFT JOIN "Programme" p ON p.id=u."programmeId" WHERE p.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "Unit" GROUP BY "programmeId", lower("code") HAVING COUNT(*)>1) d`,
      ),
  },
  courses: {
    target: () => prisma.course.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "Course" c LEFT JOIN "Unit" u ON u.id=c."unitId" WHERE u.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "Course" GROUP BY "unitId", lower("title") HAVING COUNT(*)>1) d`,
      ),
  },
  enrollments: {
    target: () => prisma.enrollment.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "Enrollment" e LEFT JOIN "Student" s ON s.id=e."studentId" WHERE s.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "Enrollment" GROUP BY "studentId","unitId","semester" HAVING COUNT(*)>1) d`,
      ),
  },
  attendance: {
    target: () => prisma.attendanceRecord.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "AttendanceRecord" a LEFT JOIN "Student" s ON s.id=a."studentId" LEFT JOIN "Course" c ON c.id=a."courseId" WHERE s.id IS NULL OR c.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "AttendanceRecord" GROUP BY "studentId","courseId", date_trunc('day',"sessionDate") HAVING COUNT(*)>1) d`,
      ),
  },
  competencyRecords: {
    target: () => prisma.competencyRecord.count(),
    orphans: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM "CompetencyRecord" r LEFT JOIN "Student" s ON s.id=r."studentId" LEFT JOIN "Competency" k ON k.id=r."competencyId" WHERE s.id IS NULL OR k.id IS NULL`,
      ),
    duplicates: () =>
      n(
        prisma.$queryRaw`SELECT COUNT(*) c FROM (SELECT 1 FROM "CompetencyRecord" GROUP BY "studentId","competencyId" HAVING COUNT(*)>1) d`,
      ),
  },
};
export async function run(
  actor: { id: string; role: string },
  sourceLabel: string,
  sourceCounts: Record<string, number>,
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed to run migration checks.");
  const entities = Object.keys(sourceCounts);
  if (!entities.length) return fail(400, "Give the source row count for at least one entity.");
  const unknown = entities.filter((e) => !CHECKS[e]);
  if (unknown.length)
    return fail(
      400,
      `Unknown entity: ${unknown.join(", ")}. Use: ${Object.keys(CHECKS).join(", ")}.`,
    );
  const findings: ValidationFinding[] = [];
  for (const e of entities) {
    const c = CHECKS[e];
    findings.push(
      ...validateMigration({
        entity: e,
        source: sourceCounts[e],
        target: await c.target(),
        orphans: await c.orphans(),
        duplicates: await c.duplicates(),
      }),
    );
  }
  const verdict = migrationVerdict(findings, []);
  const row = await prisma.migrationReport.create({
    data: {
      kind: "validation",
      verdict,
      findings: findings as never,
      reconciliation: [] as never,
      sourceLabel: sourceLabel.slice(0, 120),
      createdById: actor.id,
    },
  });
  return { id: row.id, verdict, findings, failed: findings.filter((f) => !f.ok).length };
}
export const history = async (actor: { role: string }) =>
  ROLES.includes(actor.role)
    ? prisma.migrationReport.findMany({
        where: { kind: "validation" },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    : fail(403, "Not allowed.");
