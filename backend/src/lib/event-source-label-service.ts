// A40 CAL021 — event-source identification: every calendar entry says where it came from (timetable, assignment, assessment, live class, institution calendar, personal, revision) and who owns it, so a learner knows what they can change.
import { sourceOf, SOURCE_LABELS, type CalItem } from "./a40-cal-rules.js";
import { fullAgenda } from "./student-calendar-kit.js";
export const annotate = (items: CalItem[]) =>
  items.map((i) => ({
    ...i,
    source: sourceOf(i.kind),
    editableByLearner: i.kind === "study" || i.kind === "revision",
  }));
export const legend = () => Object.entries(SOURCE_LABELS).map(([kind, v]) => ({ kind, ...v }));
export async function labelled(userId: string, days = 30, now = new Date()) {
  const items = annotate(await fullAgenda(userId, days, now));
  const counts: Record<string, number> = {};
  for (const i of items) counts[i.source.source] = (counts[i.source.source] ?? 0) + 1;
  return { counts, items, legend: legend() };
}
