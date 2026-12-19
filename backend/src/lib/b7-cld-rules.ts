// B7 CNL-006/008 caseload: how requests and plans are spread across counsellors and how quickly students are first contacted. Pure.
import { DAY } from "./b6-util.js";

export const FIRST_CONTACT_DAYS = 3;
export const AGED_DAYS = 14;
export const HEAVY_FACTOR = 1.5;

export type Req = {
  id: string;
  status: string;
  createdAt: Date;
  handledById: string | null;
  closedAt: Date | null;
};
export type Attempt = { requestId: string; attemptedAt: Date };

export const isOpen = (r: Req) =>
  !r.closedAt && (r.status === "requested" || r.status === "scheduled");
export function firstContact(r: Req, attempts: Attempt[], now: Date) {
  const first = attempts
    .filter((a) => a.requestId === r.id)
    .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime())[0];
  if (first) {
    const days = (first.attemptedAt.getTime() - r.createdAt.getTime()) / DAY;
    return {
      reached: true,
      days: Math.max(0, Math.round(days * 10) / 10),
      late: days > FIRST_CONTACT_DAYS,
    };
  }
  const waited = (now.getTime() - r.createdAt.getTime()) / DAY;
  return {
    reached: false,
    days: Math.max(0, Math.round(waited * 10) / 10),
    late: waited > FIRST_CONTACT_DAYS,
  };
}
export const ageBand = (r: Req, now: Date) => {
  const d = (now.getTime() - r.createdAt.getTime()) / DAY;
  return d > AGED_DAYS ? "aged" : d > FIRST_CONTACT_DAYS ? "waiting" : "new";
};
export type Load = {
  counsellorId: string;
  openCases: number;
  activePlans: number;
  plansDue: number;
};
export function flag(l: Load, loads: Load[]): "heavy" | "light" | "even" {
  const pts = (x: Load) => x.openCases + x.activePlans;
  const avg = loads.length ? loads.reduce((n, x) => n + pts(x), 0) / loads.length : 0;
  if (avg === 0) return "even";
  if (pts(l) > avg * HEAVY_FACTOR) return "heavy";
  if (pts(l) < avg * 0.5) return "light";
  return "even";
}
/** Who should take the next unassigned case: lowest combined load. */
export const nextFree = (loads: Load[]) =>
  [...loads].sort((a, b) => a.openCases + a.activePlans - (b.openCases + b.activePlans))[0]
    ?.counsellorId ?? null;
export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10;
}
