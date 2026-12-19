import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/lib/a43-live-rules.js";

const d = (s: string) => new Date(s);
test("LIVE028 weekly recurrence honours days, interval, count, until and skipped dates", () => {
  const first = d("2026-11-09T08:00:00Z"); // Monday
  const w = L.expandRecurrence(
    { freq: "weekly", intervalN: 1, byDay: [1, 3], countN: 5, exceptions: [] },
    first,
    first,
    d("2027-03-01T00:00:00Z"),
  );
  assert.deepEqual(
    w.map((x) => x.toISOString().slice(0, 10)),
    ["2026-11-09", "2026-11-11", "2026-11-16", "2026-11-18", "2026-11-23"],
  );
  const skip = L.expandRecurrence(
    {
      freq: "weekly",
      intervalN: 2,
      byDay: [1],
      untilAt: d("2026-12-31T00:00:00Z"),
      exceptions: ["2026-11-23"],
    },
    first,
    first,
    d("2027-03-01T00:00:00Z"),
  );
  assert.deepEqual(
    skip.map((x) => x.toISOString().slice(0, 10)),
    ["2026-11-09", "2026-12-07", "2026-12-21"],
  );
  const m = L.expandRecurrence(
    { freq: "monthly", intervalN: 1, byDay: [], countN: 3, exceptions: [] },
    d("2026-01-31T08:00:00Z"),
    d("2026-01-01T00:00:00Z"),
    d("2027-01-01T00:00:00Z"),
  );
  assert.deepEqual(
    m.map((x) => x.toISOString().slice(0, 10)),
    ["2026-01-31", "2026-03-31", "2026-05-31"],
  );
  assert.ok(
    L.recurrenceProblems({ freq: "daily", intervalN: 1, byDay: [], exceptions: [] }).length,
  );
});
test("LIVE029 ICS is valid, escaped, folded and marks cancellations", () => {
  const ics = L.buildIcs(
    [
      {
        uid: "a",
        title: "Math; Algebra, part 1",
        start: d("2026-11-09T08:00:00Z"),
        minutes: 60,
        description: "x".repeat(200),
      },
      { uid: "b", title: "Gone", start: d("2026-11-10T08:00:00Z"), minutes: 30, cancelled: true },
    ],
    "Cal",
    d("2026-11-01T00:00:00Z"),
  );
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /SUMMARY:Math\\; Algebra\\, part 1/);
  assert.match(ics, /DTSTART:20261109T080000Z/);
  assert.match(ics, /DTEND:20261109T090000Z/);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 1);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line.length + "");
});
test("LIVE014 poll tally, validation and anonymity", () => {
  const t = L.tallyPoll(
    ["A", "B", "C"],
    [
      { userId: "1", optionIndex: 0 },
      { userId: "2", optionIndex: 1 },
      { userId: "3", optionIndex: 1 },
      { userId: "4", optionIndex: 9 },
    ],
    1,
    false,
  );
  assert.equal(t.total, 3);
  assert.equal(t.results[1].percent, 67);
  assert.equal(t.correctPercent, 67);
  assert.equal(L.tallyPoll(["A", "B"], [], null, true).voters, undefined);
  assert.ok(L.pollProblems("q?", ["a", "A"], "poll").some((p) => /different/.test(p)));
  assert.ok(L.pollProblems("quiz?", ["a", "b"], "quiz", null).length);
});
test("LIVE013 breakouts: even split, capacity, seeded shuffle, moving", () => {
  const ids = Array.from({ length: 10 }, (_, i) => "u" + i);
  const g = L.assignBreakouts(ids, 3, "even", 8);
  assert.deepEqual(
    g.map((x) => x.length),
    [4, 3, 3],
  );
  assert.throws(() => L.assignBreakouts(ids, 1, "even", 8), /cannot hold/);
  assert.deepEqual(
    L.assignBreakouts(ids, 3, "random", 8, 7),
    L.assignBreakouts(ids, 3, "random", 8, 7),
  );
  assert.equal(L.assignBreakouts(ids, 3, "random", 8, 7).flat().length, 10);
  const m = L.moveToRoom([["a", "b"], ["c"]], "a", 1, 2);
  assert.deepEqual(m, [["b"], ["c", "a"]]);
  assert.throws(() => L.moveToRoom([["a"], ["c", "d"]], "a", 1, 2), /full/);
});
test("LIVE010 chat moderation: slow mode, length, links, mute, blocked words", () => {
  const p = {
    slowModeMs: 3000,
    maxLength: 20,
    blocked: ["idiot"],
    mutedUserIds: ["m"],
    maxLinksPerMessage: 1,
  };
  const now = d("2026-11-09T10:00:05Z");
  assert.equal(L.moderateChat("hi", "u", d("2026-11-09T10:00:04Z"), "STUDENT", p, now).ok, false);
  assert.equal(L.moderateChat("hi", "u", d("2026-11-09T10:00:04Z"), "TRAINER", p, now).ok, true);
  assert.equal(L.moderateChat("x".repeat(30), "u", null, "STUDENT", p, now).ok, false);
  assert.equal(L.moderateChat("hi", "m", null, "STUDENT", p, now).ok, false);
  const b = L.moderateChat("you idiot", "u", null, "STUDENT", p, now);
  assert.equal(b.flagged, true);
  assert.equal(b.text, "you •••••");
  assert.equal(L.moderateChat("http://a http://b", "u", null, "STUDENT", p, now).ok, false);
});
test("LIVE016 file policy", () => {
  assert.deepEqual(
    L.liveFileProblems({ mimeType: "application/pdf", sizeBytes: 1000, name: "a.pdf" }),
    [],
  );
  assert.equal(
    L.liveFileProblems({ mimeType: "application/pdf", sizeBytes: 30 * 1048576, name: "a.pdf" })
      .length,
    1,
  );
  assert.ok(
    L.liveFileProblems({ mimeType: "text/plain", sizeBytes: 1, name: "run.exe" }).some((x) =>
      /Executable/.test(x),
    ),
  );
});
test("LIVE007 Jitsi join builds a signed token that verifies and expires; webhooks are signed", () => {
  const j = L.providerJoin({
    provider: "jitsi",
    baseUrl: "https://meet.example.org/",
    room: "abc 123",
    displayName: "Ann",
    userId: "u1",
    moderator: true,
    secret: "s3cret",
    now: 1_700_000_000_000,
  });
  assert.match(j.url, /^https:\/\/meet\.example\.org\/abc-123\?jwt=/);
  const claims = L.verifyJwtHS256(j.token!, "s3cret", 1_700_000_100_000) as {
    context: { user: { moderator: boolean } };
  };
  assert.equal(claims.context.user.moderator, true);
  assert.equal(L.verifyJwtHS256(j.token!, "wrong", 1_700_000_100_000), null);
  assert.equal(L.verifyJwtHS256(j.token!, "s3cret", 1_800_000_000_000), null);
  assert.throws(
    () =>
      L.providerJoin({
        provider: "zoom",
        baseUrl: "https://z",
        room: "r",
        displayName: "n",
        userId: "u",
        moderator: false,
      }),
    /no join builder/,
  );
  const w = L.signWebhook('{"a":1}', "k", 1000);
  assert.equal(L.verifyWebhook('{"a":1}', "k", 1000, w.signature, 1100), true);
  assert.equal(L.verifyWebhook('{"a":2}', "k", 1000, w.signature, 1100), false);
  assert.equal(L.verifyWebhook('{"a":1}', "k", 1000, w.signature, 5000), false);
  assert.equal(L.providerSupports("jitsi", "screen"), true);
  assert.equal(L.providerSupports("generic", "screen"), false);
});
test("LIVE022/023 participation, reconnects and late join", () => {
  const start = d("2026-11-09T08:00:00Z"),
    end = d("2026-11-09T09:00:00Z");
  const ev = [
    { userId: "a", kind: "join", at: d("2026-11-09T08:02:00Z") },
    { userId: "a", kind: "leave", at: d("2026-11-09T08:30:00Z") },
    { userId: "a", kind: "join", at: d("2026-11-09T08:40:00Z") },
    { userId: "a", kind: "chat", at: d("2026-11-09T08:45:00Z") },
    { userId: "b", kind: "join", at: d("2026-11-09T08:20:00Z") },
  ];
  const p = L.participation(start, end, ev);
  const a = p.find((x) => x.userId === "a")!,
    b = p.find((x) => x.userId === "b")!;
  assert.equal(a.minutes, 48);
  assert.equal(a.reconnects, 1);
  assert.equal(a.late!.status, "on_time");
  assert.equal(b.minutes, 40);
  assert.equal(b.late!.status, "very_late");
  assert.equal(a.attended, true);
  assert.equal(L.lateJoin(start, d("2026-11-09T08:10:00Z")).status, "late");
  const s = L.sessionSummary(p, 4);
  assert.equal(s.attended, 2);
  assert.equal(s.attendanceRate, 50);
});
test("LIVE031/032 captions build WebVTT/SRT, validate and round-trip", () => {
  const caps = [
    { startMs: 1000, endMs: 3500, text: "Hello class", speaker: "Ann" },
    { startMs: 3500, endMs: 6000, text: "Today: ledgers" },
  ];
  const vtt = L.toWebVtt(caps);
  assert.match(vtt, /^WEBVTT\n\n1\n00:00:01\.000 --> 00:00:03\.500\n<v Ann>Hello class/);
  assert.match(L.toSrt(caps), /00:00:01,000 --> 00:00:03,500/);
  const back = L.parseVtt(vtt);
  assert.equal(back.length, 2);
  assert.equal(back[1].endMs, 6000);
  assert.ok(
    L.captionProblems([
      { startMs: 0, endMs: 2000, text: "a" },
      { startMs: 1000, endMs: 900, text: "b" },
    ]).length >= 1,
  );
  assert.match(L.transcriptText(caps, { Ann: "Ann M." }), /Ann M\.: Hello class Today: ledgers/);
});
test("LIVE030/033 low bandwidth drops video by measured speed and honours choices", () => {
  const pref = {
    captions: false,
    highContrast: true,
    largeText: false,
    reducedMotion: false,
    audioOnly: false,
    maxVideoKbps: 0,
    slidesOnly: false,
  };
  assert.equal(L.clientConfig(pref, 2000).mode, "normal");
  const low = L.clientConfig(pref, 400);
  assert.equal(low.mode, "low_video");
  assert.equal(low.resolution, "240p");
  assert.equal(low.captions, true);
  assert.equal(L.clientConfig(pref, 100).mode, "audio_only");
  assert.equal(L.clientConfig({ ...pref, slidesOnly: true }, 5000).mode, "slides_only");
  assert.equal(L.clientConfig({ ...pref, audioOnly: true }).video, false);
  assert.equal(low.theme.highContrast, true);
});
test("LIVE037 join decisions: passcode, lock, enrolled only, domain list, capacity, waiting room", () => {
  const s = {
    passcodeHash: L.hashPasscode("abc123"),
    waitingRoom: false,
    enrolledOnly: true,
    allowedEmailDomains: ["guest.org"],
    maxParticipants: 2,
    locked: false,
  };
  const ok = { enrolled: true, staff: false, email: "a@x.org", passcode: "abc123" };
  assert.equal(L.joinDecision(s, ok, 0).allow, true);
  assert.equal(L.joinDecision(s, { ...ok, passcode: "no" }, 0).allow, false);
  assert.equal(L.joinDecision(s, { ...ok, enrolled: false }, 0).allow, false);
  assert.equal(L.joinDecision(s, { ...ok, enrolled: false, email: "b@guest.org" }, 0).allow, true);
  assert.equal(L.joinDecision(s, ok, 2).allow, false);
  assert.equal(L.joinDecision({ ...s, locked: true }, ok, 0).allow, false);
  assert.equal(L.joinDecision({ ...s, locked: true }, { ...ok, staff: true }, 0).allow, true);
  assert.equal(L.joinDecision({ ...s, waitingRoom: true }, ok, 0).wait, true);
  assert.equal(L.verifyPasscode("abc123", s.passcodeHash!), true);
  assert.equal(L.verifyPasscode("x", s.passcodeHash!), false);
  assert.ok(
    L.securityProblems({ maxParticipants: 100, allowedEmailDomains: ["bad domain"] }).length === 2,
  );
});
test("LIVE020/038 recording expiry and download rules", () => {
  const pub = d("2026-10-01T00:00:00Z");
  const exp = L.recordingExpiresAt(pub, 30)!;
  assert.equal(exp.toISOString().slice(0, 10), "2026-10-31");
  assert.equal(L.recordingExpiresAt(pub, null), null);
  const r = { publishedAt: pub, expiresAt: exp, access: "course", download: "staff" };
  const now = d("2026-10-15T00:00:00Z");
  assert.deepEqual(
    [
      L.recordingAccess(r, { role: "STUDENT", enrolled: true }, now).view,
      L.recordingAccess(r, { role: "STUDENT", enrolled: true }, now).download,
    ],
    [true, false],
  );
  assert.equal(L.recordingAccess(r, { role: "TRAINER", enrolled: true }, now).download, true);
  assert.equal(
    L.recordingAccess(r, { role: "STUDENT", enrolled: true }, d("2026-11-09T00:00:00Z")).view,
    false,
  );
  assert.equal(
    L.recordingAccess(r, { role: "TRAINER", enrolled: true }, d("2026-11-09T00:00:00Z")).view,
    true,
  );
  assert.equal(
    L.recordingAccess({ ...r, download: "all" }, { role: "STUDENT", enrolled: true }, now).download,
    true,
  );
  assert.equal(
    L.recordingAccess({ ...r, publishedAt: null }, { role: "STUDENT", enrolled: true }, now).view,
    false,
  );
});
test("LIVE034/035 feedback validation, summary and incident routing", () => {
  assert.equal(
    L.feedbackProblems({ audio: 5, video: 4, content: 5, pace: 3, interaction: 4 }).length,
    0,
  );
  assert.equal(L.feedbackProblems({ audio: 7 }).length, 5);
  const s = L.feedbackSummary([
    { ratings: { audio: 2, video: 5, content: 4, pace: 4, interaction: 4 }, comment: "choppy" },
    { ratings: { audio: 3, video: 5, content: 4, pace: 4, interaction: 4 } },
  ]);
  assert.deepEqual(s.concerns, ["Audio quality"]);
  assert.equal(s.per[0].average, 2.5);
  assert.deepEqual(L.incidentRouting("safety", "low").notifyRoles, ["PRINCIPAL", "SUPER_ADMIN"]);
  assert.equal(L.incidentRouting("technical", "critical").slaHours, 4);
  assert.equal(L.incidentRouting("other", "low").slaHours, 168);
});
test("LIVE015 whiteboard ops validate and replay with undo, erase and clear", () => {
  assert.ok(L.boardOpProblems({ op: "stroke", payload: { points: [[0, 0]] } }).length);
  assert.deepEqual(L.boardOpProblems({ op: "shape", payload: { shape: "rect" } }), []);
  const ops = [
    { seq: 1, userId: "a", op: "stroke", payload: {} },
    { seq: 2, userId: "b", op: "text", payload: {} },
    { seq: 3, userId: "a", op: "undo", payload: {} },
    { seq: 4, userId: "a", op: "shape", payload: {} },
    { seq: 5, userId: "b", op: "erase", payload: { targetSeq: 2 } },
  ] as never[];
  assert.deepEqual(
    L.reduceBoard(ops).map((i) => i.id),
    [4],
  );
  assert.deepEqual(
    L.reduceBoard([...ops, { seq: 6, userId: "a", op: "clear", payload: {} }] as never[]),
    [],
  );
});
test("LIVE024 cancellation message", () => {
  const m = L.cancellationMessage(
    "Algebra",
    d("2026-11-09T08:00:00Z"),
    "Trainer is ill",
    d("2026-11-12T08:00:00Z"),
  );
  assert.match(m.title, /^Cancelled: Algebra/);
  assert.match(m.body, /make-up class is planned for 2026-11-12 08:00 UTC/);
});
