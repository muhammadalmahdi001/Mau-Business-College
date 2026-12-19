// A41 — shared helpers for the SRCH, WEL, PORT, GAM, REL and ANA services: who the caller is, which courses they can reach, pagination and policy lookups. Re-exports the A35 kit.
export * from "./a35-kit.js";
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { COURSE_OVERSIGHT_ROLES } from "./course-access.js";
import { loadStudentCourseScope } from "./student-course-scope-db.js";
export type Actor = { id: string; role: string };
export const STAFF_ROLES: string[] = [...COURSE_OVERSIGHT_ROLES, "TRAINER", "COUNSELLOR"];
export const ADMIN_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];
export const SUPPORT_ROLES = [
  "COUNSELLOR",
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
];
export const isStaff = (role: string) => STAFF_ROLES.includes(role);
export type Scope = { all: boolean; courseIds: string[]; staff: boolean; studentId: string | null };
/** Which courses the caller may reach: staff oversight roles reach all, trainers their own, learners the ones they are enrolled in. */
export async function scopeOf(actor: Actor): Promise<Scope> {
  if (COURSE_OVERSIGHT_ROLES.includes(actor.role))
    return { all: true, courseIds: [], staff: true, studentId: null };
  if (actor.role === "TRAINER") {
    const t = await prisma.trainer.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    const rows = t
      ? await prisma.course.findMany({
          where: { trainerId: t.id },
          select: { id: true },
          take: 500,
        })
      : [];
    return { all: false, courseIds: rows.map((r) => r.id), staff: true, studentId: null };
  }
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!st) return { all: false, courseIds: [], staff: false, studentId: null };
  const sc = await loadStudentCourseScope(st.id);
  return { all: false, courseIds: sc.map((c) => c.courseId), staff: false, studentId: st.id };
}
export const studentIdOf = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
export async function mustBeStudent(actor: Actor) {
  const s = await prisma.student.findUnique({
    where: { userId: actor.id },
    select: { id: true, userId: true, fullName: true },
  });
  return s ?? fail(403, "This is for enrolled learners.");
}
export const mustBeRole = (actor: Actor, roles: readonly string[], msg = "Not allowed.") => {
  if (!roles.includes(actor.role)) fail(403, msg);
};
export const pageOf = (page?: number, size?: number, max = 50) => {
  const s = Math.min(Math.max(Math.trunc(size ?? 20) || 20, 1), max),
    p = Math.max(Math.trunc(page ?? 1) || 1, 1);
  return { take: s, skip: (p - 1) * s, page: p, size: s };
};
export async function policyNumber(key: string, fallback: number): Promise<number> {
  try {
    const { policy } = await import("./learning-policy-service.js");
    const v = await policy<number>(key);
    return typeof v === "number" ? v : fallback;
  } catch {
    return fallback;
  }
}
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
export const uniq = <T>(a: T[]) => [...new Set(a)];
export const chunk = <T>(a: T[], n: number) => {
  const o: T[][] = [];
  for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n));
  return o;
};
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
export const avg = (a: number[]) =>
  a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : 0;
/** Sends a ReportTable as JSON, or as csv / pdf / xlsx when `format` says so (the handler passes `res`). */
export async function sendTable(
  res: {
    setHeader: (k: string, v: string) => void;
    status: (n: number) => { send: (b: unknown) => void; json: (b: unknown) => void };
  },
  table: {
    title: string;
    columns: { key: string; label: string }[];
    rows: Record<string, unknown>[];
    note?: string;
    generatedAt: Date;
  },
  format?: string,
) {
  const cell = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v));
  const body = table.rows.map((r) => table.columns.map((c) => cell(r[c.key])));
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${table.title.replace(/\W+/g, "-").toLowerCase()}.csv"`,
    );
    const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return res
      .status(200)
      .send(
        [
          table.columns.map((c) => q(c.label)).join(","),
          ...body.map((r) => r.map(q).join(",")),
        ].join("\n"),
      );
  }
  if (format === "pdf") {
    const { tablePdf } = await import("./simple-pdf.js");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${table.title.replace(/\W+/g, "-").toLowerCase()}.pdf"`,
    );
    return res.status(200).send(
      tablePdf(
        table.title,
        table.note ?? "",
        table.columns.map((c) => c.label),
        body,
      ),
    );
  }
  if (format === "xlsx") {
    const { tableXlsx } = await import("./simple-xlsx.js");
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${table.title.replace(/\W+/g, "-").toLowerCase()}.xlsx"`,
    );
    return res.status(200).send(
      tableXlsx(
        table.title.slice(0, 28),
        table.columns.map((c) => c.label),
        table.rows.map((r) => table.columns.map((c) => r[c.key] ?? "")),
      ),
    );
  }
  return res.status(200).json(table);
}
