// B6 alumni portal rules: ALU-001 profile, ALU-005 opportunities, ALU-009 data-correction requests, ALU-010 restricted analytics. Pure (no database).
import { EMPLOYMENT, MIN_CELL, WORKING } from "./b6-srv-rules.js";
export const DAY = 86_400_000;
export { EMPLOYMENT, WORKING, MIN_CELL };
export type Profile = {
  displayName: string;
  graduationYear: number | null;
  employmentStatus: string;
  employerName: string | null;
  jobTitle: string | null;
  industry: string | null;
  location: string | null;
  phone: string | null;
  bio: string | null;
  directoryOptIn: boolean;
  mentorOptIn: boolean;
  firstJobAt: Date | null;
};
export function normalisePhone(p: string): string | null {
  const t = p.replace(/[\s()-]/g, "");
  const m = t.match(/^(?:\+254|254|0)([17]\d{8})$/);
  return m ? `+254${m[1]}` : null;
}
export function profileProblem(p: Profile, now: Date): string | null {
  const name = p.displayName.trim();
  if (name.length < 2 || name.length > 80) return "Your name must be 2 to 80 characters.";
  if (
    p.graduationYear !== null &&
    (!Number.isInteger(p.graduationYear) ||
      p.graduationYear < 1990 ||
      p.graduationYear > now.getUTCFullYear())
  )
    return "Check the graduation year.";
  if (!EMPLOYMENT.some((e) => e.id === p.employmentStatus) && p.employmentStatus !== "unknown")
    return "Choose what you are mainly doing.";
  if (WORKING.has(p.employmentStatus) && (!p.employerName?.trim() || !p.jobTitle?.trim()))
    return "Tell us who you work for and your job title, or the name of your business.";
  if (p.phone && !normalisePhone(p.phone))
    return "Enter a Kenyan mobile number such as 0712 345 678.";
  if ((p.bio ?? "").length > 600) return "Keep your bio under 600 characters.";
  if (p.mentorOptIn && !p.directoryOptIn)
    return "To offer mentoring you must also appear in the alumni directory.";
  if (p.directoryOptIn && !p.industry?.trim())
    return "Say which industry you work in so students can find you.";
  if (p.firstJobAt && p.firstJobAt.getTime() > now.getTime() + 31 * DAY)
    return "Your first job date cannot be in the future.";
  return null;
}
export const profileStale = (confirmedAt: Date | null, now: Date) =>
  !confirmedAt || now.getTime() - confirmedAt.getTime() > 365 * DAY;
export function completeness(p: Profile): { pct: number; missing: string[] } {
  const checks: [string, boolean][] = [
    ["graduation year", p.graduationYear !== null],
    ["what you are doing now", p.employmentStatus !== "unknown"],
    ["employer or business", !WORKING.has(p.employmentStatus) || !!p.employerName],
    ["industry", !!p.industry],
    ["location", !!p.location],
    ["phone number", !!p.phone],
  ];
  return {
    pct: Math.round((checks.filter((c) => c[1]).length / checks.length) * 100),
    missing: checks.filter((c) => !c[1]).map((c) => c[0]),
  };
}

// ---- opportunities
export const OPP_KINDS = [
  { id: "job", label: "Job" },
  { id: "internship", label: "Internship" },
  { id: "apprenticeship", label: "Apprenticeship" },
  { id: "contract", label: "Contract or freelance" },
  { id: "volunteering", label: "Volunteering" },
] as const;
const FEE_WORDS =
  /(registration fee|application fee|processing fee|pay (?:a )?fee|send (?:us )?money|deposit (?:is )?required|mpesa .{0,20}to apply|training fee)/i;
export function opportunityProblem(
  o: {
    title: string;
    kind: string;
    organisation: string;
    description: string;
    applyBy: Date;
    contactEmail: string | null;
  },
  now: Date,
): string | null {
  if (!OPP_KINDS.some((k) => k.id === o.kind)) return "Choose the kind of opportunity.";
  if (o.title.trim().length < 6) return "Give the opportunity a title of at least 6 characters.";
  if (o.organisation.trim().length < 2) return "Name the organisation.";
  if (o.description.trim().length < 60)
    return "Describe the role in at least 60 characters: duties, requirements and how to apply.";
  if (FEE_WORDS.test(`${o.title} ${o.description}`))
    return "Opportunities that ask candidates to pay a fee cannot be listed.";
  if (Number.isNaN(o.applyBy.getTime()) || o.applyBy.getTime() <= now.getTime())
    return "The application deadline must be in the future.";
  if (o.applyBy.getTime() > now.getTime() + 180 * DAY)
    return "The deadline is more than 180 days away. List it closer to the date.";
  if (o.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.contactEmail))
    return "The contact email is not valid.";
  return null;
}
export const oppCode = (n: number, now: Date) =>
  `OPP-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
export const isOpen = (o: { status: string; applyBy: Date }, now: Date) =>
  o.status === "published" && o.applyBy.getTime() > now.getTime();

// ---- corrections (DPA: a controller must act on a correction request without undue delay; the college's own limit is 14 days)
export const CORRECTION_DAYS = 14;
export const FIELDS = [
  { id: "phone", label: "Phone number", official: false },
  { id: "employerName", label: "Employer", official: false },
  { id: "jobTitle", label: "Job title", official: false },
  { id: "location", label: "Location", official: false },
  { id: "bio", label: "Bio", official: false },
  { id: "fullName", label: "Name on college records", official: true },
  { id: "graduationYear", label: "Graduation year", official: true },
] as const;
export const reviewerRoles = (field: string): string[] =>
  FIELDS.find((f) => f.id === field)?.official
    ? ["REGISTRAR", "SUPER_ADMIN"]
    : ["CAREER_OFFICER", "REGISTRAR", "SUPER_ADMIN"];
export function correctionProblem(
  c: { field: string; current: string | null; requested: string; reason: string },
  openFields: string[],
): string | null {
  const f = FIELDS.find((x) => x.id === c.field);
  if (!f) return "Choose which detail is wrong.";
  const req = c.requested.trim();
  if (!req) return "Enter the correct value.";
  if ((c.current ?? "").trim() === req) return "That is already what we hold.";
  if (openFields.includes(c.field)) return "You already have an open request for that detail.";
  if (c.field === "phone" && !normalisePhone(req))
    return "Enter a Kenyan mobile number such as 0712 345 678.";
  if (c.field === "graduationYear" && !/^(19|20)\d{2}$/.test(req))
    return "Enter a four-digit year.";
  if (c.field === "bio" && req.length > 600) return "Keep your bio under 600 characters.";
  if (f.official && c.reason.trim().length < 30)
    return "A change to the college record needs a reason of at least 30 characters, for example what document shows the correct value.";
  if (!f.official && c.reason.trim().length < 10) return "Say why, in at least 10 characters.";
  return null;
}
export const correctionClock = (status: string, dueBy: Date, now: Date) => ({
  open: ["submitted", "in_review"].includes(status),
  daysLeft: Math.ceil((dueBy.getTime() - now.getTime()) / DAY),
  overdue: ["submitted", "in_review"].includes(status) && dueBy.getTime() < now.getTime(),
});
export const correctionCode = (n: number, now: Date) =>
  `COR-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
export function decisionProblem(
  role: string,
  field: string,
  status: string,
  approve: boolean,
  note: string,
): string | null {
  if (!reviewerRoles(field).includes(role))
    return FIELDS.find((f) => f.id === field)?.official
      ? "Only the Registrar can change the college record."
      : "Your role cannot decide this request.";
  if (!["submitted", "in_review"].includes(status)) return `A ${status} request cannot be decided.`;
  if (!approve && note.trim().length < 15) return "Tell the person why, in at least 15 characters.";
  return null;
}

// ---- analytics (ALU-010)
export type Row = {
  programmeId: string | null;
  graduationYear: number | null;
  employmentStatus: string;
  confirmedAt: Date | null;
  monthsToJob: number | null;
  directoryOptIn: boolean;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
export function cell(n: number): number | null {
  return n >= MIN_CELL ? n : null;
}
export function analyse(rows: Row[], now: Date) {
  const known = rows.filter((r) => r.employmentStatus !== "unknown");
  const group = (key: (r: Row) => string) => {
    const m = new Map<string, Row[]>();
    for (const r of known) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    return [...m.entries()]
      .map(([k, g]) => {
        const working = g.filter((r) => WORKING.has(r.employmentStatus)).length;
        const study = g.filter((r) => r.employmentStatus === "further_study").length;
        return g.length >= MIN_CELL
          ? {
              key: k,
              n: g.length,
              employedPct: pct(working, g.length),
              employedOrStudyPct: pct(working + study, g.length),
              seekingPct: pct(g.filter((r) => r.employmentStatus === "seeking").length, g.length),
            }
          : {
              key: k,
              n: null as number | null,
              employedPct: null as number | null,
              employedOrStudyPct: null as number | null,
              seekingPct: null as number | null,
            };
      })
      .sort((a, b) => String(a.key).localeCompare(String(b.key)));
  };
  const months = known
    .map((r) => r.monthsToJob)
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  const status = EMPLOYMENT.map((e) => ({
    id: e.id,
    label: e.label,
    n: known.filter((r) => r.employmentStatus === e.id).length,
  })).map((s) => ({ ...s, n: cell(s.n), hidden: s.n > 0 && s.n < MIN_CELL }));
  return {
    alumni: rows.length,
    withStatus: known.length,
    coverage: pct(known.length, rows.length),
    stale: rows.filter((r) => profileStale(r.confirmedAt, now)).length,
    inDirectory: cell(rows.filter((r) => r.directoryOptIn).length),
    status,
    byProgramme: group((r) => r.programmeId ?? "unknown"),
    byYear: group((r) => String(r.graduationYear ?? "unknown")),
    medianMonthsToJob:
      months.length >= MIN_CELL ? months[Math.floor((months.length - 1) / 2)] : null,
    note: `Groups of fewer than ${MIN_CELL} people are hidden. No individual record can be seen here.`,
  };
}
