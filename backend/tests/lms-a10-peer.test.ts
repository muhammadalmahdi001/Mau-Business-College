// A10 — peer review allocation and rules (STU036 / ASN033). Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  allocatePeerReviews,
  anonymiseReviews,
  anonymousWork,
  peerAllocationVerdict,
  peerWindowOpen,
  type PeerAuthor,
} from "../src/lib/peer-allocation.js";

const authors = (n: number, groupOf: (i: number) => string | null = () => null): PeerAuthor[] =>
  Array.from({ length: n }, (_, i) => ({
    userId: `u${i}`,
    groupId: groupOf(i),
    submissionId: `s${i}`,
  }));

test("everyone gets k pieces of work, never their own, and the load is even", () => {
  const a = authors(12);
  const alloc = allocatePeerReviews(a, 3, "asg1");
  const load = new Map<string, number>();
  for (const [reviewer, subs] of alloc) {
    assert.equal(subs.length, 3);
    assert.equal(new Set(subs).size, 3);
    assert.ok(!subs.includes(`s${reviewer.slice(1)}`), "never reviews own work");
    for (const s of subs) load.set(s, (load.get(s) ?? 0) + 1);
  }
  assert.ok(
    [...load.values()].every((v) => v === 3),
    "each piece of work is reviewed exactly k times",
  );
});

test("allocation is repeatable and depends on the assignment", () => {
  const a = authors(8);
  assert.deepEqual(
    [...allocatePeerReviews(a, 2, "x")],
    [...allocatePeerReviews([...a].reverse(), 2, "x")]
      .sort((p, q) => p[0].localeCompare(q[0]))
      .sort(
        (p, q) => a.findIndex((z) => z.userId === p[0]) - a.findIndex((z) => z.userId === q[0]),
      ),
  );
  assert.notDeepEqual([...allocatePeerReviews(a, 2, "x")], [...allocatePeerReviews(a, 2, "y")]);
});

test("group members never review their own group's work, and a group submission is reviewed once", () => {
  const a: PeerAuthor[] = [
    { userId: "a", groupId: "G1", submissionId: "sg1" },
    { userId: "b", groupId: "G1", submissionId: "sg1" },
    { userId: "c", groupId: "G2", submissionId: "sg2" },
    { userId: "d", groupId: "G2", submissionId: "sg2" },
    { userId: "e", groupId: null, submissionId: "se" },
  ];
  const alloc = allocatePeerReviews(a, 2, "g");
  assert.ok(!alloc.get("a")!.includes("sg1") && !alloc.get("b")!.includes("sg1"));
  assert.ok(!alloc.get("c")!.includes("sg2") && !alloc.get("d")!.includes("sg2"));
  for (const subs of alloc.values()) assert.equal(new Set(subs).size, subs.length);
});

test("small classes and switched-off peer review", () => {
  assert.equal(allocatePeerReviews(authors(1), 3, "s").get("u0")!.length, 0);
  assert.equal(allocatePeerReviews(authors(3), 5, "s").get("u0")!.length, 2); // cannot ask for more than exist
  assert.equal(allocatePeerReviews(authors(5), 0, "s").size, 0);
  assert.equal(allocatePeerReviews(authors(5), 99, "s").get("u0")!.length, 4); // capped, then limited by class size
});

test("review window opens at the deadline, or at the hard cutoff when late work is accepted", () => {
  const due = new Date("2026-10-20T12:00:00Z"),
    cutoff = new Date("2026-10-23T12:00:00Z");
  assert.equal(peerWindowOpen({ dueAt: due }, new Date("2026-10-20T11:59:00Z")), false);
  assert.equal(peerWindowOpen({ dueAt: due }, new Date("2026-10-20T12:00:00Z")), true);
  assert.equal(
    peerWindowOpen(
      { dueAt: due, cutoffAt: cutoff, lateMode: "PENALTY" },
      new Date("2026-10-21T12:00:00Z"),
    ),
    false,
  );
  assert.equal(
    peerWindowOpen(
      { dueAt: due, cutoffAt: cutoff, lateMode: "NONE" },
      new Date("2026-10-21T12:00:00Z"),
    ),
    true,
  );
});

test("verdict: off, too early, not allocated; staff are not bound", () => {
  const base = {
    enabled: true,
    windowOpen: true,
    isStaff: false,
    allocated: new Set(["s1"]),
    submissionId: "s1",
  };
  assert.equal(peerAllocationVerdict(base).ok, true);
  assert.equal(peerAllocationVerdict({ ...base, enabled: false }).ok, false);
  assert.equal(
    (peerAllocationVerdict({ ...base, windowOpen: false }) as { status: number }).status,
    409,
  );
  assert.equal(
    (peerAllocationVerdict({ ...base, submissionId: "s2" }) as { status: number }).status,
    403,
  );
  assert.equal(
    peerAllocationVerdict({
      ...base,
      enabled: false,
      windowOpen: false,
      isStaff: true,
      submissionId: "s9",
    }).ok,
    true,
  );
});

test("authors see reviews without reviewer ids; reviewers see work without names", () => {
  const rows = [
    { id: "r2", score: 70, comment: "good", createdAt: new Date(), reviewerUserId: "secret2" },
    { id: "r1", score: null, comment: "ok", createdAt: new Date(), reviewerUserId: "secret1" },
  ];
  const out = anonymiseReviews(rows);
  assert.equal(JSON.stringify(out).includes("secret"), false);
  assert.deepEqual(
    out.map((o) => o.label),
    ["Reviewer 2", "Reviewer 1"],
  );
  const w = anonymousWork(
    { id: "s1", textAnswer: "t", fileAssetIds: ["f"], studentUserId: "u1" } as never,
    0,
  );
  assert.equal(JSON.stringify(w).includes("u1"), false);
  assert.equal(w.label, "Submission 1");
});
