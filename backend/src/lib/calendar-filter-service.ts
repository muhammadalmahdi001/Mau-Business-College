// A40 CAL014 — calendar filters by source, course and type. Returns the filtered agenda together with the choices that exist for this learner, so the screen only offers filters that can match something.
import { filterItems, filterOptions, type CalFilter } from "./a40-cal-rules.js";
import { sourceOf } from "./a40-cal-rules.js";
import { fullAgenda } from "./student-calendar-kit.js";
export async function filtered(userId: string, f: CalFilter, days = 30, now = new Date()) {
  const all = await fullAgenda(userId, days, now),
    items = filterItems(all, f);
  return {
    total: all.length,
    shown: items.length,
    options: filterOptions(all),
    items: items.map((i) => ({ ...i, source: sourceOf(i.kind) })),
  };
}
