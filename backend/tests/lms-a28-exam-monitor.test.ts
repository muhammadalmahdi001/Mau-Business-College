import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSessionRows } from "../src/lib/exam-monitor-rules";

const now = new Date("2026-10-26T10:00:00Z");
const base = {
  assessment: "CAT 1",
  course: "C",
  student: "A",
  studentNumber: "S1",
  durationMinutes: 60,
  tabHiddenCount: 0,
  lastActivityAt: new Date("2026-10-26T09:59:00Z"),
};
test("attention order: critical, overrun, idle, ok", () => {
  const rows = liveSessionRows(
    [
      { ...base, sessionId: "ok", startedAt: new Date("2026-10-26T09:30:00Z"), flags: [] },
      {
        ...base,
        sessionId: "crit",
        startedAt: new Date("2026-10-26T09:30:00Z"),
        flags: [{ severity: "critical", reviewedAt: null }],
      },
      { ...base, sessionId: "over", startedAt: new Date("2026-10-26T08:00:00Z"), flags: [] },
      {
        ...base,
        sessionId: "idle",
        startedAt: new Date("2026-10-26T09:30:00Z"),
        flags: [],
        lastActivityAt: new Date("2026-10-26T09:40:00Z"),
      },
    ],
    now,
  );
  assert.deepEqual(
    rows.map((r) => r.sessionId).slice(0, 2),
    ["crit", "over"].sort((a, b) => (a === "crit" ? -1 : 1)),
  );
  assert.equal(rows.find((r) => r.sessionId === "over")!.attention, "Past time limit");
  assert.equal(rows.find((r) => r.sessionId === "idle")!.attention, "No activity signal");
  assert.equal(rows[rows.length - 1].attention, "OK");
});
test("reviewed flags do not raise attention", () => {
  const r = liveSessionRows(
    [
      {
        ...base,
        sessionId: "x",
        startedAt: new Date("2026-10-26T09:50:00Z"),
        flags: [{ severity: "critical", reviewedAt: new Date() }],
      },
    ],
    now,
  )[0];
  assert.equal(r.unreviewedFlags, 0);
  assert.equal(r.attention, "OK");
});
