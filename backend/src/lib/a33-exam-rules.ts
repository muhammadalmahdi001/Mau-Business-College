// A33 cluster 2 — pure rules for exam scheduling, eligibility, registration sync, timetable, candidate sets, auto-submit, marking allocation and grade-sync failures. No prisma import.
const MIN = 60_000,
  DAY = 86_400_000;
export type Slot = { startsAt: Date; endsAt: Date; venue: string };
export const overlaps = (
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
) => a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();
// EXM002
export function scheduleProblem(
  i: {
    startsAt: Date;
    durationMinutes: number | null;
    venue: string;
    capacity: number | null;
    candidates: number;
  },
  now: Date,
): string | null {
  if (!(i.venue ?? "").trim() || i.venue.length > 120) return "Name the venue or room.";
  if (!i.durationMinutes || i.durationMinutes < 10 || i.durationMinutes > 480)
    return "The assessment needs a length between 10 minutes and 8 hours.";
  if (i.startsAt.getTime() < now.getTime() + 2 * 3_600_000)
    return "Schedule at least 2 hours ahead.";
  if (i.capacity !== null && (!Number.isInteger(i.capacity) || i.capacity < 1))
    return "Capacity must be a whole number of seats.";
  if (i.capacity !== null && i.candidates > i.capacity)
    return `${i.candidates} candidates are registered but the venue seats ${i.capacity}.`;
  return null;
}
export const slotEnd = (startsAt: Date, durationMinutes: number) =>
  new Date(startsAt.getTime() + durationMinutes * MIN);
export const venueClash = (slot: Slot, others: Slot[]) =>
  others.find(
    (o) => o.venue.trim().toLowerCase() === slot.venue.trim().toLowerCase() && overlaps(slot, o),
  ) ?? null;
export const candidateClashes = (
  slot: Slot,
  theirs: { assessmentId: string; startsAt: Date; endsAt: Date }[],
) => theirs.filter((t) => overlaps(slot, t)).map((t) => t.assessmentId);
export function rescheduleProblem(i: {
  reason: string;
  sameAsBefore: boolean;
  alreadyStarted: boolean;
}): string | null {
  if (i.alreadyStarted) return "This sitting has already started and cannot be moved.";
  if (i.sameAsBefore) return "Nothing changed.";
  if ((i.reason ?? "").trim().length < 8)
    return "Give the reason for the change (candidates are told).";
  return null;
}
// EXM004
export type EligibilityPolicy = {
  requireFeeClearance: boolean;
  maxOutstanding: number;
  requireEnrolment: boolean;
};
export const DEFAULT_ELIGIBILITY: EligibilityPolicy = {
  requireFeeClearance: false,
  maxOutstanding: 0,
  requireEnrolment: true,
};
export function normaliseEligibility(raw: unknown): EligibilityPolicy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n =
    typeof o.maxOutstanding === "number" && Number.isFinite(o.maxOutstanding)
      ? Math.min(10_000_000, Math.max(0, Math.round(o.maxOutstanding)))
      : 0;
  return {
    requireFeeClearance: o.requireFeeClearance === true,
    maxOutstanding: n,
    requireEnrolment: o.requireEnrolment !== false,
  };
}
export function eligibilityDecision(
  f: {
    enrolmentAllowed: boolean;
    enrolmentReason?: string | null;
    attendanceBlock: string | null;
    identityBlock: string | null;
    outstanding: number;
    attemptsLeft: boolean;
  },
  p: EligibilityPolicy,
): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (p.requireEnrolment && !f.enrolmentAllowed)
    reasons.push(f.enrolmentReason || "You are not currently enrolled in this course.");
  if (f.attendanceBlock) reasons.push(f.attendanceBlock);
  if (f.identityBlock) reasons.push(f.identityBlock);
  if (p.requireFeeClearance && f.outstanding > p.maxOutstanding)
    reasons.push(
      "Overdue fees must be cleared before you can sit this exam. Please see the finance office.",
    );
  if (!f.attemptsLeft) reasons.push("No attempts are left on this assessment.");
  return { eligible: reasons.length === 0, reasons };
}
// EXM005
export function registrationDiff(
  enrolled: string[],
  rows: { studentId: string; status: string }[],
) {
  const enr = new Set(enrolled),
    have = new Map(rows.map((r) => [r.studentId, r.status]));
  return {
    toAdd: enrolled.filter((s) => !have.has(s)),
    toRestore: enrolled.filter((s) => have.get(s) === "withdrawn"),
    toWithdraw: rows
      .filter((r) => r.status === "registered" && !enr.has(r.studentId))
      .map((r) => r.studentId),
  };
}
// EXM006
export type TimetableEntry = {
  assessmentId: string;
  title: string;
  courseTitle: string;
  startsAt: Date;
  endsAt: Date;
  venue: string | null;
  section: string | null;
};
export const groupByDay = (es: TimetableEntry[]) => {
  const m = new Map<string, TimetableEntry[]>();
  for (const e of [...es].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    const k = e.startsAt.toISOString().slice(0, 10);
    m.set(k, [...(m.get(k) ?? []), e]);
  }
  return [...m].map(([day, entries]) => ({ day, entries }));
};
const icsDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const icsEscape = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
export function timetableIcs(es: TimetableEntry[], stamp: Date): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Measur//Exam timetable//EN"];
  for (const e of es)
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.assessmentId}@measur`,
      `DTSTAMP:${icsDate(stamp)}`,
      `DTSTART:${icsDate(e.startsAt)}`,
      `DTEND:${icsDate(e.endsAt)}`,
      `SUMMARY:${icsEscape(`${e.title} (${e.courseTitle})`)}`,
      ...(e.venue ? [`LOCATION:${icsEscape(e.venue)}`] : []),
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
// EXM013
export function mulberry(seedText: string) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
export function assignSets(
  pool: string[],
  candidates: string[],
  size: number,
  seed: string,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const use = new Map(pool.map((q) => [q, 0]));
  const rnd = mulberry(seed);
  for (const c of candidates) {
    const order = [...pool].sort((a, b) => use.get(a)! - use.get(b)! || rnd() - 0.5); // least-used first keeps exposure even
    const pick = order.slice(0, size);
    pick.forEach((q) => use.set(q, use.get(q)! + 1));
    out.set(c, pick);
  }
  return out;
}
export function candidateSetProblem(ids: string[], poolIds: string[]): string | null {
  if (!Array.isArray(ids) || ids.length === 0) return "A set needs at least one question.";
  if (new Set(ids).size !== ids.length) return "A question appears twice in the set.";
  const pool = new Set(poolIds);
  const stray = ids.filter((q) => !pool.has(q));
  return stray.length ? `${stray.length} question(s) are not part of this paper.` : null;
}
export const applySet = <T extends { id: string }>(
  questions: T[],
  setIds: string[] | null,
): T[] => {
  if (!setIds) return questions;
  const by = new Map(questions.map((q) => [q.id, q]));
  return setIds.map((id) => by.get(id)).filter((q): q is T => !!q);
};
// EXM016
export const SUBMIT_GRACE_SECONDS = 30;
export function sessionExpired(i: {
  startedAt: Date;
  durationMinutes: number | null;
  extraMinutes: number;
  now: Date;
}): boolean {
  if (!i.durationMinutes) return false;
  return (
    i.now.getTime() >
    i.startedAt.getTime() +
      (i.durationMinutes + Math.max(0, i.extraMinutes)) * MIN +
      SUBMIT_GRACE_SECONDS * 1000
  );
}
// EXM026
export function allocateMarkers(
  submissionIds: string[],
  markers: string[],
  opts: { secondMarkPercent: number; alreadyAllocated?: Set<string> },
) {
  if (!markers.length)
    return {
      allocations: [] as { submissionId: string; markerId: string; role: "first" | "second" }[],
      problem: "Choose at least one marker.",
    };
  const load = new Map(markers.map((m) => [m, 0]));
  const out: { submissionId: string; markerId: string; role: "first" | "second" }[] = [];
  const todo = submissionIds.filter((s) => !opts.alreadyAllocated?.has(s));
  const second = new Set(
    markers.length > 1
      ? todo.filter(
          (_, i) =>
            Math.floor(((i + 1) * opts.secondMarkPercent) / 100) >
            Math.floor((i * opts.secondMarkPercent) / 100),
        )
      : [],
  );
  for (const s of todo) {
    const first = [...load].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0][0];
    load.set(first, load.get(first)! + 1);
    out.push({ submissionId: s, markerId: first, role: "first" });
    if (second.has(s)) {
      const other = [...load]
        .filter(([m]) => m !== first)
        .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0][0];
      load.set(other, load.get(other)! + 1);
      out.push({ submissionId: s, markerId: other, role: "second" });
    }
  }
  return { allocations: out, problem: null as string | null };
}
export function allocationProblem(i: {
  markers: string[];
  secondMarkPercent: number;
  unmarkedScripts: number;
}): string | null {
  if (!i.markers.length) return "Choose at least one marker.";
  if (new Set(i.markers).size !== i.markers.length) return "A marker is listed twice.";
  if (
    !Number.isInteger(i.secondMarkPercent) ||
    i.secondMarkPercent < 0 ||
    i.secondMarkPercent > 100
  )
    return "Second-marking share is 0 to 100 percent.";
  if (i.unmarkedScripts === 0) return "There are no scripts waiting to be allocated.";
  return null;
}
// GRD042
export const MAX_GRADE_SYNC_ATTEMPTS = 6;
export function classifySyncError(message: string): "transient" | "permanent" {
  const m = message.toLowerCase();
  if (
    /(invalid|not found|unknown|no such|forbidden|access control|permission|missing required|invalidparameter|invalidtoken)/.test(
      m,
    )
  )
    return "permanent";
  return "transient"; // timeouts, 5xx, connection resets, rate limits
}
export function nextRetryAt(attempts: number, now: Date): Date | null {
  if (attempts >= MAX_GRADE_SYNC_ATTEMPTS) return null;
  return new Date(now.getTime() + Math.min(6 * 3_600_000, 2 ** attempts * 5 * MIN));
}
export const gradePayloadProblem = (p: {
  percent: number | null;
  studentId: string;
  itemId: string;
}): string | null =>
  p.percent === null || !Number.isFinite(p.percent) || p.percent < 0 || p.percent > 100
    ? "The grade is not a percentage between 0 and 100, so it was not sent."
    : null;
