import test from "node:test";
import assert from "node:assert/strict";
import {
  bookingProblem,
  cancelProblem,
  openStarts,
  outcomeProblem,
  startsOnDay,
  type Slot,
} from "../src/lib/office-hour-booking-rules.js";

// 2026-10-26 is a Monday. 14:00-15:00 at UTC+3 = 11:00-12:00 UTC.
const monday: Slot = { id: "s1", dayOfWeek: 1, startTime: "14:00", endTime: "15:00", active: true };
const now = new Date("2026-10-24T06:00:00Z"); // Saturday

test("CAL009: a slot yields 20-minute starts on its own weekday only, in institution time", () => {
  const starts = startsOnDay(monday, new Date("2026-10-26T09:00:00Z"));
  assert.deepEqual(
    starts.map((d) => d.toISOString()),
    ["2026-10-26T11:00:00.000Z", "2026-10-26T11:20:00.000Z", "2026-10-26T11:40:00.000Z"],
  );
  assert.equal(startsOnDay(monday, new Date("2026-10-27T09:00:00Z")).length, 0);
  assert.equal(
    startsOnDay({ ...monday, active: false }, new Date("2026-10-26T09:00:00Z")).length,
    0,
  );
});
test("LIVE027: open starts hide taken times and anything inside the lead time", () => {
  const taken = [new Date("2026-10-26T11:00:00Z")];
  const open = openStarts([monday], now, taken);
  assert.ok(open.length >= 3);
  assert.equal(open[0].startsAt.toISOString(), "2026-10-26T11:20:00.000Z");
  assert.equal(
    openStarts([monday], new Date("2026-10-26T10:30:00Z"), []).some(
      (o) => o.startsAt.toISOString() === "2026-10-26T11:00:00.000Z",
    ),
    false,
  ); // 30 min ahead < 60 min lead
});
test("LIVE027: booking rules", () => {
  const base = {
    slot: monday,
    startsAt: new Date("2026-10-26T11:20:00Z"),
    now,
    takenStarts: [] as Date[],
    studentActiveWithTrainer: 0,
    topic: "Unit 3 help",
    trainerIsStudentsTrainer: true,
  };
  assert.equal(bookingProblem(base), null);
  assert.match(bookingProblem({ ...base, trainerIsStudentsTrainer: false }) ?? "", /teach/);
  assert.match(
    bookingProblem({ ...base, startsAt: new Date("2026-10-26T11:10:00Z") }) ?? "",
    /not offered/,
  );
  assert.match(bookingProblem({ ...base, takenStarts: [base.startsAt] }) ?? "", /else/);
  assert.match(bookingProblem({ ...base, studentActiveWithTrainer: 2 }) ?? "", /upcoming/);
  assert.match(bookingProblem({ ...base, topic: "  " }) ?? "", /discuss/);
  assert.match(
    bookingProblem({ ...base, startsAt: new Date("2026-12-07T11:00:00Z") }) ?? "",
    /ahead/,
  );
});
test("SUP032: cancel and outcome rules", () => {
  const start = new Date("2026-10-26T11:00:00Z");
  assert.equal(cancelProblem({ status: "booked", startsAt: start, now, by: "student" }), null);
  assert.match(
    cancelProblem({
      status: "booked",
      startsAt: start,
      now: new Date("2026-10-26T10:30:00Z"),
      by: "student",
    }) ?? "",
    /minutes/,
  );
  assert.equal(
    cancelProblem({
      status: "booked",
      startsAt: start,
      now: new Date("2026-10-26T10:30:00Z"),
      by: "trainer",
    }),
    null,
  );
  assert.match(
    cancelProblem({ status: "cancelled", startsAt: start, now, by: "student" }) ?? "",
    /already/,
  );
  assert.match(
    outcomeProblem({ status: "booked", to: "completed", startsAt: start, now }) ?? "",
    /started/,
  );
  assert.equal(
    outcomeProblem({
      status: "booked",
      to: "no_show",
      startsAt: start,
      now: new Date("2026-10-26T12:00:00Z"),
    }),
    null,
  );
});
