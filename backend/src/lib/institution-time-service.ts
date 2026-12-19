// A38 LMS036 — time-zone-aware scheduling and timestamps. Everything is stored in UTC; the institution has one time zone (setting lms.timeZone, default Africa/Nairobi), each campus may have
// its own and each person may choose theirs. `zoneFor` picks person → campus → institution. Scheduling takes a wall-clock time in a zone and returns the UTC instant (daylight-saving safe).
// The A37 off-hours and appointment-hours rules ask `institutionZone()` instead of assuming East Africa Time.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateKey } from "./response-cache-service.js";
import { inHours, utcFromLocal, validZone, zonedParts } from "./a38-lms-rules.js";
import { record } from "./setting-change-service.js";
const KEY = "lms.timeZone",
  ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"];
export const institutionZone = () =>
  cached(
    "institution-zone",
    30_000,
    async () => {
      const r = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
      return typeof r?.value === "string" && validZone(r.value)
        ? r.value
        : process.env.INSTITUTION_TZ && validZone(process.env.INSTITUTION_TZ)
          ? process.env.INSTITUTION_TZ
          : "Africa/Nairobi";
    },
    ["time"],
  );
export async function setInstitutionZone(actor: { id: string; role: string }, tz: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!validZone(tz))
    return fail(400, "That is not a known time zone (use names like Africa/Nairobi).");
  await record(actor.id, KEY, tz, "institution time zone");
  invalidateKey("institution-zone");
  await audit(actor.id, "INSTITUTION_TIMEZONE", "SystemSetting", KEY, { tz });
  return { timeZone: tz };
}
export async function chooseMine(userId: string, tz: string | null) {
  if (tz && !validZone(tz)) return fail(400, "Unknown time zone.");
  await prisma.userLocaleSetting.upsert({
    where: { userId },
    create: { userId, timeZone: tz },
    update: { timeZone: tz, updatedAt: new Date() },
  });
  return { timeZone: tz };
}
export async function zoneFor(userId: string | null) {
  if (userId) {
    const s = await prisma.userLocaleSetting.findUnique({ where: { userId } });
    if (s?.timeZone && validZone(s.timeZone))
      return { timeZone: s.timeZone, source: "person" as const };
    const m = await prisma.campusMember.findFirst({ where: { userId, endedAt: null } });
    if (m) {
      const c = await prisma.campus.findUnique({ where: { id: m.campusId } });
      if (c && validZone(c.timeZone)) return { timeZone: c.timeZone, source: "campus" as const };
    }
  }
  return { timeZone: await institutionZone(), source: "institution" as const };
}
export async function describe(userId: string | null, at: Date = new Date()) {
  const z = await zoneFor(userId);
  return { ...z, utc: at.toISOString(), local: zonedParts(at, z.timeZone) };
}
export function schedule(
  local: { year: number; month: number; day: number; hour: number; minute: number },
  tz: string,
) {
  if (!validZone(tz)) return fail(400, "Unknown time zone.");
  return { utc: utcFromLocal(local.year, local.month, local.day, local.hour, local.minute, tz) };
}
export const isWithinHours = async (d: Date, from: number, to: number) =>
  inHours(d, await institutionZone(), from, to);
