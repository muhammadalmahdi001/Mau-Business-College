// B7 TVC-034 authoritative timetable: slot checks, clash detection, change summary and the feed's content hash. Pure.
import { createHash, randomBytes } from "node:crypto";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export type Slot = {
  id?: string;
  courseId: string;
  trainerId: string | null;
  room: string;
  day: number;
  startMin: number;
  endMin: number;
  mode: string;
  cohort: string;
};
export const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function parseTime(s: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export function slotProblem(s: Slot): string | null {
  if (!Number.isInteger(s.day) || s.day < 1 || s.day > 7) return "Choose a day.";
  if (!Number.isInteger(s.startMin) || !Number.isInteger(s.endMin)) return "Enter valid times.";
  if (s.startMin < 6 * 60 || s.endMin > 22 * 60) return "Sessions run between 06:00 and 22:00.";
  if (s.endMin - s.startMin < 30) return "A session is at least 30 minutes.";
  if (s.endMin - s.startMin > 4 * 60) return "A single session is at most 4 hours; split it.";
  if (!["in_person", "live_online"].includes(s.mode)) return "Choose how the session is delivered.";
  if (s.mode === "in_person" && s.room.trim().length < 2) return "Name the room.";
  if (s.cohort.trim().length < 2) return "Name the class or cohort.";
  return null;
}
const overlap = (a: Slot, b: Slot) =>
  a.day === b.day && a.startMin < b.endMin && b.startMin < a.endMin;
export type Clash = { kind: "trainer" | "room" | "cohort"; a: number; b: number; detail: string };
export function clashes(slots: Slot[]): Clash[] {
  const out: Clash[] = [];
  for (let i = 0; i < slots.length; i++)
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (!overlap(a, b)) continue;
      const when = `${DAYS[a.day - 1]} ${hhmm(Math.max(a.startMin, b.startMin))}`;
      if (a.trainerId && a.trainerId === b.trainerId)
        out.push({ kind: "trainer", a: i, b: j, detail: `Same trainer in two places on ${when}` });
      if (
        a.mode === "in_person" &&
        b.mode === "in_person" &&
        a.room.trim().toLowerCase() === b.room.trim().toLowerCase()
      )
        out.push({ kind: "room", a: i, b: j, detail: `Room ${a.room} used twice on ${when}` });
      if (a.cohort.trim().toLowerCase() === b.cohort.trim().toLowerCase())
        out.push({
          kind: "cohort",
          a: i,
          b: j,
          detail: `Class ${a.cohort} has two sessions on ${when}`,
        });
    }
  return out;
}
const key = (s: Slot) =>
  [s.courseId, s.trainerId ?? "", s.room, s.day, s.startMin, s.endMin, s.mode, s.cohort].join("|");
export const canonical = (slots: Slot[]) => [...slots].map(key).sort().join("\n");
export const hashOf = (slots: Slot[]) =>
  createHash("sha256").update(canonical(slots)).digest("hex");
export function diff(prev: Slot[], next: Slot[]) {
  const p = new Map(prev.map((s) => [key(s), s]));
  const n = new Map(next.map((s) => [key(s), s]));
  return {
    added: [...n].filter(([k]) => !p.has(k)).map(([, s]) => s),
    removed: [...p].filter(([k]) => !n.has(k)).map(([, s]) => s),
  };
}
export function publishProblem(slots: Slot[], found: Clash[]): string | null {
  if (!slots.length) return "A timetable with no sessions cannot be published.";
  if (found.length) return `${found.length} clash(es) must be fixed first.`;
  return null;
}
export const newKey = () => `tt_${randomBytes(24).toString("base64url")}`;
export const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");
export const TERM = /^\d{4}-(T[1-3]|S[1-2]|Q[1-4])$/;
