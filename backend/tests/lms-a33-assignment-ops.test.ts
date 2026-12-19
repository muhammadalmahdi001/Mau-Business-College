import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/lib/a33-assignment-rules.ts";
const now = new Date("2026-10-28T10:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("ASN006/007: objectives and attachments are validated", () => {
  assert.equal(
    A.objectivesProblem([
      { text: "Explain the safety rules" },
      { text: "Demonstrate a safe isolation", outcomeCode: "UC-2.1" },
    ]),
    null,
  );
  assert.match(A.objectivesProblem([])!, /1 and 12/);
  assert.match(A.objectivesProblem([{ text: "short" }])!, /8–300/);
  assert.match(
    A.objectivesProblem([{ text: "Same objective here" }, { text: "same objective here" }])!,
    /repeats/,
  );
  assert.match(
    A.objectivesProblem([{ text: "Valid objective text", outcomeCode: "bad code!" }])!,
    /outcome code/,
  );
  assert.equal(
    A.attachmentProblem(
      { kind: "link", name: "Brief", ref: "https://x.org/b.pdf", sizeBytes: null },
      0,
    ),
    null,
  );
  assert.match(
    A.attachmentProblem(
      { kind: "link", name: "Brief", ref: "javascript:alert(1)", sizeBytes: null },
      0,
    )!,
    /web link/,
  );
  assert.match(
    A.attachmentProblem({ kind: "file", name: "Brief", ref: "a1", sizeBytes: 60 * 1048576 }, 0)!,
    /50 MB/,
  );
  assert.match(
    A.attachmentProblem({ kind: "file", name: "Brief", ref: "a1", sizeBytes: 1 }, 10)!,
    /at most 10/,
  );
});
test("ASN014/015/041/042: media must be the right kind, owned, short and small", () => {
  const audio = { kind: "audio", mimeType: "audio/mpeg", sizeBytes: 5_000_000, ownerUserId: "u1" };
  assert.equal(A.mediaProblem("audio", audio, "u1", 300), null);
  assert.match(A.mediaProblem("audio", null, "u1", 300)!, /Upload/);
  assert.match(A.mediaProblem("audio", audio, "u2", 300)!, /someone else/);
  assert.match(
    A.mediaProblem("audio", { ...audio, mimeType: "video/mp4" }, "u1", 300)!,
    /supported audio/,
  );
  assert.match(A.mediaProblem("audio", audio, "u1", 1000)!, /15 minutes/);
  assert.match(
    A.mediaProblem(
      "video",
      { kind: "video", mimeType: "video/mp4", sizeBytes: 300 * 1048576, ownerUserId: "u1" },
      "u1",
      100,
    )!,
    /200 MB/,
  );
  assert.match(
    A.mediaProblem(
      "video",
      { kind: "video", mimeType: "video/mp4", sizeBytes: 1, ownerUserId: "u1" },
      "u1",
      0,
    )!,
    /length/,
  );
  assert.equal(A.assignmentAllowsMedia("video", { allowFiles: true, allowedKinds: [] }), true);
  assert.equal(
    A.assignmentAllowsMedia("video", { allowFiles: true, allowedKinds: ["pdf"] }),
    false,
  );
  assert.equal(A.assignmentAllowsMedia("audio", { allowFiles: false, allowedKinds: [] }), false);
});
test("ASN022: late requests tier by days and need the right decider", () => {
  const base = {
    reason: "I was hospitalised for a week and could not reach the portal.",
    cutoffAt: d(-3),
    dueAt: d(-5),
    lateMode: "NONE",
    existingStatus: null,
  };
  assert.equal(A.lateRequestProblem(base, now), null);
  assert.match(A.lateRequestProblem({ ...base, cutoffAt: d(2) }, now)!, /not passed/);
  assert.match(A.lateRequestProblem({ ...base, reason: "sick" }, now)!, /couple of sentences/);
  assert.match(A.lateRequestProblem({ ...base, existingStatus: "pending" }, now)!, /waiting/);
  assert.equal(A.lateTier(7), "TRAINER");
  assert.equal(A.lateTier(8), "REGISTRAR");
  assert.equal(A.daysLateOf(d(-2), now), 2);
  const r = { status: "pending", tier: "REGISTRAR", studentUserId: "s" };
  assert.match(A.lateDecisionProblem(r, { id: "t", role: "TRAINER" }, true, null)!, /registrar/);
  assert.equal(A.lateDecisionProblem(r, { id: "r", role: "REGISTRAR" }, true, null), null);
  assert.match(
    A.lateDecisionProblem({ ...r, tier: "TRAINER" }, { id: "t", role: "TRAINER" }, false, "no")!,
    /why/,
  );
  assert.match(
    A.lateDecisionProblem(
      { ...r, studentUserId: "r" },
      { id: "r", role: "REGISTRAR" },
      true,
      null,
    )!,
    /own request/,
  );
  assert.equal(A.lateGrantUntil(now).getTime() - now.getTime(), 48 * 3_600_000);
});
test("ASN023/028: drafts detect stale revisions; withdrawal rules", () => {
  assert.equal(
    A.draftSaveProblem({ text: "x", fileCount: 0, expectedRevision: 2, currentRevision: 2 }),
    null,
  );
  assert.equal(
    A.draftSaveProblem({ text: "x", fileCount: 0, expectedRevision: null, currentRevision: null }),
    null,
  );
  assert.match(
    A.draftSaveProblem({ text: "x", fileCount: 0, expectedRevision: 1, currentRevision: 3 })!,
    /revision changed/,
  );
  const w = {
    graded: false,
    isDraft: false,
    reason: "Wrong file attached",
    cutoffAt: null,
    dueAt: d(2),
    now,
    withdrawnBefore: 0,
  };
  assert.equal(A.withdrawalProblem(w), null);
  assert.match(A.withdrawalProblem({ ...w, graded: true })!, /Marked work/);
  assert.match(A.withdrawalProblem({ ...w, isDraft: true })!, /never handed in/);
  assert.match(A.withdrawalProblem({ ...w, dueAt: d(-1) })!, /deadline has passed/);
  assert.match(A.withdrawalProblem({ ...w, withdrawnBefore: 3 })!, /three times/);
});
test("ASN032: every other member must authorise the submitter", () => {
  const s = A.groupAuthState(
    ["a", "b", "c"],
    [{ memberUserId: "b", submitterUserId: "a", status: "authorized" }],
    "a",
  );
  assert.deepEqual(s, { ok: false, declined: [], pending: ["c"], needed: 2 });
  assert.match(A.groupAuthBlock(s)!, /1 group member/);
  assert.equal(
    A.groupAuthState(
      ["a", "b"],
      [{ memberUserId: "b", submitterUserId: "a", status: "authorized" }],
      "a",
    ).ok,
    true,
  );
  assert.match(
    A.groupAuthBlock(
      A.groupAuthState(
        ["a", "b"],
        [{ memberUserId: "b", submitterUserId: "a", status: "declined" }],
        "a",
      ),
    )!,
    /declined/,
  );
  assert.equal(
    A.groupAuthState(
      ["a", "b"],
      [{ memberUserId: "b", submitterUserId: "z", status: "authorized" }],
      "a",
    ).ok,
    false,
  );
});
test("ASN034/035: blind view hides identity; anonymous view hides marker", () => {
  const rows = [{ id: "s1", studentUserId: "u1", fullName: "Ann", studentNumber: "N1" }];
  const v = A.markerView(rows, true, false, new Map([["u1", "C1"]]))[0] as Record<string, unknown>;
  assert.equal(v.fullName, undefined);
  assert.equal(v.studentUserId, undefined);
  assert.equal(v.candidate, "C1");
  assert.equal(A.markerView(rows, true, true, new Map()), rows);
  assert.equal(A.markerView(rows, false, false, new Map()), rows);
  assert.deepEqual(A.studentFeedbackView({ gradedById: "t1" }, true), {
    gradedById: null,
    markedBy: "Your marker",
  });
  assert.deepEqual(A.studentFeedbackView({ gradedById: "t1" }, false), { gradedById: "t1" });
});
test("ASN039: guide must total the marks; scoring catches errors", () => {
  const items = [
    { id: "a", text: "Safety", marks: 10 },
    { id: "b", text: "Method", marks: 20 },
  ];
  assert.equal(A.guideProblem(items, 30), null);
  assert.match(A.guideProblem(items, 40)!, /add up to 30/);
  assert.match(A.guideProblem([...items, { id: "a", text: "dup", marks: 1 }], 31)!, /twice/);
  assert.match(A.guideProblem([{ id: "a b", text: "x", marks: 30 }], 30)!, /short id/);
  assert.deepEqual(
    A.scoreGuide(items, [
      { id: "a", marks: 7 },
      { id: "b", marks: 15.5 },
    ]).total,
    22.5,
  );
  assert.match(A.scoreGuide(items, [{ id: "a", marks: 11 }]).errors[0], /between 0 and 10/);
  assert.ok(
    A.scoreGuide(items, [{ id: "a", marks: 1 }]).errors.some((e) => /Not marked yet: b/.test(e)),
  );
  assert.match(A.scoreGuide(items, [{ id: "z", marks: 1 }]).errors[0], /Unknown item/);
});
test("ASN040: inline comments must sit inside the text", () => {
  const t = "The circuit was isolated before work began.";
  assert.equal(A.inlineCommentProblem(t, 4, 11, "Good term", 0), null);
  assert.match(A.inlineCommentProblem(t, 4, 400, "x ok", 0)!, /outside/);
  assert.match(A.inlineCommentProblem(null, 0, 1, "ok", 0)!, /no written work/);
  assert.match(A.inlineCommentProblem(t, 5, 5, "ok", 0)!, /outside/);
  assert.match(A.inlineCommentProblem(t, 0, 4, "", 0)!, /Write a comment/);
  assert.equal(A.quoteOf(t, 4, 11), "circuit");
});
test("ASN045: double marks agree within tolerance, otherwise median of three", () => {
  assert.deepEqual(A.reconcileMarks(60, 66, 100), { status: "agreed", agreed: 63, gap: 6 });
  assert.equal(A.reconcileMarks(40, 70, 100).status, "needs_third");
  assert.equal(A.thirdMarkResolution(40, 70, 55), 55);
  assert.equal(A.thirdMarkResolution(40, 70, 90), 70);
  assert.match(
    A.doubleMarkProblem({
      markerNumber: 2,
      score: 5,
      totalMarks: 100,
      markerId: "m",
      otherMarkerId: "m",
    })!,
    /different person/,
  );
  assert.match(
    A.doubleMarkProblem({
      markerNumber: 1,
      score: 150,
      totalMarks: 100,
      markerId: "m",
      otherMarkerId: null,
    })!,
    /between 0 and 100/,
  );
  assert.match(
    A.doubleMarkProblem({
      markerNumber: 4,
      score: 5,
      totalMarks: 100,
      markerId: "m",
      otherMarkerId: null,
    })!,
    /1, 2 or 3/,
  );
});
test("ASN051: CSV cells are quoted and formula-injection is neutralised", () => {
  assert.equal(A.csvCell('He said "hi", ok'), '"He said ""hi"", ok"');
  assert.equal(A.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(A.csvCell(null), "");
  assert.equal(A.csvCell(now), "2026-10-28T10:00:00.000Z");
  assert.equal(A.toCsv(["a", "b"], [[1, "x,y"]]), 'a,b\r\n1,"x,y"');
});
test("ASN055: retention policy rules and cut-off", () => {
  assert.equal(
    A.retentionProblem({
      retainMonths: 60,
      action: "anonymise",
      hasCourse: true,
      hasAssignment: false,
    }),
    null,
  );
  assert.match(
    A.retentionProblem({
      retainMonths: 60,
      action: "anonymise",
      hasCourse: true,
      hasAssignment: true,
    })!,
    /either one course/,
  );
  assert.match(
    A.retentionProblem({
      retainMonths: 6,
      action: "anonymise",
      hasCourse: false,
      hasAssignment: true,
    })!,
    /12 months/,
  );
  assert.match(
    A.retentionProblem({
      retainMonths: 24,
      action: "burn",
      hasCourse: false,
      hasAssignment: true,
    })!,
    /anonymise or delete_files/,
  );
  assert.equal(A.retentionCutoff(12, now).toISOString().slice(0, 10), "2025-10-28");
  assert.equal(A.isDueForRetention(new Date("2024-01-01"), 12, now, false), true);
  assert.equal(A.isDueForRetention(new Date("2024-01-01"), 12, now, true), false);
  assert.equal(A.isDueForRetention(new Date("2026-06-01"), 12, now, false), false);
});
