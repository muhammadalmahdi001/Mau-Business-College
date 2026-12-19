import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/lib/a43-mob-rules.js";
const d = (s: string) => new Date(s);

test("MOB011/018 upload plan, chunk checks, resume and backoff", () => {
  const p = M.uploadPlan(5_000_000, "application/pdf");
  assert.equal(p.ok, true);
  assert.equal(p.chunkSize, 512 * 1024);
  assert.equal(p.chunks, 10);
  assert.equal(M.uploadPlan(300 * 1048576, "application/pdf").ok, false);
  assert.equal(M.uploadPlan(10, "application/x-msdownload").ok, false);
  assert.equal(M.chunkProblem(9, 10, 5_000_000 - 9 * 524288, 524288, 5_000_000), null);
  assert.match(M.chunkProblem(3, 10, 100, 524288, 5_000_000)!, /should be 524288/);
  assert.match(M.chunkProblem(10, 10, 1, 524288, 5_000_000)!, /outside/);
  assert.deepEqual(M.missingChunks([0, 2, 3], 5), [1, 4]);
  const r = M.resumeAdvice([0, 1], 4, d("2026-11-10T00:00:00Z"), d("2026-11-09T00:00:00Z"));
  assert.equal(r.nextChunk, 2);
  assert.equal(r.percent, 50);
  assert.equal(
    M.resumeAdvice([0], 4, d("2026-11-08T00:00:00Z"), d("2026-11-09T00:00:00Z")).expired,
    true,
  );
  assert.ok(M.backoffMs(1) < M.backoffMs(4));
  assert.ok(M.backoffMs(30) <= 60_000 + 300);
});
test("MOB012 evidence checks", () => {
  const now = d("2026-11-09T10:00:00Z");
  assert.deepEqual(
    M.evidenceProblems(
      { capturedAt: d("2026-11-09T09:00:00Z"), mimeType: "image/jpeg", bytes: 1000 },
      now,
    ),
    [],
  );
  assert.ok(
    M.evidenceProblems(
      { capturedAt: d("2026-11-09T12:00:00Z"), mimeType: "image/jpeg", bytes: 1 },
      now,
    ).some((p) => /future/.test(p)),
  );
  assert.ok(
    M.evidenceProblems(
      { capturedAt: d("2026-10-01T00:00:00Z"), mimeType: "application/pdf", latitude: 5, bytes: 1 },
      now,
    ).length >= 3,
  );
});
test("MOB014 offline pack respects the budget, priority and online-only items; diff finds changes", () => {
  const items = [
    {
      id: "1",
      kind: "lesson" as const,
      title: "L1",
      bytes: 40,
      priority: 0,
      updatedAt: new Date(),
      offlineOk: true,
    },
    {
      id: "2",
      kind: "lesson" as const,
      title: "L2",
      bytes: 70,
      priority: 1,
      updatedAt: new Date(),
      offlineOk: true,
    },
    {
      id: "3",
      kind: "lesson" as const,
      title: "Live",
      bytes: 1,
      priority: 2,
      updatedAt: new Date(),
      offlineOk: false,
    },
    {
      id: "4",
      kind: "lesson" as const,
      title: "L4",
      bytes: 30,
      priority: 3,
      updatedAt: new Date(),
      offlineOk: true,
    },
  ];
  const p = M.planPack(items, 100);
  assert.deepEqual(
    p.chosen.map((c) => c.id),
    ["1", "4"],
  );
  assert.equal(p.bytes, 70);
  assert.deepEqual(p.skipped.map((s) => s.id).sort(), ["2", "3"]);
  assert.deepEqual(
    M.packDiff(
      [
        { id: "a", etag: "1" },
        { id: "b", etag: "1" },
      ],
      [
        { id: "b", etag: "2" },
        { id: "c", etag: "1" },
      ],
    ),
    { add: ["c"], update: ["b"], remove: ["a"] },
  );
  assert.equal(M.etagOf({ a: 1 }), M.etagOf({ a: 1 }));
  assert.notEqual(M.etagOf({ a: 1 }), M.etagOf({ a: 2 }));
});
test("MOB015/016 sync ordering and validation", () => {
  const now = d("2026-11-09T10:00:00Z");
  const ops = [
    {
      opId: "b",
      kind: "lesson_complete" as const,
      entityId: "l",
      payload: {},
      clientAt: d("2026-11-09T09:00:00Z"),
    },
    {
      opId: "a",
      kind: "note_save" as const,
      entityId: "l",
      payload: {},
      clientAt: d("2026-11-09T08:00:00Z"),
    },
  ];
  assert.deepEqual(
    M.orderOps(ops).map((o) => o.opId),
    ["a", "b"],
  );
  assert.equal(M.opProblems(ops[0], now), null);
  assert.match(M.opProblems({ ...ops[0], clientAt: d("2026-11-09T11:00:00Z") }, now)!, /clock/);
  assert.match(M.opProblems({ ...ops[0], clientAt: d("2026-08-01T00:00:00Z") }, now)!, /60 days/);
  assert.match(M.opProblems({ ...ops[0], kind: "x" as never }, now)!, /Unknown/);
  assert.deepEqual(
    M.syncSummary([
      { status: "applied" },
      { status: "applied" },
      { status: "conflict" },
      { status: "duplicate" },
    ]),
    { applied: 2, duplicates: 1, conflicts: 1, rejected: 0 },
  );
});
test("MOB017 conflict rules: completion never undone, progress forward, notes keep both, newest quiz answer wins", () => {
  const t1 = d("2026-11-09T08:00:00Z"),
    t2 = d("2026-11-09T09:00:00Z");
  assert.equal(
    M.resolveConflict("lesson_complete", { value: true, at: t1 }, { value: false, at: t2 }).value,
    true,
  );
  assert.deepEqual(
    [
      M.resolveConflict("lesson_progress", { value: 40, at: t2 }, { value: 70, at: t1 }).value,
      M.resolveConflict("lesson_progress", { value: 90, at: t1 }, { value: 70, at: t2 }).value,
    ],
    [70, 90],
  );
  const n = M.resolveConflict("note_save", { value: "mine", at: t2 }, { value: "theirs", at: t1 });
  assert.equal(n.conflict, true);
  assert.match(String(n.value), /theirs[\s\S]*mine/);
  assert.equal(
    M.resolveConflict("note_save", { value: "ab", at: t2 }, { value: "abc", at: t1 }).conflict,
    false,
  );
  assert.equal(
    M.resolveConflict("quiz_answer", { value: "B", at: t2 }, { value: "A", at: t1 }).winner,
    "client",
  );
  assert.equal(
    M.resolveConflict("quiz_answer", { value: "B", at: t1 }, { value: "A", at: t2 }).winner,
    "server",
  );
  assert.equal(
    M.resolveConflict("bookmark", { value: true, at: t1 }, { value: null, at: null }).conflict,
    false,
  );
  assert.deepEqual(M.mergeProgress({ a: 50, b: 10 }, { a: 20, b: 30, c: 5 }), {
    a: 50,
    b: 30,
    c: 5,
  });
});
test("MOB019 assessment merge keeps newer answers and flags locked ones; grace time is capped", () => {
  const s = { answers: { q1: "A", q2: "B" }, savedAt: d("2026-11-09T09:00:00Z"), currentIndex: 2 };
  const m = M.mergeAttempt(
    s,
    { answers: { q1: "C", q3: "D" }, savedAt: d("2026-11-09T09:05:00Z"), currentIndex: 1 },
    ["q2"],
  );
  assert.deepEqual(m.answers, { q1: "C", q2: "B", q3: "D" });
  assert.equal(m.currentIndex, 2);
  const old = M.mergeAttempt(s, {
    answers: { q1: "Z" },
    savedAt: d("2026-11-09T08:00:00Z"),
    currentIndex: 0,
  });
  assert.equal(old.answers.q1, "A");
  assert.deepEqual(old.conflicts, ["q1"]);
  const t = M.timeLeftAfterInterruption(
    d("2026-11-09T10:00:00Z"),
    d("2026-11-09T09:30:00Z"),
    d("2026-11-09T09:40:00Z"),
    "grace",
    120,
  );
  assert.equal(t.credited, 120);
  assert.equal(t.remainingSeconds, 1200 + 120);
  assert.equal(
    M.timeLeftAfterInterruption(
      d("2026-11-09T10:00:00Z"),
      d("2026-11-09T09:30:00Z"),
      d("2026-11-09T09:40:00Z"),
      "keep_running",
    ).credited,
    0,
  );
});
test("MOB021/022 image variants shrink on slow links and loading plans defer heavy media", () => {
  const fast = M.imageVariants(2000, 1000, { dpr: 2 });
  assert.ok(fast.variants.every((v) => v.width <= 1440));
  assert.ok(fast.srcset.includes("720w"));
  const slow = M.imageVariants(2000, 1000, { saveData: true });
  assert.ok(Math.max(...slow.variants.map((v) => v.width)) <= 480);
  assert.ok(slow.variants[0].quality < fast.variants[0].quality);
  assert.ok(M.estimateSavings(1_000_000, 480, 2000).savedPercent > 90);
  const plan = M.loadingPlan(
    [
      { id: "a", kind: "image", bytes: 100_000, aboveFold: true, position: 0 },
      { id: "b", kind: "image", bytes: 2_000_000, aboveFold: false, position: 9 },
      { id: "c", kind: "video", bytes: 9_000_000, aboveFold: false, position: 10 },
      { id: "d", kind: "iframe", bytes: 1, aboveFold: false, position: 11 },
    ],
    { effective: "2g" },
  );
  assert.deepEqual(
    plan.map((p) => p.strategy),
    ["eager", "lazy", "on_tap", "on_tap"],
  );
  assert.ok(plan[1].note);
});
test("MOB023 manifest is complete; service worker never caches the API", () => {
  const m = M.webManifest({
    name: "MEASUR",
    shortName: "MEASUR Business College",
    themeColor: "#0b3d91",
    backgroundColor: "#fff",
    icons: [
      { src: "a", sizes: "192x192", type: "image/png" },
      { src: "b", sizes: "512x512", type: "image/png" },
      { src: "c", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
  assert.deepEqual(M.manifestProblems(m), []);
  assert.equal(m.short_name.length, 12);
  assert.equal(m.display, "standalone");
  assert.ok(M.manifestProblems({ ...m, icons: [] }).length === 3);
  const sw = M.serviceWorkerSource("1.2.3", ["/", "/offline.html"]);
  assert.match(sw, /measur-1\.2\.3/);
  assert.match(sw, /startsWith\("\/api\/"\)/);
  assert.doesNotThrow(() => new Function(sw.replace(/self\./g, "globalThis.")));
});
test("MOB024 version decisions", () => {
  assert.equal(M.compareVersions("1.10.0", "1.9.9"), 1);
  assert.equal(M.compareVersions("1.0", "1.0.0"), 0);
  const latest = { version: "2.0.0", minSupported: "1.5.0", forced: false, notes: "New" };
  assert.deepEqual(
    [
      M.updateDecision("2.0.0", latest).updateAvailable,
      M.updateDecision("1.8.0", latest).mustUpdate,
      M.updateDecision("1.4.0", latest).mustUpdate,
      M.updateDecision("1.8.0", { ...latest, forced: true }).mustUpdate,
    ],
    [false, false, true, true],
  );
});
test("MOB008 notification grouping and push checks", () => {
  const now = d("2026-11-09T12:00:00Z");
  const g = M.groupNotifications(
    [
      { id: "1", title: "a", createdAt: d("2026-11-09T08:00:00Z"), readAt: null },
      {
        id: "2",
        title: "b",
        createdAt: d("2026-11-08T08:00:00Z"),
        readAt: d("2026-11-08T09:00:00Z"),
      },
      { id: "3", title: "c", createdAt: d("2026-10-01T08:00:00Z"), readAt: null },
    ],
    now,
  );
  assert.deepEqual(
    g.map((x) => [x.label, x.unread]),
    [
      ["Today", 1],
      ["Yesterday", 0],
      ["Earlier", 1],
    ],
  );
  assert.match(M.validPushSubscription({ endpoint: "http://x" })!, /https/);
  assert.match(M.validPushSubscription({ endpoint: "https://push.example/x" })!, /keys/);
  assert.equal(
    M.validPushSubscription({
      endpoint: "https://push.example/x",
      keys: { p256dh: "a", auth: "b" },
    }),
    null,
  );
  assert.ok(JSON.parse(M.pushPayload("t".repeat(200), "b", "/x")).title.length === 80);
});
