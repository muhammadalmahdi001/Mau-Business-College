import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a35-dex-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
test("DATA024/026/028/032: who may export and with which filters", () => {
  assert.equal(R.mayRunJob("REGISTRAR", "courses"), true);
  assert.equal(R.mayRunJob("TRAINER", "courses"), false);
  assert.equal(R.mayRunJob("REGISTRAR", "payroll"), false);
  assert.deepEqual(R.kindsFor("EXAMINATION_OFFICER"), ["assessments"]);
  assert.match(R.paramsProblem("attendance", {})!, /whole college/);
  assert.equal(R.paramsProblem("attendance", { courseId: "c1" }), null);
  assert.match(
    R.paramsProblem("attendance", { from: "2025-01-01", to: "2026-11-01" })!,
    /one year/,
  );
  assert.match(R.paramsProblem("assessments", { from: "2026-05-01", to: "2026-01-01" })!, /before/);
  assert.match(R.paramsProblem("assessments", { from: "nope" })!, /valid date/);
  assert.match(R.paramsProblem("x", {})!, /one of/);
  assert.match(R.cancelProblem("failed")!, /can't be cancelled/);
  assert.equal(R.cancelProblem("ready"), null);
});
test("DATA033: tokens, expiry and download limit", () => {
  const t = R.newToken();
  assert.ok(t.length >= 30);
  assert.equal(R.hashToken(t), R.hashToken(t));
  assert.notEqual(R.hashToken(t), R.hashToken(t + "x"));
  const ok = {
    status: "ready",
    expiresAt: new Date(now.getTime() + 3_600_000),
    downloads: 0,
    maxDownloads: 3,
    purgedAt: null,
    cancelledAt: null,
  };
  assert.equal(R.downloadProblem(ok, now), null);
  assert.match(R.downloadProblem({ ...ok, downloads: 3 }, now)!, /limit/);
  assert.match(
    R.downloadProblem({ ...ok, expiresAt: new Date(now.getTime() - 1) }, now)!,
    /expired/,
  );
  assert.match(R.downloadProblem({ ...ok, status: "queued" }, now)!, /isn't ready/);
  assert.match(R.downloadProblem({ ...ok, status: "failed" }, now)!, /failed/);
  assert.match(R.downloadProblem({ ...ok, cancelledAt: now }, now)!, /cancelled/);
  assert.match(R.downloadProblem({ ...ok, purgedAt: now }, now)!, /expired/);
  assert.equal(R.expiryFrom(now).getTime() - now.getTime(), 72 * 3_600_000);
});
test("DATA024: CSV is safe against formula injection and quoting", () => {
  assert.equal(R.csvCell("=cmd"), "'=cmd");
  assert.equal(R.csvCell('a,"b"'), '"a,""b"""');
  assert.equal(R.csvCell(null), "");
  assert.equal(R.csvCell(new Date("2026-01-02T03:04:05Z")), "2026-01-02T03:04:05.000Z");
  assert.equal(R.toCsv(["a", "b"], [{ a: 1, b: "x,y" }, { a: "@s" }]), 'a,b\n1,"x,y"\n\'@s,\n');
  assert.equal(R.fileHash("x").length, 64);
});
test("DATA030: portability sections and cooldown", () => {
  assert.equal(R.sectionsProblem(["profile", "results"]), null);
  assert.match(R.sectionsProblem([])!, /at least one/);
  assert.match(R.sectionsProblem(["passwords"])!, /isn't a section/);
  assert.equal(R.portabilityCooldownProblem(null, now), null);
  assert.match(R.portabilityCooldownProblem(new Date(now.getTime() - 3_600_000), now)!, /24 hours/);
  assert.equal(R.portabilityCooldownProblem(new Date(now.getTime() - 25 * 3_600_000), now), null);
});
