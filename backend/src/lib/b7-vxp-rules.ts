// B7 ATT-003 expiry watch: which verified employers are about to stop being usable and how full they are. Pure.
import { DAY } from "./b6-util.js";

export const WARN_DAYS = 60;
export type Ver = {
  employerId: string;
  status: string;
  validUntil: Date | null;
  insuranceUntil: Date | null;
  maxStudents: number;
};
export type Finding = {
  kind: "verification" | "insurance";
  on: Date;
  days: number;
  state: "expired" | "soon";
};

export function findings(v: Ver, now: Date): Finding[] {
  const out: Finding[] = [];
  const add = (kind: Finding["kind"], on: Date | null) => {
    if (!on) return;
    const days = Math.ceil((on.getTime() - now.getTime()) / DAY);
    if (days < 0) out.push({ kind, on, days, state: "expired" });
    else if (days <= WARN_DAYS) out.push({ kind, on, days, state: "soon" });
  };
  if (v.status === "verified") {
    add("verification", v.validUntil);
    add("insurance", v.insuranceUntil);
  }
  return out;
}
export const capacity = (active: number, max: number) => ({
  active,
  max,
  free: Math.max(0, max - active),
  state: active > max ? "over" : active === max ? "full" : "open",
});
/** The newest decision per employer is the one that counts. */
export function latest<T extends { employerId: string; createdAt: Date }>(rows: T[]): T[] {
  const m = new Map<string, T>();
  for (const r of rows) {
    const c = m.get(r.employerId);
    if (!c || c.createdAt < r.createdAt) m.set(r.employerId, r);
  }
  return [...m.values()];
}
export const severity = (f: Finding[]) =>
  f.some((x) => x.state === "expired") ? 2 : f.length ? 1 : 0;
