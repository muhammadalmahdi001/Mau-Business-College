// A11 TRN048 — trainer professional-development log rules (pure).
// Faults fixed: hours accepted 1.5 although the column is an integer (500 from Prisma) or 1e9 (a bogus total); evidence
// links accepted `javascript:` and were rendered as links; future and decades-old dates; exact duplicates; no removal.
import { safeWebLink } from "./web-link.js";

export const MAX_HOURS = 200;
export type CpdInput = {
  title: string;
  provider?: string;
  hours: number;
  completedAt: Date;
  evidenceUrl?: string;
};
export type CpdCheck =
  | {
      ok: true;
      value: {
        title: string;
        provider: string | null;
        hours: number;
        completedAt: Date;
        evidenceUrl: string | null;
      };
    }
  | { ok: false; message: string };

export function checkCpd(i: CpdInput, now = new Date()): CpdCheck {
  const title = i.title.replace(/\s+/g, " ").trim();
  if (title.length < 2 || title.length > 200)
    return { ok: false, message: "Give the activity a title of 2 to 200 characters." };
  if (!Number.isInteger(i.hours) || i.hours < 1 || i.hours > MAX_HOURS)
    return {
      ok: false,
      message: `Hours must be a whole number from 1 to ${MAX_HOURS}. Log part-hours with the nearest whole hour.`,
    };
  if (i.completedAt.getTime() > now.getTime() + 86_400_000)
    return { ok: false, message: "The completion date can't be in the future." };
  if (now.getFullYear() - i.completedAt.getFullYear() > 10)
    return { ok: false, message: "That date is more than ten years ago." };
  let evidenceUrl: string | null = null;
  if (i.evidenceUrl && i.evidenceUrl.trim()) {
    evidenceUrl = safeWebLink(i.evidenceUrl);
    if (!evidenceUrl)
      return {
        ok: false,
        message: "The evidence link must be a web address starting with http:// or https://.",
      };
  }
  const provider = (i.provider ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || null;
  return {
    ok: true,
    value: { title, provider, hours: i.hours, completedAt: i.completedAt, evidenceUrl },
  };
}
