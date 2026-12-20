import { clampInt, type Ctx } from "../dash-kit";
import { buildEvents, EVENT_KINDS, loadWorld, type EventKind } from "./events";

/* ------------------------------------------------------------------------------------------------
 * The full activity timeline: paged by time ("before" = the oldest time already shown), filterable by
 * kind. Counts per kind are always for the whole history so the filter chips can show them.
 * ---------------------------------------------------------------------------------------------- */

export function timeline(c: Ctx, query: URLSearchParams) {
  const w = loadWorld(c);
  const all = buildEvents(w);
  const kinds = (query.get("kind") ?? "")
    .split(",")
    .filter((k): k is EventKind => (EVENT_KINDS as string[]).includes(k));
  const before = query.get("before");
  const limit = clampInt(query.get("limit"), 20, 1, 100);

  const filtered = all.filter(
    (e) => (kinds.length ? kinds.includes(e.kind) : true) && (before ? e.at < before : true),
  );
  const page = filtered.slice(0, limit);
  const counts = Object.fromEntries(
    EVENT_KINDS.map((k) => [k, all.filter((e) => e.kind === k).length]),
  );

  return {
    items: page,
    next: filtered.length > limit ? page[page.length - 1].at : null,
    total: all.length,
    matching: filtered.length + (before ? all.filter((e) => e.at >= before).length : 0),
    counts,
    first: all.length ? all[all.length - 1].at : null,
  };
}
