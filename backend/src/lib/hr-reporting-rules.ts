// B3 HRM-024 — pure report builders. Each takes plain facts and returns columns, rows and a short summary.
import { LEAVE_TYPES } from "./hr-leave-rules.js";

export type Cell = string | number | null;
export type Report = {
  key: string;
  title: string;
  about: string;
  columns: { key: string; label: string }[];
  rows: Record<string, Cell>[];
  summary: { label: string; value: Cell }[];
};
export const REPORTS = [
  {
    key: "headcount",
    title: "Headcount by department and contract",
    about: "Everyone on the staff list, grouped by department and contract type.",
  },
  {
    key: "turnover",
    title: "Staff turnover",
    about: "Leavers in the period against average headcount, by reason.",
  },
  {
    key: "leave_liability",
    title: "Annual leave still owed",
    about: "Unused annual leave days per person for the year.",
  },
  {
    key: "attendance_exceptions",
    title: "Attendance exceptions",
    about: "People with repeated late arrivals or absences in the period.",
  },
  {
    key: "appraisal_completion",
    title: "Appraisal completion",
    about: "How far each appraisal cycle has got.",
  },
  {
    key: "contract_expiry",
    title: "Contracts ending soon",
    about: "Fixed-term contracts that end within 90 days.",
  },
  {
    key: "vacancy_ageing",
    title: "Vacancy ageing",
    about: "How long open vacancies have been open, and how many candidates each has.",
  },
] as const;
export type ReportKey = (typeof REPORTS)[number]["key"];
export const isReportKey = (k: string): k is ReportKey => REPORTS.some((r) => r.key === k);

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));
const days = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / 86_400_000);
const label = (s: string | null | undefined, fallback: string) =>
  s && s.trim() ? s.replace(/_/g, " ") : fallback;

export type StaffFact = {
  userId: string;
  name: string;
  department: string | null;
  contractType: string | null;
  hireDate: Date | null;
};

export function headcount(staff: StaffFact[]): Report {
  const keyOf = (s: StaffFact) =>
    `${label(s.department, "No department")}|${label(s.contractType, "Not recorded")}`;
  const groups = new Map<string, number>();
  for (const s of staff) groups.set(keyOf(s), (groups.get(keyOf(s)) ?? 0) + 1);
  const rows = [...groups.entries()]
    .map(([k, n]) => {
      const [department, contract] = k.split("|");
      return { department, contract, people: n, share: `${pct(n, staff.length)}%` };
    })
    .sort((a, b) => b.people - a.people);
  return {
    key: "headcount",
    title: "Headcount by department and contract",
    about: REPORTS[0].about,
    columns: [
      { key: "department", label: "Department" },
      { key: "contract", label: "Contract" },
      { key: "people", label: "People" },
      { key: "share", label: "Share" },
    ],
    rows,
    summary: [
      { label: "Staff", value: staff.length },
      { label: "Departments", value: new Set(staff.map((s) => s.department ?? "")).size },
      { label: "No contract type recorded", value: staff.filter((s) => !s.contractType).length },
    ],
  };
}

export type Leaver = { userId: string; name: string; lastDay: Date; reason: string };
export function turnover(leavers: Leaver[], headcountNow: number, from: Date, to: Date): Report {
  const inPeriod = leavers.filter((l) => l.lastDay >= from && l.lastDay <= to);
  const avg = Math.max(1, headcountNow + Math.round(inPeriod.length / 2));
  const byReason = new Map<string, number>();
  for (const l of inPeriod) byReason.set(l.reason, (byReason.get(l.reason) ?? 0) + 1);
  const rows = [...byReason.entries()]
    .map(([reason, n]) => ({
      reason: label(reason, "Other"),
      leavers: n,
      share: `${pct(n, inPeriod.length)}%`,
    }))
    .sort((a, b) => b.leavers - a.leavers);
  return {
    key: "turnover",
    title: "Staff turnover",
    about: REPORTS[1].about,
    columns: [
      { key: "reason", label: "Reason" },
      { key: "leavers", label: "Leavers" },
      { key: "share", label: "Share of leavers" },
    ],
    rows,
    summary: [
      { label: "Leavers in period", value: inPeriod.length },
      { label: "Average headcount", value: avg },
      { label: "Turnover", value: `${pct(inPeriod.length, avg)}%` },
    ],
  };
}

export type LeaveFact = {
  userId: string;
  leaveType: string;
  days: number;
  status: string;
  startDate: Date;
};
export function leaveLiability(staff: StaffFact[], leave: LeaveFact[], year: number): Report {
  const entitled = LEAVE_TYPES.annual.days ?? 21;
  const rows = staff
    .map((s) => {
      const taken = leave
        .filter(
          (l) =>
            l.userId === s.userId &&
            l.leaveType === "annual" &&
            l.status === "approved" &&
            l.startDate.getUTCFullYear() === year,
        )
        .reduce((a, l) => a + l.days, 0);
      return {
        name: s.name,
        department: label(s.department, "No department"),
        taken,
        owed: Math.max(0, entitled - taken),
      };
    })
    .sort((a, b) => b.owed - a.owed);
  const total = rows.reduce((a, r) => a + r.owed, 0);
  return {
    key: "leave_liability",
    title: "Annual leave still owed",
    about: REPORTS[2].about,
    columns: [
      { key: "name", label: "Name" },
      { key: "department", label: "Department" },
      { key: "taken", label: "Days taken" },
      { key: "owed", label: "Days still owed" },
    ],
    rows,
    summary: [
      { label: "Total days owed", value: total },
      { label: "People with 15 or more days owed", value: rows.filter((r) => r.owed >= 15).length },
      { label: "Entitlement", value: `${entitled} days` },
    ],
  };
}

export type AttendanceFact = { userId: string; status: string; day: Date };
export function attendanceExceptions(
  staff: StaffFact[],
  entries: AttendanceFact[],
  threshold = 3,
): Report {
  const rows = staff
    .map((s) => {
      const mine = entries.filter((e) => e.userId === s.userId);
      const late = mine.filter((e) => e.status === "late").length;
      const absent = mine.filter((e) => e.status === "absent").length;
      return {
        name: s.name,
        department: label(s.department, "No department"),
        late,
        absent,
        total: late + absent,
      };
    })
    .filter((r) => r.total >= threshold)
    .sort((a, b) => b.total - a.total);
  return {
    key: "attendance_exceptions",
    title: "Attendance exceptions",
    about: REPORTS[3].about,
    columns: [
      { key: "name", label: "Name" },
      { key: "department", label: "Department" },
      { key: "late", label: "Late" },
      { key: "absent", label: "Absent" },
      { key: "total", label: "Total" },
    ],
    rows,
    summary: [
      { label: "People flagged", value: rows.length },
      { label: "Flag level", value: `${threshold} or more` },
    ],
  };
}

export type CycleFact = {
  name: string;
  status: string;
  total: number;
  byStatus: Record<string, number>;
};
export function appraisalCompletion(cycles: CycleFact[]): Report {
  const rows = cycles.map((c) => ({
    cycle: c.name,
    state: c.status,
    appraisals: c.total,
    selfSubmitted: c.byStatus.self_submitted ?? 0,
    reviewed: c.byStatus.reviewed ?? 0,
    finalised: (c.byStatus.finalised ?? 0) + (c.byStatus.acknowledged ?? 0),
    completion: `${pct((c.byStatus.finalised ?? 0) + (c.byStatus.acknowledged ?? 0), c.total)}%`,
  }));
  return {
    key: "appraisal_completion",
    title: "Appraisal completion",
    about: REPORTS[4].about,
    columns: [
      { key: "cycle", label: "Cycle" },
      { key: "state", label: "State" },
      { key: "appraisals", label: "Appraisals" },
      { key: "selfSubmitted", label: "Self-submitted" },
      { key: "reviewed", label: "Reviewed" },
      { key: "finalised", label: "Finalised" },
      { key: "completion", label: "Completion" },
    ],
    rows,
    summary: [
      { label: "Cycles", value: cycles.length },
      { label: "Open cycles", value: cycles.filter((c) => c.status === "open").length },
    ],
  };
}

export type ContractFact = {
  name: string;
  contractType: string;
  endDate: Date | null;
  noticeDays: number;
};
export function contractExpiry(contracts: ContractFact[], now: Date, horizon = 90): Report {
  const rows = contracts
    .filter((c) => c.endDate && c.endDate >= now && days(now, c.endDate) <= horizon)
    .map((c) => ({
      name: c.name,
      contract: label(c.contractType, ""),
      ends: (c.endDate as Date).toISOString().slice(0, 10),
      daysLeft: days(now, c.endDate as Date),
      noticeDays: c.noticeDays,
      noticeDue: days(now, c.endDate as Date) <= c.noticeDays ? "Yes" : "No",
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    key: "contract_expiry",
    title: "Contracts ending soon",
    about: REPORTS[5].about,
    columns: [
      { key: "name", label: "Name" },
      { key: "contract", label: "Contract" },
      { key: "ends", label: "Ends" },
      { key: "daysLeft", label: "Days left" },
      { key: "noticeDays", label: "Notice days" },
      { key: "noticeDue", label: "Notice due" },
    ],
    rows,
    summary: [
      { label: "Ending within 90 days", value: rows.length },
      { label: "Notice already due", value: rows.filter((r) => r.noticeDue === "Yes").length },
    ],
  };
}

export type VacancyFact = {
  title: string;
  openedAt: Date | null;
  closesAt: Date | null;
  headcount: number;
  candidates: number;
};
export function vacancyAgeing(vacancies: VacancyFact[], now: Date): Report {
  const rows = vacancies
    .map((v) => ({
      vacancy: v.title,
      openFor: v.openedAt ? days(v.openedAt, now) : 0,
      closes: v.closesAt ? v.closesAt.toISOString().slice(0, 10) : "No closing date",
      places: v.headcount,
      candidates: v.candidates,
      attention:
        v.closesAt && v.closesAt < now
          ? "Past closing date"
          : v.candidates === 0 && v.openedAt && days(v.openedAt, now) > 14
            ? "No applicants yet"
            : "",
    }))
    .sort((a, b) => b.openFor - a.openFor);
  return {
    key: "vacancy_ageing",
    title: "Vacancy ageing",
    about: REPORTS[6].about,
    columns: [
      { key: "vacancy", label: "Vacancy" },
      { key: "openFor", label: "Days open" },
      { key: "closes", label: "Closes" },
      { key: "places", label: "Places" },
      { key: "candidates", label: "Candidates" },
      { key: "attention", label: "Attention" },
    ],
    rows,
    summary: [
      { label: "Open vacancies", value: rows.length },
      { label: "Needing attention", value: rows.filter((r) => r.attention).length },
    ],
  };
}

export function toCsv(report: Report): string {
  const esc = (v: Cell) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    report.columns.map((c) => esc(c.label)).join(","),
    ...report.rows.map((r) => report.columns.map((c) => esc(r[c.key] ?? null)).join(",")),
  ].join("\n");
}

export function periodProblem(from?: string, to?: string): string | null {
  if (from && Number.isNaN(Date.parse(from))) return "The start date is not a date.";
  if (to && Number.isNaN(Date.parse(to))) return "The end date is not a date.";
  if (from && to && new Date(from) > new Date(to)) return "The start date is after the end date.";
  return null;
}
