import test from "node:test";
import assert from "node:assert/strict";
import {
  accommodationDecisionProblem,
  counsellingMoveProblem,
  isOverdue,
  studentAccommodationView,
  studentCounsellingView,
} from "../src/lib/wellbeing-rules.js";

const now = new Date("2026-10-24T09:00:00Z");
const future = new Date("2026-10-30T09:00:00Z");

test("WEL007: scheduling needs a future time", () => {
  assert.ok(
    counsellingMoveProblem({
      from: "requested",
      to: "scheduled",
      scheduledAt: null,
      referredTo: null,
      now,
    }),
  );
  assert.match(
    counsellingMoveProblem({
      from: "requested",
      to: "scheduled",
      scheduledAt: new Date("2026-10-01T00:00:00Z"),
      referredTo: null,
      now,
    }) ?? "",
    /future/,
  );
  assert.equal(
    counsellingMoveProblem({
      from: "requested",
      to: "scheduled",
      scheduledAt: future,
      referredTo: null,
      now,
    }),
    null,
  );
  assert.equal(
    counsellingMoveProblem({
      from: "scheduled",
      to: "scheduled",
      scheduledAt: future,
      referredTo: null,
      now,
    }),
    null,
  ); // reschedule
});
test("WEL006: a referral must name a listed service; closed requests stay closed", () => {
  assert.ok(
    counsellingMoveProblem({
      from: "requested",
      to: "referred",
      scheduledAt: null,
      referredTo: "Somewhere else",
      now,
    }),
  );
  assert.equal(
    counsellingMoveProblem({
      from: "scheduled",
      to: "referred",
      scheduledAt: null,
      referredTo: "Health unit",
      now,
    }),
    null,
  );
  assert.ok(
    counsellingMoveProblem({
      from: "completed",
      to: "scheduled",
      scheduledAt: future,
      referredTo: null,
      now,
    }),
  );
  assert.ok(
    counsellingMoveProblem({
      from: "requested",
      to: "bogus",
      scheduledAt: null,
      referredTo: null,
      now,
    }),
  );
});
test("WEL011: a denial needs a reason; a denied request cannot be reopened", () => {
  assert.match(
    accommodationDecisionProblem({ current: "submitted", to: "denied", note: " " }) ?? "",
    /reason/,
  );
  assert.equal(
    accommodationDecisionProblem({ current: "submitted", to: "approved", note: undefined }),
    null,
  );
  assert.equal(
    accommodationDecisionProblem({ current: "approved", to: "in_place", note: undefined }),
    null,
  );
  assert.ok(accommodationDecisionProblem({ current: "denied", to: "approved", note: undefined }));
  assert.ok(
    accommodationDecisionProblem({ current: "submitted", to: "submitted", note: undefined }),
  );
});
test("WEL001: the student view never carries staff fields", () => {
  const v = studentCounsellingView({
    id: "1",
    reason: "r",
    preferredMode: "phone",
    status: "requested",
    scheduledAt: null,
    referredTo: null,
    createdAt: now,
    counsellorNote: "private",
    handledById: "u",
  } as never);
  assert.equal("counsellorNote" in v, false);
  assert.equal("handledById" in v, false);
  assert.equal(
    "reviewedById" in
      studentAccommodationView({
        id: "1",
        needDescription: "n",
        status: "approved",
        decisionNote: null,
        decidedAt: null,
        createdAt: now,
        reviewedById: "x",
      } as never),
    false,
  );
});
test("WEL012: only open requests that waited 3+ days are overdue", () => {
  assert.equal(
    isOverdue({ status: "requested", createdAt: new Date("2026-10-20T00:00:00Z") }, now),
    true,
  );
  assert.equal(
    isOverdue({ status: "requested", createdAt: new Date("2026-10-23T00:00:00Z") }, now),
    false,
  );
  assert.equal(
    isOverdue({ status: "completed", createdAt: new Date("2026-10-01T00:00:00Z") }, now),
    false,
  );
});
