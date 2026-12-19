// B3 HRM-024 — run any HR report from the catalogue, optionally export it, and keep a log of who ran what.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, people, type Actor } from "./hr-common.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  appraisalCompletion,
  attendanceExceptions,
  contractExpiry,
  headcount,
  isReportKey,
  leaveLiability,
  periodProblem,
  REPORTS,
  toCsv,
  turnover,
  vacancyAgeing,
  type Report,
  type StaffFact,
} from "./hr-reporting-rules.js";

export type Filters = { department?: string; from?: string; to?: string };

export function catalogue() {
  return REPORTS.map((r) => ({ key: r.key, title: r.title, about: r.about }));
}

async function staffFacts(department?: string): Promise<StaffFact[]> {
  const rows = await prisma.staffProfile.findMany({
    where: department ? { department } : {},
    select: { userId: true, fullName: true, department: true, contractType: true, hireDate: true },
    orderBy: { fullName: "asc" },
    take: 5000,
  });
  return rows.map((r) => ({
    userId: r.userId,
    name: r.fullName,
    department: r.department,
    contractType: r.contractType,
    hireDate: r.hireDate,
  }));
}

export async function departments() {
  const rows = await prisma.staffProfile.findMany({
    where: { department: { not: null } },
    select: { department: true },
    distinct: ["department"],
    orderBy: { department: "asc" },
  });
  return rows.map((r) => r.department as string);
}

async function build(key: string, f: Filters): Promise<Report> {
  if (!isReportKey(key)) fail(404, "That report does not exist.");
  const bad = periodProblem(f.from, f.to);
  if (bad) fail(400, bad);
  const now = new Date();
  const to = f.to ? new Date(`${f.to}T23:59:59Z`) : now;
  const from = f.from
    ? new Date(f.from)
    : new Date(Date.UTC(to.getUTCFullYear() - 1, to.getUTCMonth(), to.getUTCDate()));
  const staff = await staffFacts(f.department);
  const ids = staff.map((s) => s.userId);
  switch (key) {
    case "headcount":
      return headcount(staff);
    case "turnover": {
      const leavers = await prisma.hrOffboarding.findMany({
        where: { status: { not: "cancelled" }, lastDay: { gte: from, lte: to } },
        select: { userId: true, lastDay: true, reason: true },
      });
      const who = await people(leavers.map((l) => l.userId));
      return turnover(
        leavers.map((l) => ({
          userId: l.userId,
          name: nameOf(who, l.userId),
          lastDay: l.lastDay,
          reason: l.reason,
        })),
        staff.length,
        from,
        to,
      );
    }
    case "leave_liability": {
      const year = to.getUTCFullYear();
      const leave = await prisma.hrLeaveRequest.findMany({
        where: {
          userId: { in: ids },
          leaveType: "annual",
          startDate: {
            gte: new Date(Date.UTC(year, 0, 1)),
            lt: new Date(Date.UTC(year + 1, 0, 1)),
          },
        },
        select: { userId: true, leaveType: true, days: true, status: true, startDate: true },
      });
      return leaveLiability(staff, leave, year);
    }
    case "attendance_exceptions": {
      const entries = await prisma.hrAttendanceEntry.findMany({
        where: {
          userId: { in: ids },
          day: { gte: from, lte: to },
          status: { in: ["late", "absent"] },
        },
        select: { userId: true, status: true, day: true },
      });
      return attendanceExceptions(staff, entries);
    }
    case "appraisal_completion": {
      const cycles = await prisma.hrAppraisalCycle.findMany({
        orderBy: { startDate: "desc" },
        take: 8,
      });
      const counts = await prisma.hrAppraisal.groupBy({
        by: ["cycleId", "status"],
        where: { cycleId: { in: cycles.map((c) => c.id) } },
        _count: { _all: true },
      });
      return appraisalCompletion(
        cycles.map((c) => {
          const mine = counts.filter((x) => x.cycleId === c.id);
          return {
            name: c.name,
            status: c.status,
            total: mine.reduce((a, x) => a + x._count._all, 0),
            byStatus: Object.fromEntries(mine.map((x) => [x.status, x._count._all])),
          };
        }),
      );
    }
    case "contract_expiry": {
      const contracts = await prisma.hrContract.findMany({
        where: { status: "active", userId: { in: ids }, endDate: { not: null } },
        select: { userId: true, contractType: true, endDate: true, noticeDays: true },
      });
      const nameBy = new Map(staff.map((s) => [s.userId, s.name]));
      return contractExpiry(
        contracts.map((c) => ({
          name: nameBy.get(c.userId) ?? "Staff member",
          contractType: c.contractType,
          endDate: c.endDate,
          noticeDays: c.noticeDays,
        })),
        now,
      );
    }
    case "vacancy_ageing": {
      const vacancies = await prisma.hrVacancy.findMany({
        where: { status: "open" },
        include: { _count: { select: { candidates: true } } },
      });
      return vacancyAgeing(
        vacancies.map((v) => ({
          title: v.title,
          openedAt: v.openedAt,
          closesAt: v.closesAt,
          headcount: v.headcount,
          candidates: v._count.candidates,
        })),
        now,
      );
    }
  }
}

export async function run(actor: Actor, key: string, f: Filters) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const report = await build(key, f);
  await prisma.hrReportRun.create({
    data: { reportKey: key, filters: f, rowCount: report.rows.length, runById: actor.id },
  });
  return report;
}

export async function exportCsv(actor: Actor, key: string, f: Filters) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const report = await build(key, f);
  await prisma.hrReportRun.create({
    data: {
      reportKey: key,
      filters: f,
      rowCount: report.rows.length,
      exported: true,
      runById: actor.id,
    },
  });
  await audit(actor, "HR_REPORT_EXPORTED", "HrReport", key, { rows: report.rows.length });
  return { filename: `hr-${key}-${new Date().toISOString().slice(0, 10)}.csv`, csv: toCsv(report) };
}

export async function runLog(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrReportRun.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const who = await people(rows.map((r) => r.runById));
  return rows.map((r) => ({
    id: r.id,
    report: REPORTS.find((x) => x.key === r.reportKey)?.title ?? r.reportKey,
    rows: r.rowCount,
    exported: r.exported,
    by: nameOf(who, r.runById),
    at: r.createdAt.toISOString(),
  }));
}
