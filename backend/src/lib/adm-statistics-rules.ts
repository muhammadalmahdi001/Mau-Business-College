// B3 ADS-014 — pure rules for admission statistics.
export type StatApp = {
  id: string;
  programmeId: string;
  status: string;
  createdAt: Date;
  firstDecisionAt: Date | null;
};
export type StatOffer = {
  applicationId: string;
  status: string;
  issuedAt: Date;
  respondedAt: Date | null;
};
export type ProgrammeLine = {
  programmeId: string;
  name: string;
  applications: number;
  underReview: number;
  admitted: number;
  waitlisted: number;
  rejected: number;
  registered: number;
  admitPct: number;
  registerPct: number;
  medianDaysToDecision: number | null;
};

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
}
export const daysBetween = (a: Date, b: Date) =>
  Math.max(0, Math.round(((b.getTime() - a.getTime()) / 86_400_000) * 10) / 10);

export function programmeLines(apps: StatApp[], names: Map<string, string>): ProgrammeLine[] {
  const ids = [...new Set(apps.map((a) => a.programmeId))];
  return ids
    .map((id) => {
      const mine = apps.filter((a) => a.programmeId === id);
      const c = (s: string) => mine.filter((a) => a.status === s).length;
      const days = mine
        .filter((a) => a.firstDecisionAt)
        .map((a) => daysBetween(a.createdAt, a.firstDecisionAt as Date));
      const decided = c("ADMITTED") + c("REGISTERED") + c("REJECTED") + c("WAITLISTED");
      return {
        programmeId: id,
        name: names.get(id) ?? "Programme",
        applications: mine.length,
        underReview: c("SUBMITTED") + c("UNDER_REVIEW"),
        admitted: c("ADMITTED"),
        waitlisted: c("WAITLISTED"),
        rejected: c("REJECTED"),
        registered: c("REGISTERED"),
        admitPct: pct(c("ADMITTED") + c("REGISTERED"), decided),
        registerPct: pct(c("REGISTERED"), c("ADMITTED") + c("REGISTERED")),
        medianDaysToDecision: median(days),
      };
    })
    .sort((a, b) => b.applications - a.applications);
}

export function monthSeries(
  apps: StatApp[],
  months: number,
  now: Date,
): { month: string; applications: number; admitted: number }[] {
  const out: { month: string; applications: number; admitted: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const inMonth = apps.filter(
      (a) =>
        a.createdAt.getUTCFullYear() === d.getUTCFullYear() &&
        a.createdAt.getUTCMonth() === d.getUTCMonth(),
    );
    out.push({
      month: key,
      applications: inMonth.length,
      admitted: inMonth.filter((a) => a.status === "ADMITTED" || a.status === "REGISTERED").length,
    });
  }
  return out;
}

export function offerLine(offers: StatOffer[]) {
  const c = (s: string) => offers.filter((o) => o.status === s).length;
  const replies = offers
    .filter((o) => o.respondedAt)
    .map((o) => daysBetween(o.issuedAt, o.respondedAt as Date));
  return {
    issued: offers.length,
    accepted: c("accepted"),
    declined: c("declined"),
    expired: c("expired"),
    withdrawn: c("withdrawn"),
    pending: c("issued"),
    acceptancePct: pct(c("accepted"), c("accepted") + c("declined") + c("expired")),
    medianDaysToReply: median(replies),
  };
}

export function toCsv(lines: ProgrammeLine[]): string {
  const head = [
    "Programme",
    "Applications",
    "In review",
    "Admitted",
    "Waitlisted",
    "Rejected",
    "Registered",
    "Admit rate %",
    "Registration rate %",
    "Median days to decision",
  ];
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    head.join(","),
    ...lines.map((l) =>
      [
        l.name,
        l.applications,
        l.underReview,
        l.admitted,
        l.waitlisted,
        l.rejected,
        l.registered,
        l.admitPct,
        l.registerPct,
        l.medianDaysToDecision,
      ]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}

export function rangeProblem(from: string | undefined, to: string | undefined): string | null {
  if (from && Number.isNaN(Date.parse(from))) return "The start date is not a date.";
  if (to && Number.isNaN(Date.parse(to))) return "The end date is not a date.";
  if (from && to && new Date(from) > new Date(to)) return "The start date is after the end date.";
  return null;
}
