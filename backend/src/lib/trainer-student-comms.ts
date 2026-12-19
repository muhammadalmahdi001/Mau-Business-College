// A9 (TRN039/TRN037, STU027) — direct messages and office hours between trainers and students.
// What was wrong:
//  * POST /trainer-self/messages sent to any user id from any account: a student could message other students or
//    senior staff, and a made-up id crashed the insert;
//  * messages had no length limit and the recipient got no notification;
//  * office-hour slots could be created by any account (students included), with end before start, overlapping
//    slots, and a join link of any scheme (zod url() accepts "javascript:") that both portals put in an <a href>.
// Pure functions, no database imports.
import { safeWebLink } from "./web-link.js";

export const MESSAGE_MAX = 4000;
export const OFFICE_HOUR_MAX_SLOTS = 30;
const LEARNER_ROLES = new Set(["STUDENT", "ALUMNUS"]);

export const isLearner = (role: string) => LEARNER_ROLES.has(role);

/** A learner may write to the trainers who teach them; a trainer to learners on their own courses; other staff to learners. */
export function messageVerdict(o: {
  senderRole: string;
  recipientRole: string | null;
  sameCourse: boolean;
  sameUser: boolean;
}): { ok: true } | { ok: false; status: number; message: string } {
  if (o.recipientRole === null) return { ok: false, status: 404, message: "Recipient not found." };
  if (o.sameUser) return { ok: false, status: 400, message: "You cannot message yourself." };
  const s = isLearner(o.senderRole),
    r = isLearner(o.recipientRole);
  if (s && r)
    return {
      ok: false,
      status: 403,
      message: "Students cannot send direct messages to other students.",
    };
  if (s && !(o.recipientRole === "TRAINER" && o.sameCourse))
    return {
      ok: false,
      status: 403,
      message:
        "You can message the trainers of your own courses. For anything else, raise a support ticket.",
    };
  if (o.senderRole === "TRAINER" && r && !o.sameCourse)
    return { ok: false, status: 403, message: "You can message students on your own courses." };
  return { ok: true };
}

export function messageBodyProblem(body: string): string | null {
  const t = body.trim();
  if (!t) return "Write a message first.";
  if (t.length > MESSAGE_MAX)
    return `Keep the message under ${MESSAGE_MAX.toLocaleString("en")} characters.`;
  return null;
}

export type Slot = { id?: string; dayOfWeek: number; startTime: string; endTime: string };

export const toMinutes = (hhmm: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]),
    min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
};

/** Returns a plain-language problem, or null when the new slot is acceptable alongside the existing ones. */
export function slotProblem(next: Slot, existing: Slot[]): string | null {
  const a = toMinutes(next.startTime),
    b = toMinutes(next.endTime);
  if (a === null || b === null) return "Use 24-hour times such as 14:30.";
  if (!Number.isInteger(next.dayOfWeek) || next.dayOfWeek < 0 || next.dayOfWeek > 6)
    return "Choose a day of the week.";
  if (b <= a) return "The slot must end after it starts.";
  if (b - a > 4 * 60) return "An office-hour slot can be at most 4 hours.";
  if (existing.length >= OFFICE_HOUR_MAX_SLOTS)
    return `You can publish at most ${OFFICE_HOUR_MAX_SLOTS} office-hour slots.`;
  for (const e of existing) {
    if (e.dayOfWeek !== next.dayOfWeek) continue;
    const s = toMinutes(e.startTime),
      t = toMinutes(e.endTime);
    if (s !== null && t !== null && a < t && s < b)
      return `That overlaps your ${e.startTime}–${e.endTime} slot on the same day.`;
  }
  return null;
}

/** A join link must be a plain web address; an empty link is allowed. Returns undefined for "no link", null for a bad one. */
export function cleanJoinLink(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined || raw === null || raw.trim() === "") return undefined;
  return safeWebLink(raw);
}

// A14 (COM007/COM008) — one row per conversation partner: the latest message, newest conversation first, and how many
// of the partner's messages are still unread. Pure. (The inbox used to be built from 100 rows with no unread counts, so a
// partner who wrote a lot pushed every other conversation off the list.)
export type DmRow = {
  id: string;
  senderId: string;
  recipientId: string;
  body: string;
  sentAt: Date;
  readAt: Date | null;
};
export function inboxRows<T extends DmRow>(
  messages: T[],
  me: string,
  unreadBy: Map<string, number>,
) {
  const latest = new Map<string, T>();
  for (const m of [...messages].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())) {
    const partner = m.senderId === me ? m.recipientId : m.senderId;
    if (!latest.has(partner)) latest.set(partner, m);
  }
  return [...latest.entries()].map(([partnerId, lastMessage]) => ({
    partnerId,
    lastMessage,
    unread: unreadBy.get(partnerId) ?? 0,
  }));
}
