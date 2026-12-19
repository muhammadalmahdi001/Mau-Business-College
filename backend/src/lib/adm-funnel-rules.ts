// B2 ADS-006/009/010 and APP-006/008 — pure funnel and capacity analytics for the admissions desk.
import { daysBetween, median, pct, round, countBy } from "./b2-stats-rules.js";

export type AppFact = { id: string; status: string; programmeId: string; createdAt: Date };
export type OfferFact = {
  applicationId: string;
  status: string;
  issuedAt: Date | null;
  respondedAt: Date | null;
  expiresAt: Date | null;
  programmeId: string;
  intakeKey: string;
};

export const FUNNEL_ORDER = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "WAITLISTED",
  "ADMITTED",
  "REGISTERED",
  "REJECTED",
] as const;

export function funnel(apps: AppFact[]) {
  const c = countBy(apps, (a) => a.status);
  return FUNNEL_ORDER.map((stage) => ({
    stage,
    count: c[stage] ?? 0,
    sharePct: pct(c[stage] ?? 0, apps.length),
  }));
}

export type OfferStats = {
  issued: number;
  accepted: number;
  declined: number;
  expired: number;
  withdrawn: number;
  pending: number;
  acceptancePct: number;
  medianDaysToRespond: number;
};

export function offerStats(offers: OfferFact[]): OfferStats {
  const c = countBy(offers, (o) => o.status);
  const answered = (c.accepted ?? 0) + (c.declined ?? 0);
  const days = offers
    .filter(
      (o) => o.issuedAt && o.respondedAt && (o.status === "accepted" || o.status === "declined"),
    )
    .map((o) => daysBetween(o.issuedAt as Date, o.respondedAt as Date));
  return {
    issued: offers.length,
    accepted: c.accepted ?? 0,
    declined: c.declined ?? 0,
    expired: c.expired ?? 0,
    withdrawn: c.withdrawn ?? 0,
    pending: c.issued ?? 0,
    acceptancePct: pct(c.accepted ?? 0, answered),
    medianDaysToRespond: round(median(days)),
  };
}

export type CapacityLine = {
  programmeId: string;
  intakeKey: string;
  capacity: number;
  committed: number;
  free: number;
  usedPct: number;
  band: "open" | "nearly_full" | "full" | "over";
};

/** Seats committed = offers still pending or accepted. Over capacity is possible only through a recorded override. */
export function capacityLines(
  caps: { programmeId: string; intakeKey: string; capacity: number }[],
  offers: OfferFact[],
): CapacityLine[] {
  return caps.map((c) => {
    const committed = offers.filter(
      (o) =>
        o.programmeId === c.programmeId &&
        o.intakeKey === c.intakeKey &&
        (o.status === "issued" || o.status === "accepted"),
    ).length;
    const usedPct = pct(committed, c.capacity);
    return {
      ...c,
      committed,
      free: Math.max(0, c.capacity - committed),
      usedPct,
      band:
        committed > c.capacity
          ? "over"
          : committed === c.capacity
            ? "full"
            : usedPct >= 90
              ? "nearly_full"
              : "open",
    };
  });
}

/** Days an application has been waiting for a decision, oldest first. */
export function waiting(apps: AppFact[], now: Date, minDays = 7) {
  return apps
    .filter((a) => a.status === "SUBMITTED" || a.status === "UNDER_REVIEW")
    .map((a) => ({ id: a.id, status: a.status, days: Math.floor(daysBetween(a.createdAt, now)) }))
    .filter((a) => a.days >= minDays)
    .sort((a, b) => b.days - a.days);
}

export function appealStats(
  appeals: {
    status: string;
    decisionStatus: string | null;
    createdAt: Date;
    decidedAt: Date | null;
  }[],
) {
  const decided = appeals.filter((a) => a.decidedAt);
  const upheld = decided.filter(
    (a) => a.decisionStatus === "upheld" || a.decisionStatus === "granted",
  ).length;
  return {
    filed: appeals.length,
    open: appeals.filter((a) => !a.decidedAt).length,
    decided: decided.length,
    upheldPct: pct(upheld, decided.length),
    medianDaysToDecide: round(
      median(decided.map((a) => daysBetween(a.createdAt, a.decidedAt as Date))),
    ),
  };
}
