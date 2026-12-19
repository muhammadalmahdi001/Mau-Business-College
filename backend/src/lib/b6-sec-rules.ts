// B6 ICT-021 secret rotation reminders. Records where a secret lives and when it was last changed, never the secret itself. Pure.
import { DAY } from "./b6-util.js";

export const KINDS = [
  { id: "jwt_signing", label: "Token signing key", days: 90 },
  { id: "database", label: "Database password", days: 180 },
  { id: "smtp", label: "Email (SMTP) password", days: 180 },
  { id: "sms_gateway", label: "SMS gateway key", days: 180 },
  { id: "api_key", label: "Third-party API key", days: 180 },
  { id: "payment", label: "Payment provider key", days: 90 },
  { id: "other", label: "Other secret", days: 365 },
] as const;
export const defaultDays = (kind: string) => KINDS.find((k) => k.id === kind)?.days ?? 365;
export const MIN_DAYS = 14;
export const MAX_DAYS = 730;
export const WARN_DAYS = 14;
/** Things that look like a secret value. We refuse to store them in a note or a location. */
const LOOKS_SECRET = [
  /\bpassword\s*[:=]\s*\S{6,}/i,
  /\b(secret|token|apikey|api_key)\s*[:=]\s*\S{8,}/i,
  /\bsk_(live|test)_[A-Za-z0-9]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[A-Za-z0-9+/_-]{32,}={0,2}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
];
export const looksLikeSecret = (t: string) => LOOKS_SECRET.some((r) => r.test(t));
export function problem(
  i: { name: string; kind: string; location: string; rotateEveryDays: number; lastRotatedAt: Date },
  now: Date,
): string | null {
  if (i.name.trim().length < 3) return "Give the secret a name, for example “Production database”.";
  if (!KINDS.some((k) => k.id === i.kind)) return "Choose the kind of secret.";
  if (i.location.trim().length < 5)
    return "Say where it is kept, for example “Render environment variable DATABASE_URL”.";
  if (looksLikeSecret(i.location) || looksLikeSecret(i.name))
    return "That looks like the secret itself. Write where it is kept, never the value.";
  if (
    !Number.isInteger(i.rotateEveryDays) ||
    i.rotateEveryDays < MIN_DAYS ||
    i.rotateEveryDays > MAX_DAYS
  )
    return `Rotate every ${MIN_DAYS} to ${MAX_DAYS} days.`;
  if (i.lastRotatedAt.getTime() > now.getTime() + DAY)
    return "The last-rotated date is in the future.";
  return null;
}
export const noteProblem = (n: string) =>
  looksLikeSecret(n) ? "That note looks like it contains a secret. Remove it." : null;
export const dueAt = (last: Date, every: number) => new Date(last.getTime() + every * DAY);
export function state(last: Date, every: number, now: Date) {
  const d = Math.ceil((dueAt(last, every).getTime() - now.getTime()) / DAY);
  return {
    daysLeft: d,
    state:
      d < 0 ? "overdue" : d <= WARN_DAYS ? "due_soon" : ("ok" as "overdue" | "due_soon" | "ok"),
  };
}
/** A rotation must move the date forward and not be backdated before the previous one. */
export const rotationProblem = (prev: Date, at: Date, now: Date, note: string) =>
  at.getTime() < prev.getTime()
    ? "That is earlier than the last recorded rotation."
    : at.getTime() > now.getTime() + DAY
      ? "The rotation date is in the future."
      : noteProblem(note);
