import test from "node:test";
import assert from "node:assert/strict";
import { call, actor } from "../helpers";

const ADM = actor("adm", "system_admin", "institution_admin", "registrar", "qa_officer");
const c = (code: string, input: unknown) => call(code, input, ADM);

test("POE-DEC-015: when the gradebook is authoritative a differing portfolio outcome never overrides it, and a result missing in the gradebook is only sent as pending", () => {
  const d = c("POE-DEC-015", {
    unitId: "U1",
    poeOutcome: "competent",
    gradebookOutcome: "not_yet_competent",
    policy: "gradebook_authoritative",
    mapping: {},
  });
  assert.deepEqual(
    [d.status, d.authoritativeOutcome, d.action],
    ["differs", "not_yet_competent", "update_poe_view"],
  );
  const m = c("POE-DEC-015", {
    unitId: "U1",
    poeOutcome: "competent",
    gradebookOutcome: null,
    policy: "gradebook_authoritative",
    mapping: {},
  });
  assert.deepEqual(
    [m.status, m.authoritativeOutcome, m.action],
    ["missing_in_gradebook", null, "submit_pending_to_gradebook"],
  );
  assert.equal(
    c("POE-DEC-015", {
      unitId: "U1",
      poeOutcome: null,
      gradebookOutcome: null,
      policy: "gradebook_authoritative",
      mapping: {},
    }).status,
    "both_missing",
  );
});
test("POE-SEC-020: audit entries cannot be updated or truncated, and deletion is allowed only to the retention job, after the period, with no legal hold", () => {
  const s = (o: object) =>
    c("POE-SEC-020", {
      operation: "delete",
      actorRole: "retention_job",
      entryAgeDays: 4000,
      retentionDays: 365,
      legalHold: false,
      ...o,
    });
  assert.equal(s({ operation: "update" }).allowed, false);
  assert.equal(s({ operation: "truncate" }).allowed, false);
  assert.equal(s({ actorRole: "system_admin" }).allowed, false);
  assert.equal(s({ legalHold: true }).allowed, false);
  assert.equal(s({ entryAgeDays: 10 }).allowed, false);
  assert.equal(s({ entryAgeDays: undefined }).allowed, false);
  assert.equal(s({}).allowed, true);
  assert.equal(s({ operation: "insert", actorRole: "student" }).allowed, true);
});
test("POE-AUD-006: only real changes are recorded, ignored fields are skipped, and long free text is trimmed in the trail", () => {
  const long = "x".repeat(100);
  const r = c("POE-AUD-006", {
    evidenceId: "E1",
    before: { title: "a", altText: "old", updatedAt: "1" },
    after: { title: "a", altText: long, updatedAt: "2", caption: "new" },
  });
  assert.deepEqual(r.changedFields, ["altText", "caption"]);
  assert.equal(r.entries[0].to.length, 41);
  assert.deepEqual(
    c("POE-AUD-006", { evidenceId: "E1", before: { a: 1 }, after: { a: 1 } }).changedFields,
    [],
  );
});
test("POE-ACC-008: unstable, very slow and metered connections get small chunks, serial upload and honest advice", () => {
  const slow = c("POE-ACC-008", {
    measuredKbps: 100,
    fileBytes: 200 * 1024 * 1024,
    connectionDrops24h: 5,
    metered: true,
  });
  assert.deepEqual([slow.chunkBytes, slow.parallel], [256 * 1024, 1]);
  assert.ok(slow.advice.length >= 3 && slow.estimatedMinutes > 60);
  assert.deepEqual(c("POE-ACC-008", { measuredKbps: 50000, fileBytes: 1000 }).advice, []);
});
test("POE-INT-015: two incoming records claiming one natural key conflict, a different source id with the same key is a merge candidate (never auto-merged), a known source id links", () => {
  const r = c("POE-INT-015", {
    source: "sis",
    naturalKeys: [["reg"]],
    existing: [
      { localId: "L1", source: "sis", sourceId: "s1", fields: { reg: "R-1" } },
      { localId: "L2", source: "other", sourceId: "x", fields: { reg: "R-2" } },
    ],
    incoming: [
      { sourceId: "s1", fields: { reg: "R-1" } },
      { sourceId: "s2", fields: { reg: "R-2" } },
      { sourceId: "s3", fields: { reg: "R-9" } },
      { sourceId: "s4", fields: { reg: "R-9" } },
    ],
  });
  assert.deepEqual(
    r.plan.map((p: any) => p.action),
    ["link", "merge_candidate", "conflict", "conflict"],
  );
  assert.equal(r.counts.conflict, 2);
});
test("POE-AUTO-024: a migration plan refuses numbering gaps and missing down scripts, detects edited history and flags destructive statements", () => {
  const f = (name: string, sql: string) => ({ name, sql });
  const r = c("POE-AUTO-024", {
    files: [
      f("001_a.up.sql", "create table a(x int);"),
      f("001_a.down.sql", "drop table if exists a;"),
      f("003_c.up.sql", "drop table a; alter table a drop column x;"),
      f("bad.sql", ""),
    ],
    applied: [
      { name: "001_a.up.sql", checksum: "tampered" },
      { name: "000_gone.up.sql", checksum: "z" },
    ],
  });
  assert.ok(
    r.problems.some((p: string) => /gap in numbering/.test(p)) &&
      r.problems.some((p: string) => /no down script/.test(p)) &&
      r.problems.some((p: string) => /does not match/.test(p)),
  );
  assert.deepEqual(r.drift.map((d: any) => d.reason).sort(), [
    "applied but the file no longer exists",
    "file changed after it was applied",
  ]);
  assert.ok(
    r.warnings.some((w: any) => /DROP TABLE/.test(w.warning)) &&
      r.warnings.some((w: any) => /drops a column/.test(w.warning)),
  );
});
