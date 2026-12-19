// A40 UX010 — search and filter usability. Turns what a person types ("status:open course:BIT101 \"late work\"") into search terms plus the filters that screen allows; unknown `key:value` pairs stay as plain words so nothing is silently dropped. Serves the filter list per screen to the shared SearchFilterBar.
import { SEARCH_SURFACES, parseSearch } from "./a40-ux-rules.js";
import { fail } from "./a35-kit.js";
export const surfaces = () =>
  Object.entries(SEARCH_SURFACES).map(([surface, filters]) => ({ surface, filters }));
export function parse(surface: string, q: string) {
  const allowed = SEARCH_SURFACES[surface];
  if (!allowed) return fail(404, "Unknown screen.");
  const p = parseSearch(q, allowed);
  return {
    surface,
    ...p,
    hint: p.empty
      ? `Try ${allowed
          .slice(0, 2)
          .map((f) => `${f}:value`)
          .join(" ")} or type words to search.`
      : null,
  };
}
