import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/lib/a35-sec-rules.js";
import * as P from "../src/lib/audit-pack-rules.js";
// A45 TST032 — audit-log integrity: the sealed hash chain detects edits, deletions, insertions and removed seals.
const row = (n: number, action = "LOGIN", at = `2027-01-01T10:0${n}:00Z`): S.AuditRow => ({
  id: `r${n}`,
  userId: "u1",
  action,
  entityType: "User",
  entityId: "u1",
  metadata: { n },
  createdAt: new Date(at),
});
const rows1 = [row(1), row(2), row(3)];
const rows2 = [row(4), row(5)];
const h1 = S.sealHash(S.GENESIS, rows1);
const h2 = S.sealHash(h1, rows2);
const seals = [
  { seq: 1, count: 3, prevHash: S.GENESIS, hash: h1 },
  { seq: 2, count: 2, prevHash: h1, hash: h2 },
];
const fresh = (a = rows1, b = rows2) =>
  new Map([
    [1, a],
    [2, b],
  ]);
test("an untouched chain verifies", () => {
  const v = S.verifyChain(seals, fresh());
  assert.equal(v.ok, true);
  assert.equal(v.firstBroken, null);
});
test("the hash does not depend on the order rows arrive in", () => {
  assert.equal(S.sealHash(S.GENESIS, S.orderRows([row(3), row(1), row(2)])), h1);
});
test("an edited entry is found in its own seal", () => {
  const v = S.verifyChain(seals, fresh([row(1), { ...row(2), action: "GRADE_CHANGED" }, row(3)]));
  assert.equal(v.ok, false);
  assert.equal(v.firstBroken, 1);
  assert.match(v.verdicts[0].problem!, /changed/);
});
test("a deleted entry is reported as deleted", () => {
  const v = S.verifyChain(seals, fresh(rows1, [row(4)]));
  assert.equal(v.firstBroken, 2);
  assert.match(v.verdicts[1].problem!, /deleted/);
});
test("an entry slipped into a sealed period is reported as added", () => {
  const v = S.verifyChain(seals, fresh([...rows1, row(9, "X", "2027-01-01T10:09:00Z")]));
  assert.equal(v.firstBroken, 1);
  assert.match(v.verdicts[0].problem!, /added/);
});
test("a removed or replaced seal breaks the chain", () => {
  const v = S.verifyChain([seals[1]], new Map([[2, rows2]]));
  assert.equal(v.ok, false);
  assert.match(v.verdicts[0].problem!, /chain is broken/);
  assert.equal(S.verifyChain([seals[1]], new Map([[2, rows2]]), h1).ok, true);
});
test("evidence packs hash to the same value for the same data and detect tampering", () => {
  const meta = {
    generatedAt: new Date("2027-01-02T00:00:00Z"),
    requestedBy: "u1",
    purpose: "annual audit",
    from: new Date("2026-01-01"),
    to: new Date("2026-12-31"),
  };
  const a = P.buildPack(meta, [{ kind: "learning", rows: [{ b: 1, a: 2 }] }]);
  const b = P.buildPack(meta, [{ kind: "learning", rows: [{ a: 2, b: 1 }] }]);
  assert.equal(a.sha256, b.sha256);
  assert.equal(P.integrity(a.content, a.sha256).storedIntact, true);
  assert.equal(P.integrity(a.content + " ", a.sha256).storedIntact, false);
  assert.equal(P.integrity(a.content, a.sha256, "0".repeat(64)).claimedMatches, false);
});
test("canonical JSON is stable", () => {
  assert.equal(
    P.canonical({ b: [1, { d: 1, c: 2 }], a: null }),
    '{"a":null,"b":[1,{"c":2,"d":1}]}',
  );
});
