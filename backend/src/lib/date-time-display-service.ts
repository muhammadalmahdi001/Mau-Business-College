// A40 UX019 — consistent date and time display. Hands the frontend one resolved configuration per person (their own time zone, else the institution's, plus the language's date pattern, clock and separators from format-config) and can format a list of instants on the server so every screen, email and export reads the same.
import { prisma } from "./prisma.js";
import { zoneFor } from "./institution-time-service.js";
import { formatters } from "./format-config-service.js";
import { formatDate, type Fmt } from "./a38-lms-rules.js";
import { fail } from "./a35-kit.js";
export async function config(userId: string | null) {
  const [zone, f] = await Promise.all([zoneFor(userId), formatters()]);
  return {
    ...(f as object),
    timeZone: (zone as { timeZone: string }).timeZone,
    zoneSource: (zone as { source?: string }).source ?? null,
  };
}
export async function format(userId: string | null, instants: string[], withTime = true) {
  if (instants.length > 200) return fail(400, "At most 200 values at a time.");
  const c = (await config(userId)) as unknown as Fmt & { timeZone: string };
  return instants.map((s) => {
    const d = new Date(s);
    return { input: s, text: isNaN(d.getTime()) ? null : formatDate(d, c, c.timeZone, withTime) };
  });
}
export const touch = prisma;
