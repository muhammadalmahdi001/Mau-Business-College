// B6 shared service helpers: role gates, dates, per-year reference codes.
import { prisma } from "./prisma.js";
import { fail, type Actor } from "./gov-common.js";

export const DAY = 86_400_000;
export const may = (list: readonly string[], a: Actor, msg: string) => {
  if (!list.includes(a.role)) fail(403, msg);
};
export const dateOf = (v: string | Date, what: string) => {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) fail(400, `${what} is not a valid date.`);
  return d;
};
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const daysBetween = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / DAY);
export const codeFor = (prefix: string, year: number, n: number) =>
  `${prefix}-${year}-${String(n).padStart(4, "0")}`;
/** Next per-year code such as LBR-2027-0003 for a model that has a unique `code` column. */
export async function nextCode(model: string, prefix: string, now = new Date()) {
  const year = now.getUTCFullYear();
  const n = await (prisma as any)[model].count({
    where: { code: { startsWith: `${prefix}-${year}-` } },
  });
  return codeFor(prefix, year, n + 1);
}
export const names = (xs: unknown): string[] =>
  Array.isArray(xs) ? xs.filter((x): x is string => typeof x === "string") : [];
export const clean = (s: string) => s.replace(/\s+/g, " ").trim();
