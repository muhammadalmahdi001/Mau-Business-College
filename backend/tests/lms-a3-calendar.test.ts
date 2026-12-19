import { test } from "node:test";
import assert from "node:assert/strict";
import { eventPhase, splitEvents } from "../../frontend/src/lib/calendarEvents.ts";
const now = new Date(2026, 9, 15, 12);
const mk = (id: string, s: string, e: string) => ({
  id,
  title: id,
  type: "term",
  startDate: s,
  endDate: e,
});
test("phases", () => {
  assert.equal(
    eventPhase(mk("a", "2026-10-01T00:00:00.000Z", "2026-10-10T00:00:00.000Z"), now),
    "past",
  );
  assert.equal(
    eventPhase(mk("b", "2026-10-20T00:00:00.000Z", "2026-10-25T00:00:00.000Z"), now),
    "upcoming",
  );
  assert.equal(
    eventPhase(mk("c", "2026-10-10T00:00:00.000Z", "2026-10-15T00:00:00.000Z"), now),
    "current",
  );
});
test("split orders", () => {
  const r = splitEvents(
    [
      mk("u2", "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"),
      mk("u1", "2026-11-01T00:00:00.000Z", "2026-11-02T00:00:00.000Z"),
      mk("p", "2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
    ],
    now,
  );
  assert.deepEqual(
    r.upcoming.map((e) => e.id),
    ["u1", "u2"],
  );
  assert.equal(r.past.length, 1);
});
