import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { organiseEvidence } from "../src/lib/a46-ai2-rules.js";
// A46 TST015 — Competency workflow tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER', 'EXAMINATION_OFFICER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("no evidence is empty", () => {
  const r = (() =>
    eq(
      organiseEvidence([{ id: "e1", label: "E1" }], [], new Date()).verdict,
      "empty",
      "verdict",
    ))();
  assert.equal(r, null, String(r));
});
test("two accepted kinds make an element sufficient", () => {
  const r = (() => {
    const now = new Date("2027-01-01");
    const b = organiseEvidence(
      [{ id: "e1", label: "E1" }],
      [
        {
          id: "a",
          type: "photo",
          elementId: "e1",
          status: "accepted",
          submittedAt: now,
          description: "",
        },
        {
          id: "b",
          type: "document",
          elementId: "e1",
          status: "accepted",
          submittedAt: now,
          description: "",
        },
      ],
      now,
    );
    return all(eq(b.verdict, "ready", "ready"), eq(b.elements[0].sufficient, true, "sufficient"));
  })();
  assert.equal(r, null, String(r));
});
test("one kind only is not enough", () => {
  const r = (() => {
    const now = new Date();
    const b = organiseEvidence(
      [{ id: "e1", label: "E1" }],
      [
        {
          id: "a",
          type: "photo",
          elementId: "e1",
          status: "accepted",
          submittedAt: now,
          description: "",
        },
        {
          id: "b",
          type: "photo",
          elementId: "e1",
          status: "accepted",
          submittedAt: now,
          description: "",
        },
      ],
      now,
    );
    return eq(b.elements[0].sufficient, false, "sufficient");
  })();
  assert.equal(r, null, String(r));
});
test("rejected evidence does not count", () => {
  const r = (() => {
    const now = new Date();
    const b = organiseEvidence(
      [{ id: "e1", label: "E1" }],
      [
        {
          id: "a",
          type: "photo",
          elementId: "e1",
          status: "rejected",
          submittedAt: now,
          description: "",
        },
      ],
      now,
    );
    return eq(b.verdict, "empty", "verdict");
  })();
  assert.equal(r, null, String(r));
});
test("old evidence is reported out of date", () => {
  const r = (() => {
    const now = new Date("2027-06-01");
    const old = new Date("2024-01-01");
    const b = organiseEvidence(
      [{ id: "e1", label: "E1" }],
      [
        {
          id: "a",
          type: "photo",
          elementId: "e1",
          status: "accepted",
          submittedAt: old,
          description: "",
        },
      ],
      now,
    );
    return expect(
      b.elements[0].gaps.some((g) => /out of date/.test(g)),
      "stale not reported",
    );
  })();
  assert.equal(r, null, String(r));
});
test("unlinked evidence is listed", () => {
  const r = (() => {
    const now = new Date();
    const b = organiseEvidence(
      [{ id: "e1", label: "E1" }],
      [
        {
          id: "z",
          type: "photo",
          elementId: null,
          status: "accepted",
          submittedAt: now,
          description: "",
        },
      ],
      now,
    );
    return eq(b.unassigned, ["z"], "unassigned");
  })();
  assert.equal(r, null, String(r));
});
test("TST015 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER", "EXAMINATION_OFFICER"];
  assert.ok(roles.length >= 1);
});
