import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a33-registry-rules.ts";
const now = new Date("2026-10-28T10:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("ATT009: evidence is a real note or an http link, capped at 10", () => {
  assert.equal(
    R.evidenceProblem({ refType: "text", ref: "Doctor's note seen by trainer" }, 0),
    null,
  );
  assert.match(R.evidenceProblem({ refType: "text", ref: "ok" }, 0)!, /sentence/);
  assert.equal(R.evidenceProblem({ refType: "url", ref: "https://x.org/a.pdf" }, 0), null);
  assert.match(R.evidenceProblem({ refType: "url", ref: "ftp://x" }, 0)!, /web link/);
  assert.match(R.evidenceProblem({ refType: "text", ref: "long enough note" }, 10)!, /at most 10/);
});
test("ATT019: disputes need a record, a reason, the window and no duplicate; decider differs", () => {
  const ok = {
    reason: "I was in class all day",
    sessionDate: d(-5),
    hasRecord: true,
    openForSession: false,
  };
  assert.equal(R.disputeProblem(ok, now), null);
  assert.match(R.disputeProblem({ ...ok, hasRecord: false }, now)!, /no attendance record/);
  assert.match(R.disputeProblem({ ...ok, sessionDate: d(-40) }, now)!, /30 days/);
  assert.match(R.disputeProblem({ ...ok, openForSession: true }, now)!, /already open/);
  assert.match(
    R.disputeDecisionProblem({ status: "open", raisedById: "a" }, "a", "upheld", "fine ok")!,
    /raised/,
  );
  assert.equal(
    R.disputeDecisionProblem(
      { status: "under_review", raisedById: "a" },
      "b",
      "dismissed",
      "no evidence",
    ),
    null,
  );
  assert.match(
    R.disputeDecisionProblem({ status: "upheld", raisedById: "a" }, "b", "dismissed", "x y z w")!,
    /already decided/,
  );
});
test("ATT018: reconciliation finds strangers, flag mismatches, duplicates and gaps", () => {
  const f = R.reconcileRegister(
    [
      { studentId: "s1", day: "2026-10-01", status: "PRESENT", present: true },
      { studentId: "s2", day: "2026-10-01", status: "ABSENT", present: true },
      { studentId: "x9", day: "2026-10-01", status: "PRESENT", present: true },
      { studentId: "s1", day: "2026-10-01", status: "PRESENT", present: true },
    ],
    ["s1", "s2", "s3"],
    ["2026-10-01"],
  );
  const kinds = f.map((x) => x.kind).sort();
  assert.deepEqual(kinds, [
    "duplicate_day",
    "missing_record",
    "not_enrolled",
    "status_flag_mismatch",
  ]);
});
test("CER007: chain defaults, last role must be an issuer upstream, decisions are ordered", () => {
  assert.deepEqual(R.chainFrom(null), ["REGISTRAR", "PRINCIPAL"]);
  assert.deepEqual(R.chainFrom(["PRINCIPAL", "NOPE", "PRINCIPAL"]), ["PRINCIPAL"]);
  const s1 = { status: "pending", role: "REGISTRAR", stepNo: 1 },
    s2 = { status: "pending", role: "PRINCIPAL", stepNo: 2 };
  assert.match(
    R.stepDecisionProblem(s2, [s1], { id: "p", role: "PRINCIPAL" }, "t", true, null)!,
    /earlier/,
  );
  assert.match(
    R.stepDecisionProblem(s1, [], { id: "p", role: "PRINCIPAL" }, "t", true, null)!,
    /registrar/,
  );
  assert.match(
    R.stepDecisionProblem(s1, [], { id: "t", role: "REGISTRAR" }, "t", true, null)!,
    /request you made/,
  );
  assert.match(
    R.stepDecisionProblem(s1, [], { id: "r", role: "REGISTRAR" }, "t", false, "no")!,
    /why/,
  );
  assert.equal(
    R.stepDecisionProblem(s1, [], { id: "r", role: "REGISTRAR" }, "t", true, null),
    null,
  );
});
test("CER012/013: revocation reasons, reinstatement limits and corrected codes", () => {
  assert.equal(
    R.revocationProblem({ reasonCode: "duplicate", detail: "Issued twice by mistake" }),
    null,
  );
  assert.match(
    R.revocationProblem({ reasonCode: "bored", detail: "Issued twice by mistake" })!,
    /reason/,
  );
  assert.match(
    R.reinstateProblem({ reasonCode: "fraud", reinstatedAt: null })!,
    /cannot be reversed/,
  );
  assert.match(
    R.reinstateProblem({ reasonCode: "issued_in_error", reinstatedAt: now })!,
    /already/,
  );
  assert.equal(R.correctedCode("CC-AAAA-BBBB-CCCC", "x"), "CC-AAAA-BBBB-CCCC-R1");
  assert.equal(R.correctedCode("CC-AAAA-BBBB-CCCC-R1", "x"), "CC-AAAA-BBBB-CCCC-R2");
  assert.match(
    R.certCorrectionProblem({
      newGrade: "Merit",
      oldGrade: "Merit",
      reason: "typo in grade",
      revoked: false,
    })!,
    /already/,
  );
  assert.match(
    R.certCorrectionProblem({
      newGrade: "Merit",
      oldGrade: "Pass",
      reason: "typo in grade",
      revoked: true,
    })!,
    /reinstate/,
  );
});
test("CER015: share links expire, run out of views, and the token is hashed", () => {
  const t = R.newShareToken();
  assert.ok(t.length >= 30);
  assert.notEqual(R.hashToken(t), t);
  assert.equal(R.hashToken(t), R.hashToken(t));
  assert.match(R.shareProblem({ ttlHours: 0, maxViews: 5, revoked: false })!, /1 hour/);
  assert.match(R.shareProblem({ ttlHours: 5, maxViews: 5, revoked: true })!, /withdrawn/);
  const l = { expiresAt: d(1), revokedAt: null, viewCount: 0, maxViews: 2 };
  assert.equal(R.shareUsable(l, now), null);
  assert.match(R.shareUsable({ ...l, expiresAt: d(-1) }, now)!, /expired/);
  assert.match(R.shareUsable({ ...l, viewCount: 2 }, now)!, /limit/);
  assert.match(R.shareUsable({ ...l, revokedAt: now }, now)!, /switched off/);
});
test("ENR016: temporary access limits by kind and active window", () => {
  assert.equal(R.tempAccessProblem({ kind: "preview", startsAt: now, endsAt: d(7) }, now), null);
  assert.match(
    R.tempAccessProblem({ kind: "preview", startsAt: now, endsAt: d(30) }, now)!,
    /14 days/,
  );
  assert.match(
    R.tempAccessProblem({ kind: "guest", startsAt: now, endsAt: d(90) }, now)!,
    /60 days/,
  );
  assert.match(
    R.tempAccessProblem({ kind: "vip", startsAt: now, endsAt: d(2) }, now)!,
    /guest or preview/,
  );
  assert.equal(R.tempAccessActive({ startsAt: d(-1), endsAt: d(1), revokedAt: null }, now), true);
  assert.equal(R.tempAccessActive({ startsAt: d(-1), endsAt: d(1), revokedAt: now }, now), false);
});
test("EXM011: paper hash ignores order, diff reports changes, approval needs a second person", () => {
  const a = {
    title: "T",
    totalMarks: 20,
    durationMinutes: 60,
    questions: [
      { id: "q1", marks: 10 },
      { id: "q2", marks: 10 },
    ],
  };
  const b = {
    ...a,
    questions: [
      { id: "q2", marks: 10 },
      { id: "q1", marks: 10 },
    ],
  };
  assert.equal(R.paperHash(a), R.paperHash(b));
  const c = {
    ...a,
    totalMarks: 25,
    questions: [
      { id: "q1", marks: 15 },
      { id: "q3", marks: 10 },
    ],
  };
  assert.deepEqual(R.diffPapers(a, c), {
    added: ["q3"],
    removed: ["q2"],
    remarked: ["q1"],
    titleChanged: false,
    totalMarksChanged: true,
    durationChanged: false,
  });
  assert.match(
    R.versionApproveProblem({ status: "draft", createdById: "a" }, "a")!,
    /second person/,
  );
  assert.equal(R.versionApproveProblem({ status: "draft", createdById: "a" }, "b"), null);
});
test("EXM020/021: invigilator clash, ratio and identity standing", () => {
  assert.equal(
    R.invigilatorClash({ start: now, minutes: 120 }, [
      { start: new Date(now.getTime() + 60 * 60_000), minutes: 60 },
    ]),
    true,
  );
  assert.equal(
    R.invigilatorClash({ start: now, minutes: 60 }, [
      { start: new Date(now.getTime() + 60 * 60_000), minutes: 60 },
    ]),
    false,
  );
  assert.deepEqual(R.invigilationRatio(65, 2), { needed: 3, have: 2, ok: false });
  assert.match(R.invigilatorProblem({ role: "chief", staffRole: "STUDENT" })!, /staff/);
  assert.match(R.identityProblem({ method: "id_card", result: "mismatch", note: "" })!, /Describe/);
  assert.equal(R.identityStanding([]), "unchecked");
  assert.equal(
    R.identityStanding([
      { result: "mismatch", createdAt: d(-1) },
      { result: "verified", createdAt: now },
    ]),
    "verified",
  );
  assert.equal(
    R.identityStanding([
      { result: "verified", createdAt: d(-1) },
      { result: "mismatch", createdAt: now },
    ]),
    "blocked",
  );
});
test("EXM027: blind masks remove identity", () => {
  assert.match(R.newBlindCode(), /^C[0-9A-F]{8}$/);
  const m = R.blindMasks(
    [{ id: "s1", studentId: "u1", studentName: "Ann" }],
    new Map([["u1", "CAB12CD34"]]),
  )[0] as Record<string, unknown>;
  assert.equal(m.studentName, undefined);
  assert.equal(m.studentId, undefined);
  assert.equal(m.candidate, "CAB12CD34");
});
test("EXM035/036/037: sittings, supplementary caps, absence reasons and no-shows", () => {
  assert.match(
    R.slotProblem({ scheduledAt: new Date(now.getTime() + 3600_000), reasonCode: "failed" }, now)!,
    /24 hours/,
  );
  assert.equal(R.slotProblem({ scheduledAt: d(3), reasonCode: "illness" }, now), null);
  assert.match(
    R.supplementaryProblem({
      reasonCode: "failed",
      markCapPercent: null,
      origScorePercent: 70,
      passMark: 50,
      alreadyRequested: false,
    })!,
    /already passed/,
  );
  assert.match(
    R.supplementaryProblem({
      reasonCode: "failed",
      markCapPercent: 0,
      origScorePercent: 30,
      passMark: 50,
      alreadyRequested: false,
    })!,
    /between 1 and 100/,
  );
  assert.equal(R.cappedScore(82, 50), 50);
  assert.equal(R.cappedScore(40, 50), 40);
  assert.equal(R.cappedScore(82, null), 82);
  assert.match(R.absenceProblem({ reasonCode: "illness", evidence: "" })!, /evidence/);
  assert.equal(R.absenceStatus("no_reason", null), "unexcused");
  assert.equal(R.absenceStatus("illness", "clinic slip seen"), "excused");
  assert.deepEqual(R.noShows(["a", "b", "c"], ["a"], ["b"]), ["c"]);
});
test("EXM042: documents round-trip encrypted and tampering is detected", () => {
  const enc = R.encryptDoc("Q1. Explain ohm's law", "k1");
  assert.ok(!enc.cipher.includes("Ohm"));
  assert.equal(R.decryptDoc(enc, "k1"), "Q1. Explain ohm's law");
  assert.throws(() => R.decryptDoc(enc, "wrong"));
  assert.throws(() =>
    R.decryptDoc({ ...enc, cipher: Buffer.from("zzzz").toString("base64") }, "k1"),
  );
  assert.match(R.docProblem({ kind: "x", title: "t", body: "b" })!, /kind/);
});
test("EXM048 / GRD045: archive refusals and snapshot diffs", () => {
  const base = {
    alreadyArchived: false,
    openHolds: 0,
    openIncidents: 0,
    resultsPublished: true,
    legalHoldUntil: null,
  };
  assert.equal(R.archiveProblem(base, now), null);
  assert.match(R.archiveProblem({ ...base, resultsPublished: false }, now)!, /Publish/);
  assert.match(R.archiveProblem({ ...base, openHolds: 1 }, now)!, /holds/);
  assert.match(R.archiveProblem({ ...base, openIncidents: 2 }, now)!, /incidents/);
  assert.equal(R.snapshotChecksum({ b: 1, a: 2 }), R.snapshotChecksum({ a: 2, b: 1 }));
  assert.deepEqual(
    R.diffSnapshots(
      [
        { studentId: "a", percent: 50 },
        { studentId: "b", percent: 60 },
      ],
      [
        { studentId: "a", percent: 55 },
        { studentId: "c", percent: 70 },
      ],
    ),
    { added: ["c"], removed: ["b"], changed: [{ studentId: "a", from: 50, to: 55 }] },
  );
  assert.match(R.snapshotProblem("", 0)!, /label/);
  assert.match(R.snapshotProblem("x", 100)!, /100/);
});
