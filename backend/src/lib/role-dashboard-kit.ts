// A40 DASH004–009 — shared mechanics for the role dashboards: the role gate, the "block" shape (count + oldest-first queue) and error-safe counting, so one failing query shows an empty block rather than a broken page.
import { fail } from "./a35-kit.js";
import { dashRoles, oldestFirst } from "./a40-cal-rules.js";
export type Actor = { id: string; role: string };
export const gate = (name: string, actor: Actor) => {
  const roles = dashRoles(name);
  if (!roles) return fail(404, "Unknown dashboard.");
  if (!roles.includes(actor.role)) return fail(403, "This dashboard is not for your role.");
};
export const safe = async <T>(p: Promise<T>, empty: T): Promise<T> => {
  try {
    return await p;
  } catch {
    return empty;
  }
};
export const block = (
  label: string,
  count: number,
  queue: { id: string; title: string; at: Date; link?: string }[] = [],
  now = new Date(),
) => ({ label, count, queue: oldestFirst(queue, now, 8) });
