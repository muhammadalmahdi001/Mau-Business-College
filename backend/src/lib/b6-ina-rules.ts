// B6 IAM-030 inactive account handling. Pure: who is a candidate, who is protected, and what may be executed.
import { DAY } from "./b6-util.js";

export const THRESHOLDS = [
  { id: 60, label: "60 days" },
  { id: 90, label: "90 days" },
  { id: 180, label: "180 days" },
  { id: 365, label: "1 year" },
];
export const MIN_THRESHOLD = 45;
/** Roles whose accounts are used in bursts (a student may be away on holiday, an applicant between cycles). They get a longer leash. */
export const LONG_LEASH: Record<string, number> = {
  STUDENT: 2,
  ALUMNUS: 3,
  APPLICANT: 2,
  EMPLOYER: 2,
  EXTERNAL_EXAMINER: 3,
  REGULATORY_INSPECTOR: 3,
  OBSERVER: 2,
  BOARD_MEMBER: 2,
};
export const PROTECTED_ROLES = new Set(["SUPER_ADMIN"]);
export type U = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
};
export const lastSeen = (u: Pick<U, "lastLoginAt" | "createdAt">) => u.lastLoginAt ?? u.createdAt;
export const idleDays = (u: Pick<U, "lastLoginAt" | "createdAt">, now: Date) =>
  Math.floor((now.getTime() - lastSeen(u).getTime()) / DAY);
export const thresholdFor = (role: string, base: number) => base * (LONG_LEASH[role] ?? 1);
export const thresholdProblem = (d: number) =>
  !Number.isInteger(d) || d < MIN_THRESHOLD
    ? `Use at least ${MIN_THRESHOLD} days.`
    : d > 1095
      ? "Use three years or less."
      : null;

export type Skip = { id: string; email: string; reason: string };
/** `holds` are users who may not be disabled right now (open case, active invigilation, pending approval of their own). */
export function pick(
  users: U[],
  base: number,
  now: Date,
  holds: Map<string, string>,
): {
  candidates: {
    userId: string;
    email: string;
    role: string;
    lastSeen: string;
    daysIdle: number;
    neverSignedIn: boolean;
  }[];
  protectedCount: number;
  held: Skip[];
} {
  const candidates: ReturnType<typeof pick>["candidates"] = [];
  const held: Skip[] = [];
  let protectedCount = 0;
  for (const u of users) {
    if (!u.isActive) continue;
    if (PROTECTED_ROLES.has(u.role)) {
      protectedCount++;
      continue;
    }
    const idle = idleDays(u, now);
    if (idle < thresholdFor(u.role, base)) continue;
    const h = holds.get(u.id);
    if (h) {
      held.push({ id: u.id, email: u.email, reason: h });
      continue;
    }
    candidates.push({
      userId: u.id,
      email: u.email,
      role: u.role,
      lastSeen: lastSeen(u).toISOString(),
      daysIdle: idle,
      neverSignedIn: !u.lastLoginAt,
    });
  }
  candidates.sort((a, b) => b.daysIdle - a.daysIdle);
  return { candidates, protectedCount, held };
}
/** The last working account for a role must not be disabled by a sweep. */
export function lastOfRole(
  candidates: { userId: string; role: string }[],
  activeByRole: Map<string, number>,
): Set<string> {
  const left = new Map(activeByRole);
  const keep = new Set<string>();
  for (const c of candidates) {
    const n = left.get(c.role) ?? 0;
    if (n <= 1 && ["PRINCIPAL", "REGISTRAR", "ICT_ADMIN"].includes(c.role)) {
      keep.add(c.userId);
      continue;
    }
    left.set(c.role, n - 1);
  }
  return keep;
}
export const executeProblem = (status: string, createdAt: Date, now: Date) =>
  status !== "approved"
    ? "Only an approved sweep can be run."
    : now.getTime() - createdAt.getTime() > 14 * DAY
      ? "This proposal is older than 14 days. Create a new one so the list is fresh."
      : null;
export const decideProblem = (status: string, creatorId: string, actorId: string) =>
  status !== "proposed"
    ? `This sweep is already ${status}.`
    : creatorId === actorId
      ? "Someone other than the person who created the sweep must approve it."
      : null;
