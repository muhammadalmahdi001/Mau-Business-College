// Batch A5 — CRS: course lifecycle rules (registration gate, schedule, links, diff/revert, retirement).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  registrationBlock,
  validateCourseSchedule,
  seatsRemaining,
  missingPrerequisiteCourses,
  missingCorequisites,
  wouldCreateCycle,
  retirementDue,
  diffCourse,
  revertPatch,
} from "../src/lib/course-lifecycle.ts";

const now = new Date("2026-10-16T09:00:00Z");
const live = { publishedAt: new Date("2026-09-01T00:00:00Z") };

test("registration gate: archived, template, unpublished", () => {
  assert.equal(registrationBlock({ ...live, archivedAt: now }, now, 0)?.code, "ARCHIVED");
  assert.equal(registrationBlock({ ...live, isTemplate: true }, now, 0)?.code, "TEMPLATE");
  assert.equal(registrationBlock({ publishedAt: null }, now, 0)?.code, "NOT_PUBLISHED");
  assert.equal(registrationBlock(live, now, 0), null);
});

test("registration gate: enrolment window and end date", () => {
  assert.equal(
    registrationBlock({ ...live, enrolmentOpensAt: new Date("2026-11-01T00:00:00Z") }, now, 0)
      ?.code,
    "NOT_OPEN",
  );
  assert.equal(
    registrationBlock({ ...live, enrolmentClosesAt: new Date("2026-10-01T00:00:00Z") }, now, 0)
      ?.code,
    "CLOSED",
  );
  assert.equal(
    registrationBlock({ ...live, endDate: new Date("2026-10-01T00:00:00Z") }, now, 0)?.code,
    "ENDED",
  );
  assert.equal(
    registrationBlock(
      {
        ...live,
        enrolmentOpensAt: new Date("2026-10-01T00:00:00Z"),
        enrolmentClosesAt: new Date("2026-10-30T00:00:00Z"),
      },
      now,
      0,
    ),
    null,
  );
});

test("capacity: full only at capacity, unlimited when null, seats never negative", () => {
  assert.equal(registrationBlock({ ...live, capacity: 30 }, now, 29), null);
  assert.equal(registrationBlock({ ...live, capacity: 30 }, now, 30)?.code, "FULL");
  assert.equal(registrationBlock({ ...live, capacity: null }, now, 9999), null);
  assert.equal(seatsRemaining(30, 12), 18);
  assert.equal(seatsRemaining(30, 40), 0);
  assert.equal(seatsRemaining(null, 5), null);
});

test("schedule validation catches every incoherent combination", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  assert.deepEqual(validateCourseSchedule({}), []);
  assert.equal(
    validateCourseSchedule({
      enrolmentOpensAt: d("2026-10-10"),
      enrolmentClosesAt: d("2026-10-10"),
    }).length,
    1,
  );
  assert.equal(
    validateCourseSchedule({ startDate: d("2026-12-01"), endDate: d("2026-11-01") }).length,
    1,
  );
  assert.equal(
    validateCourseSchedule({ enrolmentClosesAt: d("2027-01-01"), endDate: d("2026-12-01") }).length,
    1,
  );
  assert.deepEqual(
    validateCourseSchedule({
      enrolmentOpensAt: d("2026-10-01"),
      enrolmentClosesAt: d("2026-10-20"),
      startDate: d("2026-10-25"),
      endDate: d("2026-12-20"),
    }),
    [],
  );
});

test("prerequisites and co-requisites", () => {
  assert.deepEqual(missingPrerequisiteCourses(["a", "b"], ["a"]), ["b"]);
  assert.deepEqual(missingPrerequisiteCourses([], []), []);
  assert.deepEqual(missingCorequisites(["lab"], ["theory", "lab"], []), []);
  assert.deepEqual(missingCorequisites(["lab"], ["theory"], ["lab"]), []);
  assert.deepEqual(missingCorequisites(["lab"], ["theory"], []), ["lab"]);
});

test("prerequisite loops are detected, chains are not", () => {
  const graph: Record<string, string[]> = { b: ["a"], c: ["b"], a: [] };
  const of = (id: string) => graph[id] ?? [];
  assert.equal(wouldCreateCycle("a", ["c"], of), true); // a needs c needs b needs a
  assert.equal(wouldCreateCycle("d", ["c"], of), false);
  assert.equal(wouldCreateCycle("a", ["a"], of), true);
  assert.equal(wouldCreateCycle("x", [], of), false);
});

test("retirement policy: ended long ago, nobody enrolled, not already archived or a template", () => {
  const old = { endDate: new Date("2024-06-30T00:00:00Z") };
  assert.equal(retirementDue(old, 0, now, 24), true);
  assert.equal(retirementDue(old, 1, now, 24), false);
  assert.equal(retirementDue({ ...old, archivedAt: now }, 0, now, 24), false);
  assert.equal(retirementDue({ ...old, isTemplate: true }, 0, now, 24), false);
  assert.equal(retirementDue({ endDate: new Date("2026-06-30T00:00:00Z") }, 0, now, 24), false);
  assert.equal(retirementDue({ endDate: null }, 0, now, 24), false);
});

test("diff records only real changes, treats dates and array order consistently", () => {
  const before = {
    title: "A",
    tags: ["x", "y"],
    capacity: null,
    startDate: new Date("2026-10-20T00:00:00Z"),
    policies: "p",
  };
  const after = {
    title: "A",
    tags: ["y", "x"],
    capacity: 20,
    startDate: new Date("2026-10-20T00:00:00Z"),
    policies: "q",
    ignored: 1,
  };
  assert.deepEqual(diffCourse(before, after), {
    capacity: { from: null, to: 20 },
    policies: { from: "p", to: "q" },
  });
  assert.deepEqual(diffCourse(before, { title: "A" }), {});
});

test("revert only touches restorable settings and revives dates", () => {
  const patch = revertPatch({
    capacity: { from: 20, to: 10 },
    startDate: { from: "2026-10-20T00:00:00.000Z", to: "2026-11-01T00:00:00.000Z" },
    trainerId: { from: "t1", to: "t2" },
    publishedAt: { from: null, to: "2026-10-01T00:00:00.000Z" },
  });
  assert.equal(patch.capacity, 20);
  assert.ok(patch.startDate instanceof Date);
  assert.equal("trainerId" in patch, false);
  assert.equal("publishedAt" in patch, false);
});
