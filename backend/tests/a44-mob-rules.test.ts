import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/lib/a44-mob-rules.js";
const d = (s: string) => new Date(s);
const dev = {
  platform: "android",
  flags: [] as string[],
  trusted: true,
  revoked: false,
  lastSeenAt: d("2026-11-01"),
};
test("MOB025 device security", () => {
  const now = d("2026-11-11");
  assert.equal(M.evaluateDevice(dev, now).action, "allow");
  assert.equal(M.evaluateDevice({ ...dev, flags: ["rooted"] }, now).action, "restrict");
  assert.equal(M.evaluateDevice({ ...dev, flags: ["app_tampered"] }, now).action, "block");
  assert.equal(M.evaluateDevice({ ...dev, flags: ["hooked"] }, now).action, "block");
  assert.equal(M.evaluateDevice({ ...dev, revoked: true }, now).action, "block");
  assert.equal(M.evaluateDevice({ ...dev, trusted: false }, now).limits.gradedAssessments, true);
  assert.equal(
    M.evaluateDevice({ ...dev, flags: ["emulator"], trusted: false }, now).limits.gradedAssessments,
    false,
  );
  assert.ok(
    M.evaluateDevice({ ...dev, osMajor: 6 }, now).reasons.some((r) => /out of date/.test(r)),
  );
  assert.ok(
    M.evaluateDevice({ ...dev, lastSeenAt: d("2026-01-01") }, now).reasons.some((r) =>
      /90 days/.test(r),
    ),
  );
  assert.equal(M.evaluateDevice({ ...dev, flags: ["unknown_flag"] }, now).risk, 0);
  assert.equal(M.lockTimeoutOk(300), true);
  assert.equal(M.lockTimeoutOk(5), false);
  assert.equal(M.lockTimeoutOk(99999), false);
  assert.equal(M.lockTimeoutOk(30.5), false);
  assert.equal(M.deviceIdOk("abc-12345"), true);
  assert.equal(M.deviceIdOk("a b"), false);
  assert.equal(M.sessionTooOld(d("2026-01-01"), 30, d("2026-03-01")), true);
  assert.equal(M.sessionTooOld(d("2026-01-01"), 90, d("2026-03-01")), false);
});
test("MOB026 local data", () => {
  const s = M.newSalt();
  assert.equal(M.saltOk(s), true);
  assert.equal(M.saltOk("short"), false);
  assert.notEqual(M.newSalt(), s);
  assert.equal(M.KDF.iterations >= 210_000, true);
  assert.equal(M.wipeState({ wipeRequestedAt: null, wipeConfirmedAt: null }), "none");
  assert.equal(
    M.wipeState({ wipeRequestedAt: d("2026-01-01"), wipeConfirmedAt: null }),
    "requested",
  );
  assert.equal(
    M.wipeState({ wipeRequestedAt: null, wipeConfirmedAt: d("2026-01-01") }),
    "confirmed",
  );
  assert.equal(M.wipeOverdue(d("2026-01-01"), null, d("2026-01-05")), true);
  assert.equal(M.wipeOverdue(d("2026-01-01"), null, d("2026-01-02")), false);
  assert.equal(M.wipeOverdue(d("2026-01-01"), d("2026-01-02"), d("2026-02-01")), false);
  const p = M.storedItemProblems([
    { name: "offline lesson content", encrypted: true, ageDays: 2 },
    { name: "drafts", encrypted: false, ageDays: 1 },
    { name: "password cache", encrypted: true, ageDays: 1 },
    { name: "cached profile", encrypted: true, ageDays: 40 },
  ]);
  assert.equal(p.length, 3);
  assert.ok(p.some((x) => /without encryption/.test(x)));
  assert.ok(p.some((x) => /must not be stored/.test(x)));
  assert.ok(p.some((x) => /older than 30/.test(x)));
});
test("MOB027 offline expiry", () => {
  const t = d("2026-01-01T00:00:00Z");
  assert.equal(M.expiryOf("quiz", t, d("2026-01-01T12:00:00Z")).state, "valid");
  assert.equal(M.expiryOf("quiz", t, d("2026-01-03T12:00:00Z")).state, "expiring_soon");
  assert.equal(M.expiryOf("quiz", t, d("2026-01-05T00:00:00Z")).state, "expired");
  assert.equal(M.expiryOf("lesson", t, d("2026-01-20T00:00:00Z")).state, "valid");
  assert.equal(M.expiryOf("mystery", t, d("2026-01-14T12:00:00Z")).state, "expiring_soon");
  assert.equal(M.expiryOf("quiz", t, d("2026-01-04T00:00:00Z"), 24).state, "expiring_soon");
  const p = M.packExpiry(
    [
      { id: "1", kind: "quiz" },
      { id: "2", kind: "lesson" },
    ],
    t,
    d("2026-01-10T00:00:00Z"),
  );
  assert.deepEqual(p.expired, ["1"]);
  assert.deepEqual(p.soon, []);
  assert.equal(p.nextExpiry?.toISOString(), "2026-01-04T00:00:00.000Z");
  assert.equal(M.packExpiry([], t).nextExpiry, null);
  assert.equal(M.mayOpenOffline("expired", false), false);
  assert.equal(M.mayOpenOffline("expired", true), true);
  assert.equal(M.mayOpenOffline("valid", false), true);
});
const quiz = {
  type: "FORMATIVE_QUIZ",
  builderType: "QUIZ",
  durationMinutes: 20,
  maxAttempts: 3,
  proctored: false,
  opensAt: null,
  closesAt: null,
};
test("MOB028 offline assessments", () => {
  const now = d("2026-05-01");
  assert.equal(M.offlineDecision(quiz, now).allowed, true);
  assert.equal(M.offlineDecision({ ...quiz, type: "FINAL_EXAM" }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, type: "CAT" }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, type: "PRACTICAL" }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, proctored: true }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, closesAt: d("2026-04-01") }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, opensAt: d("2026-06-01") }, now).allowed, false);
  assert.equal(M.offlineDecision({ ...quiz, type: "ASSIGNMENT" }, now).allowed, false);
  const s = {
    startedAt: d("2026-05-01T10:00:00Z"),
    finishedAt: d("2026-05-01T10:15:00Z"),
    receivedAt: d("2026-05-01T12:00:00Z"),
    durationMinutes: 20,
  };
  assert.deepEqual(M.offlineSubmissionProblems(s), []);
  assert.ok(
    M.offlineSubmissionProblems({ ...s, finishedAt: d("2026-05-01T11:00:00Z") })[0].includes(
      "took 60",
    ),
  );
  assert.ok(M.offlineSubmissionProblems({ ...s, finishedAt: d("2026-05-01T09:00:00Z") }).length);
  assert.ok(
    M.offlineSubmissionProblems({ ...s, receivedAt: d("2026-05-10T00:00:00Z") }).some((p) =>
      /72 hours/.test(p),
    ),
  );
  assert.ok(
    M.offlineSubmissionProblems({
      ...s,
      finishedAt: d("2026-05-01T14:00:00Z"),
      durationMinutes: null,
    }).some((p) => /future/.test(p)),
  );
  assert.equal(M.offlineAttemptsLeft(3, 1), 2);
  assert.equal(M.offlineAttemptsLeft(1, 4), 0);
});
const FULL = Object.fromEntries(
  [...M.REQUIRED_FEATURES, ...M.OPTIONAL_FEATURES].map((f) => [f, true]),
);
test("MOB029 compatibility", () => {
  const chromeAndroid =
    "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
  const p = M.parseUserAgent(chromeAndroid);
  assert.deepEqual(p, { browser: "chrome", major: 120, platform: "android" });
  assert.deepEqual(
    M.parseUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    ),
    { browser: "safari", major: 17, platform: "ios" },
  );
  assert.equal(
    M.parseUserAgent(
      "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/21.0 Chrome/110.0.0.0 Mobile Safari/537.36",
    ).browser,
    "samsung",
  );
  assert.equal(
    M.parseUserAgent(
      "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
    ).browser,
    "edge",
  );
  assert.equal(
    M.parseUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0")
      .major,
    121,
  );
  assert.equal(M.parseUserAgent("curl/8").browser, "other");
  assert.equal(M.compatibilityVerdict("chrome", 120, FULL).verdict, "supported");
  assert.equal(M.compatibilityVerdict("chrome", 70, FULL).verdict, "unsupported");
  assert.equal(
    M.compatibilityVerdict("chrome", 120, { ...FULL, serviceWorker: false }).verdict,
    "unsupported",
  );
  assert.deepEqual(
    M.compatibilityVerdict("chrome", 120, { ...FULL, serviceWorker: false }).missing,
    ["serviceWorker"],
  );
  assert.equal(M.compatibilityVerdict("other", 1, FULL).verdict, "limited");
  assert.equal(
    M.compatibilityVerdict("chrome", 120, {
      ...FULL,
      webShare: false,
      wakeLock: false,
      clipboard: false,
    }).verdict,
    "limited",
  );
  const m = M.matrixReport([
    { browser: "chrome", browserMajor: 120, platform: "android", verdict: "supported" },
    { browser: "chrome", browserMajor: 80, platform: "android", verdict: "unsupported" },
    { browser: "safari", browserMajor: 17, platform: "ios", verdict: "supported" },
  ]);
  assert.equal(m[0].devices, 2);
  assert.equal(m[0].minSeen, 80);
  assert.equal(m[0].unsupported, 1);
  assert.equal(M.featuresOk({ a: true }), true);
  assert.equal(M.featuresOk({ a: "yes" }), false);
  assert.equal(M.featuresOk(null), false);
});
test("MOB030 analytics privacy", () => {
  assert.deepEqual(M.analyticsProblems("app_open", "android", "home"), []);
  assert.equal(M.analyticsProblems("hack", "tv", "x").length, 3);
  assert.equal(M.honoursOptOut({ dnt: "1" }), false);
  assert.equal(M.honoursOptOut({ optOut: true }), false);
  assert.equal(M.honoursOptOut({ dnt: "0" }), true);
  assert.equal(M.honoursOptOut({}), true);
  const s = M.suppress([
    { event: "a", platform: "web", count: 50 },
    { event: "b", platform: "web", count: 2 },
    { event: "c", platform: "web", count: 3 },
  ]);
  assert.equal(s.rows.length, 1);
  assert.equal(s.hiddenCells, 2);
  assert.equal(s.hiddenEvents, 5);
  assert.equal(M.suppress([{ event: "b", platform: "web", count: 2 }]).hiddenEvents, 0);
  assert.equal(M.dayKey(d("2026-03-04T23:59:00Z")), "2026-03-04");
  assert.deepEqual(
    M.funnel({ app_open: 100, lesson_open: 50, lesson_complete: 10 }, [
      "app_open",
      "lesson_open",
      "lesson_complete",
    ]).map((f) => f.rate),
    [100, 50, 10],
  );
  assert.equal(M.funnel({}, ["app_open", "x"])[1].rate, 100);
});
