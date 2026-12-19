// A37 SEC — small cached settings store for the request-pipeline middleware (they cannot await a database read on every request). Values live in SystemSetting
// (`sec37.<name>`); load() fills the cache at start-up and set() writes through. All switches default OFF/neutral so old behaviour is unchanged until an administrator turns them on.
import { prisma } from "./prisma.js";
const cache = new Map<string, unknown>();
export const peek = <T>(name: string, fallback: T): T =>
  cache.has(name) ? (cache.get(name) as T) : fallback;
export async function load(names: string[]) {
  for (const n of names) {
    const r = await prisma.systemSetting
      .findUnique({ where: { key: `sec37.${n}` } })
      .catch(() => null);
    if (r) cache.set(n, r.value);
  }
}
export async function set(name: string, value: unknown, by: string) {
  await (await import("./setting-change-service.js")).record(by, `sec37.${name}`, value);
  cache.set(name, value);
  return value;
} // A38 LMS030: logged
export const CONFIG_NAMES = [
  "https",
  "csrf",
  "cookies",
  "csp",
  "rateLimit",
  "limits",
  "abuse",
  "timeouts",
  "dos",
  "auditRetention",
];
export const ADMIN_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];
