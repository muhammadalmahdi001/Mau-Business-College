// A40 UX017 — contextual help. Maps the page the person is on to a help query and returns the best matching articles from the help search (A39 ONB), so the `?` drawer shows help for this page, not a generic list.
import { helpQueryFor } from "./a40-ux-rules.js";
import { search } from "./help-search-service.js";
type Actor = { id: string; role: string };
export async function forRoute(user: Actor, route: string) {
  if (!route.startsWith("/") || route.length > 200)
    return { route, title: "Getting started", articles: [] };
  const h = helpQueryFor(route);
  const found = (await search(user, h.query, 5)) as unknown;
  const articles = Array.isArray(found)
    ? found
    : ((found as { results?: unknown[] })?.results ?? []);
  return { route, title: h.title, query: h.query, articles };
}
