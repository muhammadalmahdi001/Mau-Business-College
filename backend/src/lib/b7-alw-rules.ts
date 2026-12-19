// B7 TVC-017 assessor licence watch: licences nearing expiry, sessions planned after a licence lapses and uneven assessor load. Pure.
import { DAY } from "./b6-util.js";

export const WARN_DAYS = 45;
export type Lic = { id: string; userId: string; bodyCode: string; expiresAt: Date; status: string };
export type Sess = { id: string; assessorId: string; sessionDate: Date; status: string };

export function licenceState(l: Lic, now: Date): "lapsed" | "expiring" | "suspended" | "valid" {
  if (l.status === "suspended") return "suspended";
  const d = Math.ceil((l.expiresAt.getTime() - now.getTime()) / DAY);
  return d < 0 ? "lapsed" : d <= WARN_DAYS ? "expiring" : "valid";
}
export const daysLeft = (l: Lic, now: Date) =>
  Math.ceil((l.expiresAt.getTime() - now.getTime()) / DAY);
/** Planned sessions that fall after the licence ends, or while it is suspended or lapsed. */
export function exposed(l: Lic, sessions: Sess[], now: Date) {
  return sessions.filter(
    (s) =>
      s.assessorId === l.id &&
      s.status === "planned" &&
      s.sessionDate >= now &&
      (s.sessionDate > l.expiresAt || l.status !== "active"),
  );
}
export function busiest(sessions: Sess[], now: Date, horizonDays = 30) {
  const end = new Date(now.getTime() + horizonDays * DAY);
  const m = new Map<string, number>();
  for (const s of sessions)
    if (s.status === "planned" && s.sessionDate >= now && s.sessionDate <= end)
      m.set(s.assessorId, (m.get(s.assessorId) ?? 0) + 1);
  return m;
}
export const SESSIONS_PER_MONTH_CAP = 12;
