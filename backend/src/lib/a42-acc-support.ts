// A42 ACC — small shared helpers for the report-style ACC services: which courses the caller may report on, and the table builder.
import { courseIdsFor } from "./analytics-report-kit.js";
import { asTableOf, mustViewA11y, type Actor } from "./a42-kit.js";
export { asTableOf, type Actor };
export async function courseScope(actor: Actor, courseId?: string): Promise<string[] | null> {
  mustViewA11y(actor);
  return courseIdsFor(actor, courseId);
}
