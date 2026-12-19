// A24 (WEL001, WEL006, WEL007, WEL011, WEL012) — counselling and accommodation workflow. Pure functions returning string | null.
export const COUNSELLING_STATUSES = ["requested", "scheduled", "completed", "referred"] as const;
export type CounsellingStatus = (typeof COUNSELLING_STATUSES)[number];
export const ACCOMMODATION_DECISIONS = ["approved", "in_place", "denied"] as const;

/** Institutional services a counsellor may refer a student to (WEL006). A free-text target would let a typo send a student nowhere. */
export const REFERRAL_SERVICES = [
  "Student counselling",
  "Health unit",
  "Financial aid office",
  "Disability services",
  "Chaplaincy",
  "Academic advising",
  "Safeguarding office",
] as const;
export const NOTE_MAX = 2000;
export const DECISION_NOTE_MAX = 500;

const ALLOWED: Record<CounsellingStatus, CounsellingStatus[]> = {
  requested: ["scheduled", "referred", "completed"],
  scheduled: ["scheduled", "completed", "referred"], // re-scheduling stays "scheduled"
  completed: [],
  referred: [],
};

export function counsellingMoveProblem(o: {
  from: string;
  to: string;
  scheduledAt: Date | null;
  referredTo: string | null | undefined;
  now: Date;
}): string | null {
  const from = o.from as CounsellingStatus;
  if (!(COUNSELLING_STATUSES as readonly string[]).includes(o.to)) return "Unknown status.";
  if (!ALLOWED[from]) return "This request is in an unknown state.";
  if (!ALLOWED[from].includes(o.to as CounsellingStatus))
    return from === o.to ? `Already ${from}.` : `A ${from} request cannot become ${o.to}.`;
  if (o.to === "scheduled") {
    if (!o.scheduledAt || Number.isNaN(o.scheduledAt.getTime()))
      return "Choose a date and time for the appointment.";
    if (o.scheduledAt.getTime() <= o.now.getTime()) return "The appointment must be in the future.";
  }
  if (o.to === "referred" && !(REFERRAL_SERVICES as readonly string[]).includes(o.referredTo ?? ""))
    return "Choose the service the student is being referred to.";
  return null;
}

export function accommodationDecisionProblem(o: {
  current: string;
  to: string;
  note: string | undefined;
}): string | null {
  if (!(ACCOMMODATION_DECISIONS as readonly string[]).includes(o.to)) return "Invalid status.";
  if (o.current === "denied")
    return "A denied request is closed. Ask the student to submit a new one.";
  if (o.current === o.to) return `Already ${o.to}.`;
  if (o.to === "denied" && !(o.note ?? "").trim())
    return "Give the student a reason for the denial.";
  if ((o.note ?? "").length > DECISION_NOTE_MAX)
    return `A note can be at most ${DECISION_NOTE_MAX} characters.`;
  return null;
}

/** Only these fields reach the student. counsellorNote is private to staff. */
export function studentCounsellingView(r: {
  id: string;
  reason: string;
  preferredMode: string;
  status: string;
  scheduledAt: Date | null;
  referredTo: string | null;
  createdAt: Date;
}) {
  return {
    id: r.id,
    reason: r.reason,
    preferredMode: r.preferredMode,
    status: r.status,
    scheduledAt: r.scheduledAt,
    referredTo: r.referredTo,
    createdAt: r.createdAt,
  };
}
export function studentAccommodationView(r: {
  id: string;
  needDescription: string;
  status: string;
  decisionNote: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: r.id,
    needDescription: r.needDescription,
    status: r.status,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt,
    createdAt: r.createdAt,
  };
}

/** WEL012: a staff view of how long a request has waited; open requests older than `days` are flagged. */
export function waitingDays(createdAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 86_400_000));
}
export function isOverdue(r: { status: string; createdAt: Date }, now: Date, days = 3): boolean {
  return r.status === "requested" && waitingDays(r.createdAt, now) >= days;
}
