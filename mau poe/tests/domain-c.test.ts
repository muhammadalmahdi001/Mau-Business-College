import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, throws } from "./helpers";
import { sha256Hex } from "../src/backend/core/hash";
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
const reg = actor("R1", "registrar");
const qa = actor("Q1", "qa_officer");
const adm = actor("AD", "institution_admin");
const sys = actor("S1", "system_admin");
const P = { id: "P1", learnerId: "L1", programmeId: "PR" };
test("POE-SEC-009: object-level access is default-deny; owner, grants and registrar work", () => {
  assert.equal(
    call("POE-SEC-009", { portfolio: P, action: "view", grants: [] }, stu).basis,
    "owner",
  );
  throws(
    () => call("POE-SEC-009", { portfolio: P, action: "view", grants: [] }, actor("L2", "student")),
    /denied/,
  );
  throws(() => call("POE-SEC-009", { portfolio: P, action: "verify", grants: [] }, stu), /cannot/);
  const g = [{ actorId: "A1", portfolioId: "P1", role: "internal_assessor", scope: "assigned" }];
  assert.equal(
    call("POE-SEC-009", { portfolio: P, action: "review", grants: g }, asr).basis,
    "grant:assigned",
  );
  throws(() => call("POE-SEC-009", { portfolio: P, action: "verify", grants: g }, asr), /denied/);
  throws(
    () =>
      call(
        "POE-SEC-009",
        { portfolio: P, action: "view", grants: [{ ...g[0], expiresAt: "2020-01-01" }] },
        asr,
      ),
    /denied/,
  );
  throws(
    () => call("POE-SEC-009", { portfolio: { ...P, id: "P9" }, action: "view", grants: g }, asr),
    /denied/,
  );
  assert.equal(
    call("POE-SEC-009", { portfolio: P, action: "export", grants: [] }, reg).basis,
    "registrar",
  );
  throws(() => call("POE-SEC-009", { portfolio: P, action: "edit", grants: [] }, reg));
});
const SECRET = "s".repeat(40);
test("POE-SEC-013: signed links are actor-bound, evidence-bound and expire", () => {
  const t = call(
    "POE-SEC-013",
    { op: "sign", secret: SECRET, evidenceId: "E1", versionNo: 2 },
    stu,
  ).token;
  assert.equal(
    call("POE-SEC-013", { op: "verify", secret: SECRET, token: t, evidenceId: "E1" }, stu).valid,
    true,
  );
  assert.equal(
    call("POE-SEC-013", { op: "verify", secret: SECRET, token: t, evidenceId: "E2" }, stu).valid,
    false,
  );
  assert.equal(
    call("POE-SEC-013", { op: "verify", secret: "x".repeat(40), token: t, evidenceId: "E1" }, stu)
      .valid,
    false,
  );
  throws(
    () =>
      call(
        "POE-SEC-013",
        { op: "verify", secret: SECRET, token: t, evidenceId: "E1" },
        actor("L2", "student"),
      ),
    /different user/,
  );
  const old = call(
    "POE-SEC-013",
    { op: "sign", secret: SECRET, evidenceId: "E1", versionNo: 1, ttlSec: 1 },
    stu,
  ).token;
  const late = { actor: stu, now: () => new Date("2026-10-22T10:00:00Z") };
  assert.equal(
    (require_("POE-SEC-013") as any).execute(
      { op: "verify", secret: SECRET, token: old, evidenceId: "E1" },
      late,
    ).valid,
    false,
  );
  throws(() =>
    call("POE-SEC-013", { op: "sign", secret: "short", evidenceId: "E", versionNo: 1 }, stu),
  );
});
import { SERVICES_BY_CODE } from "../src/backend/services";
const require_ = (c: string) => SERVICES_BY_CODE[c];
test("POE-SEC-014: magic-byte sniffing blocks executables and mismatches", () => {
  assert.equal(
    call("POE-SEC-014", { head: [0x25, 0x50, 0x44, 0x46, 0x2d], declaredMime: "application/pdf" })
      .ok,
    true,
  );
  assert.equal(
    call("POE-SEC-014", { head: [0x4d, 0x5a, 0x90], declaredMime: "application/pdf" }).ok,
    false,
  );
  assert.equal(
    call("POE-SEC-014", { head: [0x89, 0x50, 0x4e, 0x47], declaredMime: "application/pdf" }).ok,
    false,
  );
  assert.equal(
    call("POE-SEC-014", {
      head: [0x50, 0x4b, 3, 4],
      declaredMime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }).ok,
    true,
  );
  assert.equal(call("POE-SEC-014", { head: [1, 2, 3], declaredMime: "application/pdf" }).ok, false);
});
test("POE-SEC-024: retention, legal hold and approved disposal", () => {
  const r = { id: "x", closedAt: "2020-01-01", retentionYears: 5 };
  assert.equal(
    call("POE-SEC-024", { record: r, asOf: "2026-10-22" }, reg).action,
    "eligible_for_disposal",
  );
  assert.equal(
    call(
      "POE-SEC-024",
      { record: { ...r, legalHold: { id: "H1", placedBy: "x", reason: "y" } }, asOf: "2026-10-22" },
      reg,
    ).action,
    "blocked_by_legal_hold",
  );
  assert.equal(
    call("POE-SEC-024", { record: { ...r, closedAt: "2025-01-01" }, asOf: "2026-10-22" }, reg)
      .action,
    "retain",
  );
  assert.equal(
    call("POE-SEC-024", { record: { ...r, disposalApprovedBy: "QA" }, asOf: "2026-10-22" }, reg)
      .action,
    "disposal_approved",
  );
});
test("POE-SEC-029: public visibility is refused", () => {
  throws(() => call("POE-SEC-029", { visibility: "public" }), /public/);
  throws(() => call("POE-SEC-029", { publicLink: true }), /public/);
  assert.deepEqual(call("POE-SEC-029", { sharedWith: ["a", "a"] }), {
    visibility: "shared",
    sharedWith: ["a"],
  });
  assert.equal(call("POE-SEC-029", {}).visibility, "private");
});
test("POE-SEC-035: detects privilege escalation in an observed matrix", () => {
  const r = call(
    "POE-SEC-035",
    {
      observed: [
        { role: "student", action: "view", allowed: true },
        { role: "student", action: "verify", allowed: true },
        { role: "verifier", action: "verify", allowed: false },
      ],
      baseline: [
        { role: "student", action: "view" },
        { role: "verifier", action: "verify" },
      ],
    },
    qa,
  );
  assert.deepEqual(r.escalations, [{ role: "student", action: "verify" }]);
  assert.deepEqual(r.missingAllowed, [{ role: "verifier", action: "verify" }]);
});

test("POE-AUD-001: SHA-256 of content with expected-hash comparison", () => {
  const r = call("POE-AUD-001", { content: "abc", expectedSha256: sha256Hex("abc") });
  assert.equal(r.sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(r.matchesExpected, true);
  assert.equal(
    call("POE-AUD-001", { content: [1, 2], expectedSha256: "x" }).matchesExpected,
    false,
  );
  throws(() => call("POE-AUD-001", { content: "" }));
});
test("POE-AUD-003: validates the version chain and finds the head", () => {
  const v = (id: string, n: number, s?: string) => ({
    id,
    versionNo: n,
    supersedes: s,
    sha256: id,
    uploadedBy: "u",
    uploadedAt: "t",
  });
  const r = call("POE-AUD-003", { versions: [v("c", 3, "b"), v("a", 1), v("b", 2, "a")] });
  assert.deepEqual([r.head, r.chain, r.problems], ["c", ["a", "b", "c"], []]);
  assert.ok(call("POE-AUD-003", { versions: [v("a", 1), v("b", 3, "a")] }).problems.length > 0);
  assert.ok(
    call("POE-AUD-003", { versions: [v("a", 1), v("b", 2, "a"), v("c", 2, "a")] }).problems.some(
      (p: string) => /head/.test(p),
    ),
  );
});
test("POE-AUD-012: detects tampered, missing and unrecorded files", () => {
  const r = call(
    "POE-AUD-012",
    {
      recorded: [
        { evidenceId: "a", versionNo: 1, sha256: "x" },
        { evidenceId: "b", versionNo: 1, sha256: "y" },
        { evidenceId: "c", versionNo: 1, sha256: "z" },
      ],
      observed: [
        { evidenceId: "a", versionNo: 1, sha256: "x" },
        { evidenceId: "b", versionNo: 1, sha256: "CHANGED" },
        { evidenceId: "d", versionNo: 1, sha256: "q" },
      ],
    },
    qa,
  );
  assert.deepEqual(
    [r.intact, r.tampered.length, r.missingFiles.length, r.unrecorded.length],
    [1, 1, 1, 1],
  );
});
test("POE-AUD-019: package verification checks hashes, extras and manifest hash", () => {
  const manifest = {
    items: [
      { path: "a.pdf", sha256: "1" },
      { path: "b.pdf", sha256: "2" },
    ],
  };
  const raw = JSON.stringify(manifest);
  assert.equal(
    call("POE-AUD-019", {
      manifest,
      files: [
        { path: "a.pdf", sha256: "1" },
        { path: "b.pdf", sha256: "2" },
      ],
      manifestRaw: raw,
      manifestSha256: sha256Hex(raw),
    }).valid,
    true,
  );
  const r = call("POE-AUD-019", {
    manifest,
    files: [
      { path: "a.pdf", sha256: "X" },
      { path: "c.pdf", sha256: "3" },
    ],
  });
  assert.deepEqual([r.mismatched, r.missing, r.unexpected], [["a.pdf"], ["b.pdf"], ["c.pdf"]]);
  assert.equal(
    call("POE-AUD-019", {
      manifest,
      files: manifest.items,
      manifestRaw: raw,
      manifestSha256: "bad",
    }).valid,
    false,
  );
});
test("POE-AUD-020: stores UTC and displays configured zone", () => {
  const r = call("POE-AUD-020", { instantUtc: "2026-10-22T21:30:00Z" });
  assert.equal(r.utcIso, "2026-10-22T21:30:00.000Z");
  assert.match(r.display, /23/);
  assert.notEqual(
    call("POE-AUD-020", { instantUtc: "2026-10-22T21:30:00Z", timeZone: "UTC" }).display,
    r.display,
  );
  throws(() => call("POE-AUD-020", { instantUtc: "nope" }));
});

test("POE-REP-021: CSV neutralises formula injection and quotes fields", () => {
  const r = call(
    "POE-REP-021",
    {
      columns: [
        { key: "n", label: "Name" },
        { key: "c", label: "Comment" },
      ],
      rows: [
        { n: '=HYPERLINK("x")', c: 'a,b "q"' },
        { n: "ok", c: 5 },
      ],
    },
    qa,
  );
  assert.equal(r.neutralised, 1);
  assert.ok(r.csv.includes("'=HYPERLINK"));
  assert.ok(r.csv.includes('"a,b ""q"""'));
  assert.equal(r.rowCount, 2);
  throws(() => call("POE-REP-021", { columns: [], rows: [] }, stu), /role/);
});
test("POE-REP-024: row-level filtering by role scope", () => {
  const rows = [
    { learnerId: "L1", programmeId: "P1", assessorId: "A1" },
    { learnerId: "L2", programmeId: "P1", assessorId: "A2" },
    { learnerId: "L3", programmeId: "P2", assessorId: "A1" },
  ];
  assert.equal(call("POE-REP-024", { rows, scope: {} }, stu).rows.length, 1);
  assert.equal(call("POE-REP-024", { rows, scope: { assessorOf: true } }, asr).rows.length, 2);
  assert.equal(call("POE-REP-024", { rows, scope: { all: true } }, qa).rows.length, 3);
  assert.equal(call("POE-REP-024", { rows, scope: { all: true } }, asr).rows.length, 0);
  assert.equal(
    call(
      "POE-REP-024",
      { rows, scope: { programmeIds: ["P1"] } },
      actor("C", "programme_coordinator"),
    ).rows.length,
    2,
  );
});
test("POE-REP-025: small groups are suppressed", () => {
  const recs = [...Array(6)]
    .map(() => ({ prog: "A" }))
    .concat([...Array(2)].map(() => ({ prog: "B" })));
  const r = call("POE-REP-025", { records: recs, groupBy: ["prog"] }, qa);
  assert.equal(r.groups.length, 1);
  assert.equal(r.suppressed, 1);
  assert.equal(r.suppressedTotal, 2);
  throws(() => call("POE-REP-025", { records: recs, groupBy: ["prog"], minCell: 1 }, qa));
});
test("POE-REP-030: provisional outcomes never appear in official reports", () => {
  throws(
    () =>
      call("POE-REP-030", {
        rows: [{ outcome: "c", status: "recommended" }],
        reportKind: "official",
      }),
    /provisional/,
  );
  const r = call("POE-REP-030", {
    rows: [
      { outcome: "c", status: "recommended" },
      { outcome: "c", status: "final" },
    ],
    reportKind: "internal_working",
  });
  assert.equal(r.rows[0].displayOutcome, "c (PROVISIONAL)");
  assert.equal(r.rows[1].watermark, undefined);
  assert.equal(
    call("POE-REP-030", { rows: [{ outcome: "c", status: "final" }], reportKind: "official" })
      .banner,
    "Official results",
  );
});
test("POE-REP-006: completion status by state and programme", () => {
  const r = call(
    "POE-REP-006",
    {
      portfolios: [
        { id: "a", programmeId: "P", state: "active", completenessPct: 50 },
        { id: "b", programmeId: "P", state: "submitted", completenessPct: 100 },
      ],
    },
    qa,
  );
  assert.deepEqual([r.total, r.byState.active, r.byProgramme.P.avgCompleteness], [2, 1, 75]);
});

test("POE-NOT-014: templates reject unapproved variables and strip line breaks", () => {
  const t = {
    id: "t",
    subject: "Returned: {{unit}}",
    body: "Hi {{name}}",
    allowedVars: ["unit", "name"],
  };
  assert.deepEqual(
    call("POE-NOT-014", { template: t, vars: { unit: "U1", name: "A\r\nBcc: x" } }),
    { subject: "Returned: U1", body: "Hi A Bcc: x" },
  );
  throws(
    () =>
      call("POE-NOT-014", {
        template: { ...t, body: "{{secret}}" },
        vars: { unit: "U", secret: "s" },
      }),
    /unapproved/,
  );
  throws(() => call("POE-NOT-014", { template: t, vars: { unit: "U" } }), /missing/);
});
test("POE-NOT-017: exponential backoff, dead-letter on permanent failure", () => {
  assert.equal(
    call("POE-NOT-017", { attempt: 1, error: { transient: true }, seed: 1 }).delaySec,
    30,
  );
  assert.equal(
    call("POE-NOT-017", { attempt: 3, error: { transient: true }, seed: 1 }).delaySec,
    120,
  );
  assert.equal(call("POE-NOT-017", { attempt: 1, error: { transient: false } }).deadLetter, true);
  assert.equal(call("POE-NOT-017", { attempt: 5, error: { transient: true } }).retry, false);
});
test("POE-NOT-018: duplicates suppressed with stable keys", () => {
  const a = call("POE-NOT-018", { recipientId: "L", template: "t", entityId: "e", sentKeys: [] });
  assert.equal(a.send, true);
  assert.equal(
    call("POE-NOT-018", { recipientId: "L", template: "t", entityId: "e", sentKeys: [a.dedupeKey] })
      .send,
    false,
  );
  assert.equal(
    call("POE-NOT-018", {
      recipientId: "L",
      template: "t",
      entityId: "e",
      windowKey: "w2",
      sentKeys: [a.dedupeKey],
    }).send,
    true,
  );
});
test("POE-NOT-019: escalation ladder notifies each level once", () => {
  const ladder = [
    { afterHoursOverdue: 0, notify: "assignee" },
    { afterHoursOverdue: 48, notify: "coordinator" },
    { afterHoursOverdue: 120, notify: "qa_officer" },
  ];
  const item = { id: "i", assigneeId: "A", dueAt: "2026-10-20T09:00:00Z", remindersSent: 1 };
  const r = call("POE-NOT-019", { item, ladder, managers: { coordinator: "C", qa: "Q" } });
  assert.deepEqual(r.notify, [{ to: "C", level: 2 }]);
  assert.equal(r.level, 2);
  assert.equal(
    call("POE-NOT-019", { item: { ...item, remindersSent: 2 }, ladder, managers: {} }).notify
      .length,
    0,
  );
});
test("POE-NOT-020: sensitive content is stripped from notifications", () => {
  const r = call("POE-NOT-020", {
    text: "See https://x.test/d?token=abc and mail a@b.co ID 12345678",
  });
  assert.ok(!/token|a@b|12345678/.test(r.text));
  assert.equal(r.stripped.length, 3);
  assert.ok(call("POE-NOT-020", { text: "x".repeat(500), maxLen: 50 }).text.length <= 50);
});

test("POE-INT-012: idempotency ledger replays, processes or conflicts", () => {
  const led = [{ key: "key-12345", payloadSha256: "p", resultRef: "R1" }];
  assert.equal(
    call("POE-INT-012", { key: "key-12345", payloadSha256: "p", ledger: led }).action,
    "replay",
  );
  assert.equal(
    call("POE-INT-012", { key: "key-12345", payloadSha256: "q", ledger: led }).action,
    "conflict",
  );
  assert.equal(
    call("POE-INT-012", { key: "key-99999", payloadSha256: "p", ledger: led }).action,
    "process",
  );
  throws(() => call("POE-INT-012", { key: "k", payloadSha256: "p", ledger: [] }));
});
test("POE-INT-019: health status is derived from criticality and latency", () => {
  assert.equal(
    call("POE-INT-019", { checks: [{ name: "db", critical: true, ok: true, latencyMs: 5 }] })
      .status,
    "healthy",
  );
  assert.equal(
    call("POE-INT-019", { checks: [{ name: "vbl", critical: false, ok: false }] }).status,
    "degraded",
  );
  assert.equal(
    call("POE-INT-019", { checks: [{ name: "db", critical: true, ok: false }] }).status,
    "unhealthy",
  );
  assert.deepEqual(
    call("POE-INT-019", { checks: [{ name: "s", critical: false, ok: true, latencyMs: 9000 }] })
      .slow,
    ["s"],
  );
});
test("POE-INT-024: reconciliation of local and remote records", () => {
  const r = call(
    "POE-INT-024",
    {
      local: [{ sourceId: "a", sha256: "1" }, { sourceId: "b", sha256: "2" }, { sourceId: "c" }],
      remote: [{ sourceId: "a", sha256: "1" }, { sourceId: "b", sha256: "X" }, { sourceId: "d" }],
    },
    qa,
  );
  assert.deepEqual(
    [r.inSync, r.onlyLocal, r.onlyRemote, r.differing],
    [1, ["c"], ["d"], [{ sourceId: "b", fields: ["sha256"] }]],
  );
});
test("POE-INT-016: typed CSV import with line-level errors", () => {
  const schema = [
    { column: "name", type: "string", required: true },
    { column: "age", type: "number" },
    { column: "dob", type: "date" },
    { column: "ok", type: "boolean" },
  ];
  const r = call(
    "POE-INT-016",
    { csv: "name,age,dob,ok\nAnn,30,2000-01-02,true\n,x,2000-13-40,maybe\n", schema },
    qa,
  );
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.rows[0], { name: "Ann", age: 30, dob: "2000-01-02", ok: true });
  assert.equal(r.errors.length, 4);
  throws(() => call("POE-INT-016", { csv: "a\n1", schema }, qa), /missing columns/);
});

test("POE-STO-004: quota enforcement and warning threshold", () => {
  assert.equal(
    call("POE-STO-004", { usedBytes: 50, incomingBytes: 10, quotaBytes: 100, scope: "learner" })
      .allowed,
    true,
  );
  const r = call("POE-STO-004", {
    usedBytes: 95,
    incomingBytes: 10,
    quotaBytes: 100,
    scope: "learner",
  });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /quota/);
  assert.equal(
    call("POE-STO-004", { usedBytes: 79, incomingBytes: 2, quotaBytes: 100, scope: "s" }).warn,
    true,
  );
});
test("POE-STO-013: export redaction profile removes, masks and drops", () => {
  const r = call(
    "POE-STO-013",
    {
      profile: {
        id: "ext",
        removeFields: ["phone"],
        maskFields: ["candidateNo"],
        dropFiles: ["medical"],
      },
      record: { phone: "07", candidateNo: "ABCDEFGH", n: 1 },
      files: [
        { path: "a", kind: "work" },
        { path: "b", kind: "medical" },
      ],
    },
    reg,
  );
  assert.deepEqual(r.record, { candidateNo: "AB****GH", n: 1 });
  assert.equal(r.applied.droppedFiles, 1);
});
test("POE-STO-023: finds orphan files and dangling records", () => {
  assert.deepEqual(
    call("POE-STO-023", { dbKeys: ["a", "b"], storeKeys: ["b", "c", "d"], graceKeys: ["d"] }, sys),
    { orphanFiles: ["c"], danglingRecords: ["a"] },
  );
});
test("POE-STO-019: restore verification counts missing, corrupted and broken refs", () => {
  const r = call(
    "POE-STO-019",
    {
      before: [
        { evidenceId: "a", versionNo: 1, sha256: "h1" },
        { evidenceId: "b", versionNo: 1, sha256: "h2" },
        { evidenceId: "c", versionNo: 1, sha256: "h3" },
      ],
      after: [
        { evidenceId: "a", versionNo: 1, sha256: "h1" },
        { evidenceId: "b", versionNo: 1, sha256: "BAD" },
      ],
      referencedIds: ["a", "c"],
    },
    sys,
  );
  assert.deepEqual(
    [r.ok, r.missing, r.corrupted, r.brokenReferences, r.restoredPct],
    [false, ["c#1"], ["b#1"], ["c"], 33.3],
  );
});

const std = {
  id: "S1",
  authority: "TVET_CDACC",
  documentTitle: "Doc",
  version: "1",
  sourceReference: "URL",
  effectiveDate: "2026-01-01",
  jurisdiction: "KE",
  qualificationScope: "Q",
  requirementId: "R1",
  obligation: "mandatory",
  implementationMapping: ["POE-CORE-001"],
};
test("POE-ADM-015: standards entries start unverified, require sources, track supersession", () => {
  const r = call("POE-ADM-015", { entry: std, existing: [] }, qa);
  assert.equal(r.entry.verificationStatus, "unverified");
  assert.equal(r.entry.reviewer, null);
  throws(
    () => call("POE-ADM-015", { entry: { ...std, sourceReference: "" }, existing: [] }, qa),
    /sourceReference/,
  );
  throws(() => call("POE-ADM-015", { entry: std, existing: [r.entry] }, qa), /already exists/);
  const n = call(
    "POE-ADM-015",
    { entry: { ...std, id: "S2", version: "2", effectiveDate: "2027-01-01" }, existing: [r.entry] },
    qa,
  );
  assert.equal(n.supersedes, "S1");
  assert.equal(
    call(
      "POE-ADM-015",
      {
        entry: { ...std, id: "S3", version: "3", effectiveDate: "2025-01-01" },
        existing: [r.entry],
      },
      qa,
    ).warnings.length,
    1,
  );
});
test("POE-ADM-019: config changes logged; sensitive ones need a second approver", () => {
  const i = {
    key: "retention.years",
    before: 5,
    after: 7,
    reason: "policy update 2026",
    sensitive: true,
  };
  assert.equal(call("POE-ADM-019", i, adm).needsApproval, true);
  assert.equal(
    call("POE-ADM-019", { ...i, approval: { approvedBy: "QA" } }, adm).entry.approvedBy,
    "QA",
  );
  throws(() => call("POE-ADM-019", { ...i, approval: { approvedBy: "AD" } }, adm), /four-eyes/);
  assert.equal(call("POE-ADM-019", { ...i, after: 5 }, adm).entry, null);
});
test("POE-ADM-021: feature flag targeting, rollout and kill switch", () => {
  const f = { key: "x", enabled: true, roles: ["student"], rolloutPct: 50 };
  assert.equal(
    call("POE-ADM-021", { flag: f, context: { roles: ["student"], userBucket: 10 } }).on,
    true,
  );
  assert.equal(
    call("POE-ADM-021", { flag: f, context: { roles: ["student"], userBucket: 75 } }).on,
    false,
  );
  assert.equal(
    call("POE-ADM-021", { flag: f, context: { roles: ["trainer"], userBucket: 1 } }).on,
    false,
  );
  assert.equal(
    call("POE-ADM-021", {
      flag: { ...f, killSwitch: true },
      context: { roles: ["student"], userBucket: 1 },
    }).reason,
    "kill switch engaged",
  );
});
test("POE-OPS-006: token bucket allows bursts then limits and refills", () => {
  const a = call("POE-OPS-006", { state: null, capacity: 2, refillPerSec: 1 });
  const b = call("POE-OPS-006", { state: a.state, capacity: 2, refillPerSec: 1 });
  const c = call("POE-OPS-006", { state: b.state, capacity: 2, refillPerSec: 1 });
  assert.deepEqual([a.allowed, b.allowed, c.allowed, c.retryAfterSec], [true, true, false, 1]);
});
test("POE-OPS-004: keyset pagination is stable and exhaustive", () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ id: "r" + i, sortKey: "k" + (i % 3) }));
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const r = call("POE-OPS-004", { rows, limit: 3, cursor });
    seen.push(...r.page.map((x: any) => x.id));
    cursor = r.nextCursor ?? undefined;
  } while (cursor);
  assert.equal(new Set(seen).size, 7);
  assert.equal(seen.length, 7);
  throws(() => call("POE-OPS-004", { rows, limit: 500 }));
});
test("POE-OPS-007: errors are scrubbed of secrets and personal data", () => {
  const r = call("POE-OPS-007", {
    errors: [
      {
        message: "fail for a@b.co with Bearer abc.def 12345678",
        context: { token: "x", note: "mail c@d.co", count: 3 },
      },
    ],
  });
  assert.ok(!/a@b|abc\.def|12345678/.test(r[0].message));
  assert.equal(r[0].context.token, "[redacted]");
  assert.ok(!/c@d/.test(String(r[0].context.note)));
  assert.equal(r[0].context.count, 3);
});
test("POE-TST-029: regulatory mappings need an independent named reviewer", () => {
  const e = { ...std, verificationStatus: "unverified", lastReviewedOn: null, reviewer: null };
  const r = call(
    "POE-TST-029",
    {
      op: "verify",
      entry: e,
      enteredBy: "U1",
      reviewNote: "Checked against official publication v1 p.4",
    },
    qa,
  );
  assert.equal(r.entry.verificationStatus, "verified");
  assert.equal(r.entry.reviewer, "Q1");
  throws(
    () =>
      call(
        "POE-TST-029",
        {
          op: "verify",
          entry: e,
          enteredBy: "Q1",
          reviewNote: "Checked against official publication",
        },
        qa,
      ),
    /differ/,
  );
  throws(
    () =>
      call(
        "POE-TST-029",
        {
          op: "verify",
          entry: { ...e, sourceReference: "" },
          enteredBy: "U",
          reviewNote: "x".repeat(30),
        },
        qa,
      ),
    /source/,
  );
  assert.deepEqual(call("POE-TST-029", { op: "gate", entries: [e, r.entry] }, qa).unverified, [
    "S1",
  ]);
});
