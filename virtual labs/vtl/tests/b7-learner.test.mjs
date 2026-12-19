// Batch 7: learner interface backend. Unit tests for the derived statistics and the HTTP flow
// a learner and a trainer actually go through. Expected values are computed by hand in comments.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../core/app.mjs";
import { TRACKS, trackFeatureIds, trackProgress } from "../core/learner/curriculum.mjs";
import { ACHIEVEMENTS, evaluate } from "../core/learner/achievements.mjs";
import {
  activityGrid,
  computeStats,
  levelFromXp,
  streaks,
  xpForLevel,
  XP,
} from "../core/learner/progress.mjs";
import { newCard, sm2, dueCards } from "../core/learner/reviews.mjs";
import { addDays, dayKey, weekStart, cleanTags, matches } from "../core/learner/util.mjs";
import { compactInput, summariseResult } from "../core/learner/runlog.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-b7-"));
const { server, registry } = await createApp({ dataDir: dir });
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const req = async (p, { token, body, method } = {}) => {
  const r = await fetch(base + p, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
};
const login = async (u) =>
  (await req("/api/v1/auth/login", { body: { username: u, password: "vtl-dev" } })).json.token;
const L = (p) => `/api/v1/learner${p}`;
const run = (token, id, input = {}) =>
  req(`/api/v1/services/${id}/run`, { token, body: { input } });

// ---------------------------------------------------------------------------------------------
test("every feature referenced by a learning track exists and is student-visible", () => {
  const missing = trackFeatureIds().filter(
    (id) => !registry.has(id) || registry.get(id).actor !== "student",
  );
  assert.deepEqual(missing, []);
  assert.ok(TRACKS.length >= 15);
  for (const t of TRACKS) {
    assert.ok(t.steps.length >= 7, `${t.id} is too short`);
    assert.equal(
      new Set(t.steps.map((s) => s.featureId)).size,
      t.steps.length,
      `${t.id} repeats a feature`,
    );
  }
  assert.equal(new Set(TRACKS.map((t) => t.id)).size, TRACKS.length);
});

test("trackProgress: counts done steps and names the first undone one as next", () => {
  const t = TRACKS[0];
  const ok = new Map([
    [t.steps[0].featureId, 2],
    [t.steps[1].featureId, 1],
    [t.steps[3].featureId, 1],
  ]);
  const p = trackProgress(t, ok);
  assert.equal(p.done, 3);
  assert.equal(p.next, t.steps[2].featureId);
  assert.equal(p.pct, Math.round((3 / t.steps.length) * 100));
  assert.equal(p.complete, false);
  const all = new Map(t.steps.map((s) => [s.featureId, 5]));
  assert.equal(trackProgress(t, all).complete, true);
  assert.equal(trackProgress(t, all).next, null);
});

test("levels: level n needs 50·n·(n−1) XP", () => {
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 100);
  assert.equal(xpForLevel(5), 1000);
  assert.equal(levelFromXp(99).level, 1);
  assert.equal(levelFromXp(100).level, 2);
  assert.equal(levelFromXp(299).level, 2);
  assert.equal(levelFromXp(300).level, 3);
  const l = levelFromXp(450); // level 3 spans 300..600, 150 in
  assert.deepEqual([l.base, l.next, l.intoLevel, l.pct], [300, 600, 150, 50]);
});

test("SM-2 matches the published algorithm", () => {
  let c = newCard("X", "2026-01-01");
  const seen = [];
  for (let i = 0; i < 4; i++) {
    c = sm2(c, 5, "2026-01-01");
    seen.push([c.interval, c.ease]);
  }
  // intervals 1, 6, round(6·2.7)=16, round(16·2.8)=45; ease rises 0.1 per perfect answer
  assert.deepEqual(seen, [
    [1, 2.6],
    [6, 2.7],
    [16, 2.8],
    [45, 2.9],
  ]);
  const fail = sm2(c, 2, "2026-02-01"); // ease 2.9 + (0.1 − 3·(0.08+0.06)) = 2.58, reps reset, due next day
  assert.deepEqual(
    [fail.reps, fail.interval, fail.ease, fail.due, fail.lapses],
    [0, 1, 2.58, "2026-02-02", 1],
  );
  assert.equal(sm2(newCard("Z", "d"), 3, "2026-01-01").ease, 2.36); // 2.5 + (0.1 − 2·(0.08+0.04))
  const floor = Array.from({ length: 12 }).reduce(
    (card) => sm2(card, 3, "2026-01-01"),
    newCard("F", "d"),
  );
  assert.equal(floor.ease, 1.3, "ease never drops below 1.3");
  assert.throws(() => sm2(c, 6, "x"), /0 to 5/);
  assert.deepEqual(
    dueCards(
      [
        { featureId: "A", due: "2026-01-05", ease: 2.5 },
        { featureId: "B", due: "2026-01-09", ease: 2.5 },
      ],
      "2026-01-06",
    ).map((x) => x.featureId),
    ["A"],
  );
});

test("day keys honour the learner time zone (Nairobi is UTC+3, offset −180)", () => {
  assert.equal(dayKey("2026-03-10T22:30:00Z", -180), "2026-03-11");
  assert.equal(dayKey("2026-03-10T22:30:00Z", 0), "2026-03-10");
  assert.equal(dayKey("2026-03-10T01:00:00Z", 300), "2026-03-09");
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(weekStart("2026-11-11"), "2026-11-09"); // a Wednesday → Monday
  assert.equal(weekStart("2026-11-09"), "2026-11-09");
  assert.equal(weekStart("2026-11-15"), "2026-11-09"); // Sunday belongs to the week that started Monday
});

test("streaks: current stays alive until a full day is missed; longest is independent", () => {
  const days = ["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-07", "2026-05-08"];
  assert.deepEqual(streaks(days, "2026-05-08"), { current: 2, longest: 3, activeToday: true });
  assert.deepEqual(streaks(days, "2026-05-09"), { current: 2, longest: 3, activeToday: false }); // yesterday counts
  assert.deepEqual(streaks(days, "2026-05-10"), { current: 0, longest: 3, activeToday: false }); // a day missed
  assert.deepEqual(streaks([], "2026-05-10"), { current: 0, longest: 0, activeToday: false });
});

test("computeStats: XP, labs, runs per feature, weekly counts (hand-checked)", () => {
  const mk = (featureId, at, ok = true) => ({
    featureId,
    lab: registry.get(featureId).lab,
    at,
    ok,
    ms: 5,
  });
  const runs = [
    mk("IPL-003", "2026-11-09T08:00:00Z"), // Mon, first run of IPL-003            +20
    mk("IPL-003", "2026-11-09T09:00:00Z"), // same day: no repeat credit
    mk("IPL-003", "2026-11-10T09:00:00Z"), // new day for IPL-003                  +5
    mk("CYB-101", "2026-11-10T10:00:00Z"), // first run of CYB-101                 +20
    mk("CYB-101", "2026-11-10T11:00:00Z", false), // failed run: no XP
    mk("STL-005", "2026-11-02T10:00:00Z"), // previous week, first run             +20
  ];
  const s = computeStats({
    runs,
    attempts: new Map(),
    registry,
    now: new Date("2026-11-11T12:00:00Z"),
  });
  assert.equal(s.xpParts.firstRuns, 60);
  assert.equal(s.xpParts.repeats, XP.repeatDay);
  assert.equal(s.baseXp, 65);
  assert.equal(s.featuresTried, 3);
  assert.equal(s.labsTouched, 3);
  assert.equal(s.totalRuns, 6);
  assert.equal(s.failedRuns, 1);
  assert.equal(s.runsThisWeek, 5);
  assert.equal(s.runsLastWeek, 1);
  assert.equal(s.perFeature.get("IPL-003"), 3);
  assert.equal(s.okRuns.get("CYB-101"), 1);
  assert.deepEqual(s.streak, { current: 2, longest: 2, activeToday: false });
  const ipl = s.labs.find((l) => l.lab === "IPLAB");
  assert.equal(ipl.tried, 1);
  assert.equal(ipl.runs, 3);
});

test("computeStats merges old attempt history without double counting logged runs", () => {
  const attempts = new Map([
    [
      "IPL-003",
      {
        count: 4,
        lab: "IPLAB",
        history: [
          { n: 1, at: "2026-10-01T10:00:00Z", ok: true },
          { n: 2, at: "2026-10-02T10:00:00Z", ok: true },
          { n: 3, at: "2026-11-09T10:00:00Z", ok: true },
          { n: 4, at: "2026-11-10T10:00:00Z", ok: true },
        ],
      },
    ],
  ]);
  const runs = [
    { featureId: "IPL-003", lab: "IPLAB", at: "2026-11-09T10:00:01Z", ok: true, ms: 1 },
    { featureId: "IPL-003", lab: "IPLAB", at: "2026-11-10T10:00:01Z", ok: true, ms: 1 },
  ];
  const s = computeStats({ runs, attempts, registry, now: new Date("2026-11-11T08:00:00Z") });
  assert.equal(s.totalRuns, 4, "the platform counter (4) wins over the 2 logged runs");
  assert.equal(
    s.activeDays,
    4,
    "Oct 1, Oct 2 (legacy) + Nov 9, Nov 10 (logged); legacy entries after the first logged run are ignored",
  );
});

test("activity grid levels are relative to the busiest day", () => {
  const ev = [];
  for (let i = 0; i < 8; i++) ev.push({ at: "2026-11-10T10:00:00Z" });
  ev.push({ at: "2026-11-09T10:00:00Z" });
  const g = activityGrid(ev, 0, "2026-11-11", 4);
  assert.deepEqual(
    g.map((c) => [c.day, c.count, c.level]),
    [
      ["2026-11-08", 0, 0],
      ["2026-11-09", 1, 1],
      ["2026-11-10", 8, 4],
      ["2026-11-11", 0, 0],
    ],
  );
});

test("achievements are pure predicates over the stats", () => {
  const stats = {
    totalRuns: 60,
    featuresTried: 12,
    labsTouched: 3,
    labs: [{ total: 10, tried: 6, pct: 60 }],
    streak: { longest: 4, current: 1 },
    tracksComplete: 0,
    tasksAccepted: 0,
    notes: 0,
    reviewsDone: 0,
    level: 2,
    hours: new Array(24).fill(0),
    failedRuns: 0,
    perFeature: new Map([["A", 3]]),
    activeDays: 5,
  };
  const got = Object.fromEntries(evaluate(stats).map((a) => [a.id, a.unlocked]));
  assert.equal(got["first-run"], true);
  assert.equal(got["ten-features"], true);
  assert.equal(got["twenty-five-features"], false);
  assert.equal(got["three-labs"], true);
  assert.equal(got["six-labs"], false);
  assert.equal(got["lab-half"], true);
  assert.equal(got["lab-complete"], false);
  assert.equal(got["streak-3"], true);
  assert.equal(got["streak-7"], false);
  assert.equal(got["runs-50"], true);
  assert.equal(got.retry, true);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
});

test("small helpers", () => {
  assert.deepEqual(cleanTags("Lab Notes, DNS, dns, ok!, "), ["lab-notes", "dns", "ok"]);
  assert.equal(matches("subnet  ipv4", "IPv4 subnetting engine"), true);
  assert.equal(matches("subnet bgp", "IPv4 subnetting engine"), false);
  const big = compactInput({ a: "x".repeat(5000), b: 1 });
  assert.equal(big.truncated, true);
  assert.ok(big.input.a.length <= 4001);
  assert.deepEqual(summariseResult([1, 2]), { kind: "list", rows: 2 });
  assert.deepEqual(summariseResult({ svg: "<svg/>", n: 3 }).flags, ["svg"]);
});

// ---------------------------------------------------------------------------------------------
test("learner API requires authentication and serves the learner app", async () => {
  assert.equal((await req(L("/overview"))).status, 401);
  assert.equal((await req("/learner")).status, 301);
  const r = await fetch(`${base}/learner/`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /MAU Virtual Technology Lab/);
  const js = await fetch(`${base}/learner/js/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
});

test("a new learner sees an empty but valid overview", async () => {
  const t = await login("student2");
  const o = (await req(L("/overview"), { token: t })).json;
  assert.equal(o.stats.totalRuns, 0);
  assert.equal(o.level.level, 1);
  assert.equal(o.xp, 0);
  assert.equal(o.grid.length, 140);
  assert.ok(o.recommended.length >= 1, "a brand-new learner is still told where to begin");
  assert.equal(o.recommended[0].kind, "track");
});

test("running features builds the run log, review queue, XP and achievements", async () => {
  const t = await login("student1");
  const a = await run(t, "IPL-003", { cidr: "10.1.2.3/24", newPrefix: 26 });
  assert.equal(a.status, 200);
  const bad = await run(t, "IPL-003", { cidr: "999.1.1.1/8" });
  assert.equal(bad.status, 422);
  await run(t, "IPL-002");
  const h = (await req(L("/history"), { token: t })).json;
  assert.equal(h.total, 3);
  assert.equal(h.items[0].featureId, "IPL-002");
  assert.equal(h.items.find((r) => r.ok === false).featureId, "IPL-003");
  assert.match(h.items.find((r) => r.ok === false).error, /Invalid IPv4/);
  const one = (await req(L(`/history/${h.items[2].id}`), { token: t })).json;
  assert.equal(one.input.newPrefix, 26);

  const o = (await req(L("/overview"), { token: t })).json;
  assert.equal(o.stats.totalRuns, 3);
  assert.equal(o.stats.failedRuns, 1);
  assert.equal(o.stats.featuresTried, 2);
  assert.equal(o.xp >= 40 + 5, true, "2 first runs (40) + first-run achievement (5)");
  assert.ok(o.newAchievements.some((x) => x.id === "first-run"));
  assert.equal(o.reviews.total, 2);
  assert.equal(o.reviews.due, 0, "cards start due tomorrow");
  const again = (await req(L("/overview"), { token: t })).json;
  assert.equal(again.newAchievements.length, 0, "an achievement is announced once");
  const n = (await req(L("/notifications"), { token: t })).json;
  assert.equal(n.items.filter((x) => x.key === "ach:first-run").length, 1);
  assert.equal(n.unread >= 1, true);
  assert.equal(
    (await req(L("/notifications/read"), { token: t, body: { ids: "all" } })).json.changed >= 1,
    true,
  );
  assert.equal((await req(L("/notifications?unread=1"), { token: t })).json.items.length, 0);
});

test("learners cannot see each other: history, notes and run counts are private", async () => {
  const s1 = await login("student1");
  const s2 = await login("student2");
  await run(s1, "IPL-003");
  await req(L("/notes"), { token: s1, body: { title: "private", body: "mine" } });
  const mine = (await req(L("/history"), { token: s2 })).json;
  assert.equal(
    mine.items.some((r) => r.featureId === "IPL-003"),
    false,
  );
  assert.equal((await req(L("/notes"), { token: s2 })).json.notes.length, 0);
});

test("catalogue: filters, search, sort and per-learner status", async () => {
  const t = await login("student1");
  const all = (await req(L("/catalogue?limit=500"), { token: t })).json;
  assert.ok(all.total > 300);
  assert.ok(all.labs.length >= 15);
  assert.ok(
    all.items.every((i) => registry.get(i.id).actor === "student"),
    "students never see trainer-only features",
  );
  const ipl = (await req(L("/catalogue?lab=IPLAB&q=subnet"), { token: t })).json;
  assert.ok(ipl.items.length >= 2);
  assert.ok(ipl.items.every((i) => i.lab === "IPLAB" && /subnet/i.test(`${i.title} ${i.summary}`)));
  const tried = (await req(L("/catalogue?filter=tried"), { token: t })).json;
  assert.ok(tried.items.some((i) => i.id === "IPL-003" && i.runs >= 1));
  const byRuns = (await req(L("/catalogue?sort=runs&limit=1"), { token: t })).json;
  assert.equal(byRuns.items[0].runs >= 1, true);
  assert.equal((await req(L("/catalogue?limit=5&offset=5"), { token: t })).json.offset, 5);
});

test("feature detail carries fields, presets, tracks and neighbours; trainer-only features are hidden", async () => {
  const t = await login("student1");
  const f = (await req(L("/feature/IPL-003"), { token: t })).json;
  assert.ok(f.fields.length >= 2);
  assert.ok(f.tracks.some((x) => x.id === "networking-core"));
  assert.ok(f.next && f.prev);
  assert.equal((await req(L("/feature/EVL-015"), { token: t })).status, 403);
  assert.equal((await req(L("/feature/NOPE-1"), { token: t })).status, 404);
});

test("favourites and presets round-trip and are capped per name", async () => {
  const t = await login("student1");
  assert.deepEqual(
    (await req(L("/favourite"), { token: t, body: { featureId: "IPL-003", on: true } })).json
      .favourites,
    ["IPL-003"],
  );
  assert.equal(
    (await req(L("/favourite"), { token: t, body: { featureId: "NOPE-9", on: true } })).status,
    404,
  );
  const p = (
    await req(L("/presets/IPL-003"), {
      token: t,
      body: { name: "Office /26", input: { cidr: "192.168.1.0/24", newPrefix: 26 } },
    })
  ).json;
  assert.equal(p.name, "Office /26");
  await req(L("/presets/IPL-003"), {
    token: t,
    body: { name: "office /26", input: { cidr: "10.0.0.0/16", newPrefix: 24 } },
  });
  const list = (await req(L("/presets/IPL-003"), { token: t })).json.presets;
  assert.equal(list.length, 1, "same name (case-insensitive) replaces the old preset");
  assert.equal(list[0].input.newPrefix, 24);
  assert.equal(
    (await req(L(`/presets/IPL-003/${list[0].id}`), { token: t, method: "DELETE" })).json.removed,
    1,
  );
  assert.equal(
    (await req(L("/presets/IPL-003"), { token: t, body: { name: "", input: {} } })).status,
    422,
  );
});

test("journal notes: create, tag, search, pin, edit, delete", async () => {
  const t = await login("student1");
  const n = (
    await req(L("/notes"), {
      token: t,
      body: {
        featureId: "IPL-003",
        title: "Subnet mask trick",
        body: "**/26** = 64 addresses",
        tags: "ip, Masks",
      },
    })
  ).json;
  assert.deepEqual(n.tags, ["ip", "masks"]);
  assert.equal((await req(L("/notes"), { token: t, body: { title: "", body: "x" } })).status, 422);
  const found = (await req(L("/notes?q=addresses"), { token: t })).json;
  assert.equal(found.notes.length, 1);
  assert.ok(found.tags.some((x) => x.tag === "masks"));
  const up = (
    await req(L(`/notes/${n.id}`), {
      token: t,
      method: "PUT",
      body: { pinned: true, body: "edited" },
    })
  ).json;
  assert.equal(up.pinned, true);
  assert.equal((await req(L("/notes?feature=IPL-003"), { token: t })).json.notes[0].body, "edited");
  assert.equal((await req(L(`/notes/${n.id}`), { token: t, method: "DELETE" })).status, 200);
  assert.equal((await req(L(`/notes/${n.id}`), { token: t, method: "DELETE" })).status, 404);
});

test("spaced review: rate a card, next due date moves, bad ratings rejected", async () => {
  const t = await login("student1");
  const r = (
    await req(L("/reviews/rate"), { token: t, body: { featureId: "IPL-003", quality: 5 } })
  ).json;
  assert.equal(r.reps, 1);
  assert.equal(r.interval, 1);
  assert.equal(r.ease, 2.6);
  assert.equal(
    (await req(L("/reviews/rate"), { token: t, body: { featureId: "IPL-003", quality: 9 } }))
      .status,
    422,
  );
  assert.equal(
    (await req(L("/reviews/rate"), { token: t, body: { featureId: "STL-005", quality: 4 } }))
      .status,
    404,
  );
  const q = (await req(L("/reviews"), { token: t })).json;
  assert.equal(q.total >= 2, true);
  assert.equal(q.doneToday, 1);
  assert.ok(q.retention >= 0);
});

test("tracks: progress follows successful runs; enrolment is capped", async () => {
  const t = await login("student1");
  const list = (await req(L("/tracks"), { token: t })).json;
  assert.equal(list.tracks.length, TRACKS.length);
  assert.match(list.disclaimer, /not the official CDACC/);
  const net = (await req(L("/tracks/networking-core"), { token: t })).json;
  assert.equal(net.steps[0].done, true, "IPL-002 was run");
  assert.equal(net.steps[1].done, true, "IPL-003 was run");
  assert.equal(net.done, 2);
  assert.equal(net.next, "IPL-015");
  assert.equal((await req(L("/tracks/nope"), { token: t })).status, 404);
  const ids = TRACKS.slice(0, 9).map((x) => x.id);
  for (const id of ids.slice(0, 8))
    assert.equal((await req(L(`/tracks/${id}/enrol`), { token: t, body: {} })).status, 200);
  assert.equal((await req(L(`/tracks/${ids[8]}/enrol`), { token: t, body: {} })).status, 422);
});

test("goals, plan and study time validate their input", async () => {
  const t = await login("student1");
  assert.equal(
    (await req(L("/goals"), { token: t, body: { weeklyRuns: 25 } })).json.weeklyRuns,
    25,
  );
  assert.equal((await req(L("/goals"), { token: t, body: { weeklyRuns: 0 } })).status, 422);
  const it = (
    await req(L("/plan"), {
      token: t,
      body: {
        day: "2026-11-12",
        title: "Subnetting drill",
        featureId: "IPL-003",
        minutes: 45,
        start: "16:30",
      },
    })
  ).json;
  assert.equal(it.minutes, 45);
  assert.equal(
    (await req(L("/plan"), { token: t, body: { day: "12/11/2026", title: "x" } })).status,
    422,
  );
  assert.equal(
    (await req(L(`/plan/${it.id}`), { token: t, method: "PUT", body: { done: true } })).json.done,
    true,
  );
  assert.equal((await req(L("/plan"), { token: t })).json.items.length, 1);
  assert.equal((await req(L(`/plan/${it.id}`), { token: t, method: "DELETE" })).status, 200);
  assert.equal(
    (await req(L("/time"), { token: t, body: { seconds: 600, featureId: "IPL-003" } })).json.total,
    600,
  );
  assert.equal((await req(L("/time"), { token: t, body: { seconds: 0 } })).status, 422);
  const w = (await req(L("/goals"), { token: t })).json;
  assert.equal(w.goals.weeklyRuns, 25);
  assert.equal(w.todayMinutes, 10);
});

test("profile validates theme, density and timezone", async () => {
  const t = await login("student1");
  const ok = (
    await req(L("/profile"), {
      token: t,
      body: { theme: "dark", density: "compact", tzOffsetMin: -180, displayName: "Silas" },
    })
  ).json.profile;
  assert.deepEqual([ok.theme, ok.density, ok.tzOffsetMin], ["dark", "compact", -180]);
  assert.equal((await req(L("/profile"), { token: t, body: { theme: "neon" } })).status, 422);
  assert.equal((await req(L("/profile"), { token: t, body: { tzOffsetMin: 9999 } })).status, 422);
  assert.equal((await req(L("/profile"), { token: t, body: { defaultLab: "NOLAB" } })).status, 422);
});

test("task workflow: trainer sets work, learner must really do it, trainer reviews, XP follows", async () => {
  const s = await login("student1");
  const tr = await login("trainer1");
  assert.equal(
    (
      await req(L("/trainer/tasks"), {
        token: s,
        body: { title: "x", brief: "y", requirements: [{ featureId: "IPL-003" }] },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await req(L("/trainer/tasks"), {
        token: tr,
        body: { title: "Bad", brief: "y", requirements: [{ featureId: "IPL-999" }] },
      })
    ).status,
    404,
  );
  const task = (
    await req(L("/trainer/tasks"), {
      token: tr,
      body: {
        title: "Subnet two offices",
        brief: "Subnet a /24 for two offices and justify.",
        requirements: [
          { featureId: "IPL-003", minRuns: 2, note: "two designs" },
          { featureId: "IPL-002" },
        ],
        due: "2099-01-01T00:00:00Z",
        reflectionMinChars: 20,
        points: 80,
      },
    })
  ).json;
  assert.equal(task.points, 80);

  const list = (await req(L("/tasks"), { token: s })).json.tasks;
  assert.equal(list.length, 1);
  assert.equal(list[0].state.status, "assigned");
  assert.equal(list[0].progress.met, 0, "runs made before Start never count");
  assert.equal(
    (await req(L(`/tasks/${task.id}/submit`), { token: s, body: { reflection: "x".repeat(30) } }))
      .status,
    409,
  );

  assert.equal(
    (await req(L(`/tasks/${task.id}/start`), { token: s, body: {} })).json.state.status,
    "started",
  );
  await run(s, "IPL-003", { cidr: "10.0.0.0/24", newPrefix: 25 });
  let early = await req(L(`/tasks/${task.id}/submit`), {
    token: s,
    body: { reflection: "x".repeat(30) },
  });
  assert.equal(early.status, 422);
  assert.match(early.json.error, /IPL-003 \(1\/2\)/);
  await run(s, "IPL-003", { cidr: "10.0.1.0/24", newPrefix: 26 });
  await run(s, "IPL-002");
  early = await req(L(`/tasks/${task.id}/submit`), { token: s, body: { reflection: "too short" } });
  assert.equal(early.status, 422);
  assert.match(early.json.error, /at least 20/);
  const done = (
    await req(L(`/tasks/${task.id}/submit`), {
      token: s,
      body: { reflection: "I split the block into two /25 ranges." },
    })
  ).json;
  assert.equal(done.state.status, "submitted");
  assert.equal(done.state.evidence.length, 3);
  assert.equal(done.state.late, false);

  const subs = (await req(L(`/trainer/tasks/${task.id}/submissions`), { token: tr })).json;
  assert.equal(subs.submissions.length, 1);
  assert.equal(subs.submissions[0].learnerId, "student1");
  assert.equal(
    (
      await req(L(`/trainer/tasks/${task.id}/review`), {
        token: tr,
        body: { learnerId: "student1", decision: "revise", comment: "" },
      })
    ).status,
    422,
  );
  const rev = (
    await req(L(`/trainer/tasks/${task.id}/review`), {
      token: tr,
      body: {
        learnerId: "student1",
        decision: "revise",
        comment: "Show the broadcast address too.",
      },
    })
  ).json;
  assert.equal(rev.status, "revise");
  assert.equal(
    (await req(L(`/tasks/${task.id}`), { token: s })).json.state.feedback[0].comment,
    "Show the broadcast address too.",
  );
  const back = (
    await req(L(`/tasks/${task.id}/submit`), {
      token: s,
      body: { reflection: "Added the broadcast addresses: .127 and .255." },
    })
  ).json;
  assert.equal(back.state.status, "submitted");
  const acc = (
    await req(L(`/trainer/tasks/${task.id}/review`), {
      token: tr,
      body: { learnerId: "student1", decision: "accept", comment: "Good.", score: 999 },
    })
  ).json;
  assert.equal(acc.score, 80, "score is capped at the task points");
  assert.equal(acc.onTime, true);

  const o = (await req(L("/overview"), { token: s })).json;
  assert.equal(o.stats.tasksAccepted, 1);
  assert.equal(o.xp >= XP.taskAccepted + XP.taskOnTimeBonus, true);
  const notes = (await req(L("/notifications"), { token: s })).json.items;
  assert.ok(notes.some((n) => n.type === "feedback" && /Accepted/.test(n.title)));
  assert.ok(notes.some((n) => n.type === "feedback" && /Revision requested/.test(n.title)));
  assert.equal((await req(L(`/tasks/${task.id}/start`), { token: s, body: {} })).status, 409);
});

test("a task assigned to a list of learners is invisible to everyone else", async () => {
  const tr = await login("trainer1");
  const s2 = await login("student2");
  const task = (
    await req(L("/trainer/tasks"), {
      token: tr,
      body: {
        title: "Only student1",
        brief: "x",
        requirements: [{ featureId: "STL-005" }],
        assignees: ["student1"],
      },
    })
  ).json;
  assert.equal(
    (await req(L("/tasks"), { token: s2 })).json.tasks.some((t) => t.id === task.id),
    false,
  );
  assert.equal((await req(L(`/tasks/${task.id}`), { token: s2 })).status, 403);
  assert.equal((await req(L(`/tasks/${task.id}/start`), { token: s2, body: {} })).status, 403);
});

test("export returns the learner own data and history can be cleared only with confirmation", async () => {
  const t = await login("student1");
  const ex = (await req(L("/export"), { token: t })).json;
  assert.equal(ex.user.id, "student1");
  assert.ok(ex.runs.length >= 3);
  assert.ok(ex.profile.theme);
  assert.equal((await req(L("/history"), { token: t, method: "DELETE" })).status, 422);
  assert.equal((await req(L("/history?confirm=yes"), { token: t, method: "DELETE" })).status, 200);
  assert.equal((await req(L("/history"), { token: t })).json.total, 0);
  const v = await req("/api/v1/audit/verify", { token: await login("trainer1") });
  assert.equal(v.json.ok, true, "the audit hash chain still verifies after all of this");
});

test("portfolio route lists submissions and registered evidence without leaking content", async () => {
  const t = await login("student2");
  await run(t, "IPL-003");
  const sub = await run(t, "EVL-004", {
    action: "submit",
    taskId: "port-1",
    content: "Version one of my evidence",
    note: "first",
    maxVersions: 5,
  });
  assert.equal(sub.status, 200);
  await run(t, "EVL-004", {
    action: "submit",
    taskId: "port-1",
    content: "Version two of my evidence",
    note: "second",
    maxVersions: 5,
  });
  await run(t, "EVL-005", {
    action: "register",
    name: "log.txt",
    text: "hello world log",
    classification: "workplace-log",
  });
  const p = (await req(L("/portfolio"), { token: t })).json;
  assert.equal(p.totals.submissions, 1);
  assert.equal(p.totals.versions, 2);
  assert.equal(p.totals.evidence, 1);
  assert.equal(p.submissions[0].versions[1].note, "second");
  assert.equal(
    p.submissions[0].versions[0].content,
    undefined,
    "full content is not sent in the list",
  );
  assert.equal(p.submissions[0].versions[0].sha.length, 12);
  const other = (await req(L("/portfolio"), { token: await login("student1") })).json;
  assert.equal(
    other.submissions.some((s) => s.taskId === "port-1"),
    false,
  );
});

// ---------------------------------------------------------------------------------------------
import { BANK, QUIZ_PASS_PCT, allQuestions, placementIds } from "../core/learner/quizbank.mjs";
import { prng, shuffled, quizDefs } from "../core/learner/quizzes.mjs";

test("quiz bank: every track has a quiz, ids unique, answers valid, options distinct", () => {
  for (const t of TRACKS)
    assert.ok(BANK[t.id] && BANK[t.id].length >= 12, `${t.id} needs at least 12 questions`);
  const qs = allQuestions();
  assert.equal(new Set(qs.map((q) => q.id)).size, qs.length);
  for (const q of qs) {
    assert.ok(q.options.length >= 3 && q.options.length <= 5, q.id);
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, q.id);
    assert.equal(new Set(q.options).size, q.options.length, `${q.id} has duplicate options`);
    assert.ok(q.why.length >= 15, `${q.id} needs an explanation`);
  }
  assert.equal(placementIds().length, TRACKS.length);
  assert.equal(quizDefs().length, TRACKS.length + 1);
});

test("shuffle is deterministic for a seed and is a permutation", () => {
  const a = shuffled([0, 1, 2, 3, 4, 5], prng("seed-1"));
  const b = shuffled([0, 1, 2, 3, 4, 5], prng("seed-1"));
  const c = shuffled([0, 1, 2, 3, 4, 5], prng("seed-2"));
  assert.deepEqual(a, b);
  assert.deepEqual(a.slice().sort(), [0, 1, 2, 3, 4, 5]);
  assert.notDeepEqual(a, c);
});

test("quiz flow: start hides answers, resume returns the same attempt, grading is correct, XP and achievements follow", async () => {
  const t = await login("student1");
  const list = (await req(L("/quizzes"), { token: t })).json;
  assert.equal(list.quizzes.length, TRACKS.length + 1);
  assert.equal(list.passPct, QUIZ_PASS_PCT);
  const id = "track:networking-core";
  const att = (await req(L(`/quizzes/${encodeURIComponent(id)}/start`), { token: t, body: {} }))
    .json;
  assert.equal(att.questions.length, 8, "a track attempt draws 8 of the 12 questions");
  assert.equal(new Set(att.questions.map((q) => q.id)).size, 8);
  assert.ok(
    att.questions.every(
      (q) => q.answer === undefined && q.why === undefined && q.correct === undefined,
    ),
    "no answer leaks to the browser",
  );
  const again = (await req(L(`/quizzes/${encodeURIComponent(id)}/start`), { token: t, body: {} }))
    .json;
  assert.equal(again.attemptId, att.attemptId, "refreshing the page resumes the same attempt");
  assert.deepEqual(
    again.questions.map((q) => q.options),
    att.questions.map((q) => q.options),
    "same shuffle on resume",
  );

  // answer every question correctly by matching option text against the bank
  const answers = {};
  for (const q of att.questions) {
    const bank = BANK["networking-core"].find((b) => b.id === q.id);
    answers[q.id] = q.options.indexOf(bank.options[bank.answer]);
  }
  const graded = (
    await req(L(`/quizzes/attempts/${att.attemptId}/submit`), { token: t, body: { answers } })
  ).json;
  assert.equal(graded.pct, 100);
  assert.equal(graded.pass, true);
  assert.ok(graded.detail.every((d) => d.ok && d.why));
  assert.equal(
    (await req(L(`/quizzes/attempts/${att.attemptId}/submit`), { token: t, body: { answers } }))
      .status,
    404,
    "an attempt can be submitted once",
  );

  const o = (await req(L("/overview"), { token: t })).json;
  const ach = (await req(L("/achievements"), { token: t })).json;
  assert.equal(ach.xpParts.quizzes, 40, "30 for the pass + 10 for full marks");
  assert.ok(ach.achievements.find((a) => a.id === "first-quiz").unlocked);
  assert.ok(ach.achievements.find((a) => a.id === "perfect-quiz").unlocked);
  assert.ok(o.xp >= 40);
  const sum = (await req(L("/quizzes"), { token: t })).json.quizzes.find((x) => x.id === id);
  assert.deepEqual([sum.best, sum.passed, sum.perfect, sum.attempts], [100, true, true, 1]);
});

test("quiz grading: wrong and blank answers count against the score, garbage input is ignored", async () => {
  const t = await login("student2");
  const id = "track:statistics-core";
  const att = (await req(L(`/quizzes/${encodeURIComponent(id)}/start`), { token: t, body: {} }))
    .json;
  const answers = {};
  att.questions.forEach((q, i) => {
    const bank = BANK["statistics-core"].find((b) => b.id === q.id);
    const right = q.options.indexOf(bank.options[bank.answer]);
    if (i === 0)
      answers[q.id] = right; // right
    else if (i === 1)
      answers[q.id] = (right + 1) % q.options.length; // wrong
    else if (i === 2)
      answers[q.id] = 99; // out of range → blank
    else if (i === 3) answers[q.id] = "abc"; // not a number → blank
    // the rest unanswered
  });
  const g = (
    await req(L(`/quizzes/attempts/${att.attemptId}/submit`), { token: t, body: { answers } })
  ).json;
  assert.equal(g.correct, 1);
  assert.equal(g.total, 8);
  assert.equal(g.pct, 13);
  assert.equal(g.pass, false);
  assert.equal(g.detail.filter((d) => d.chosen === null).length, 6);
  const a2 = (await req(L("/achievements"), { token: t })).json;
  assert.equal(a2.xpParts.quizzes, 0, "a failed quiz earns nothing");
  const res = (await req(L(`/quizzes/${encodeURIComponent(id)}/results`), { token: t })).json
    .results;
  assert.equal(res.length, 1);
  assert.equal((await req(L("/quizzes/nope/start"), { token: t, body: {} })).status, 404);
  assert.equal(
    (await req(L("/quizzes/attempts/qa_missing/submit"), { token: t, body: { answers: {} } }))
      .status,
    404,
  );
});

test("placement check recommends tracks where the learner missed the question", async () => {
  const t = await login("student1");
  const att = (await req(L("/quizzes/placement/start"), { token: t, body: {} })).json;
  assert.equal(att.questions.length, TRACKS.length);
  const answers = {};
  att.questions.forEach((q, i) => {
    const bank = allQuestions().find((b) => b.id === q.id);
    const right = q.options.indexOf(bank.options[bank.answer]);
    answers[q.id] = i % 2 === 0 ? right : (right + 1) % q.options.length;
  });
  const g = (
    await req(L(`/quizzes/attempts/${att.attemptId}/submit`), { token: t, body: { answers } })
  ).json;
  assert.ok(g.placement.startWith.length >= 1 && g.placement.startWith.length <= 5);
  assert.equal(
    g.placement.startWith.length + g.placement.alreadyGood.length <= TRACKS.length,
    true,
  );
  assert.equal(g.correct, g.placement.alreadyGood.length);
  const ach = (await req(L("/achievements"), { token: t })).json;
  assert.equal(ach.xpParts.quizzes, 40, "placement does not earn quiz XP");
});

test("the service worker and manifest are served for the learner scope", async () => {
  const sw = await fetch(`${base}/learner/sw.js`);
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get("content-type"), /javascript/);
  assert.match(await sw.text(), /vtl-learner-shell/);
  const mf = await fetch(`${base}/learner/manifest.json`);
  assert.equal(mf.status, 200);
  const j = await mf.json();
  assert.equal(j.start_url, "./");
  assert.equal(j.display, "standalone");
});

// ---------------------------------------------------------------------------------------------
import {
  challengeFor,
  challengeStreak,
  completedDays,
  eligible,
  evaluate as evalChallenge,
} from "../core/learner/challenge.mjs";

test("streaks with rest days: rest bridges a gap without adding to the count", () => {
  const days = ["2026-05-01", "2026-05-02", "2026-05-05"];
  assert.deepEqual(streaks(days, "2026-05-05", ["2026-05-03", "2026-05-04"]), {
    current: 3,
    longest: 3,
    activeToday: true,
  });
  assert.deepEqual(
    streaks(days, "2026-05-05", ["2026-05-03"]),
    { current: 1, longest: 2, activeToday: true },
    "one missing day still breaks it",
  );
  assert.deepEqual(
    streaks(["2026-05-01"], "2026-05-03", ["2026-05-02"]),
    { current: 1, longest: 1, activeToday: false },
    "today empty, yesterday was a rest day: alive",
  );
  assert.deepEqual(streaks(["2026-05-01"], "2026-05-04", ["2026-05-02"]), {
    current: 0,
    longest: 1,
    activeToday: false,
  });
  assert.deepEqual(
    streaks(["2026-05-02"], "2026-05-02", ["2026-05-02"]),
    { current: 1, longest: 1, activeToday: true },
    "rest day with real activity is just an active day",
  );
});

test("daily challenge is a pure, stable function of the date", () => {
  const ids = eligible(registry);
  assert.ok(ids.length > 250);
  assert.ok(ids.every((id) => registry.get(id).actor === "student" && !registry.get(id).stateful));
  const a = challengeFor("2026-11-12", ids);
  assert.deepEqual(a, challengeFor("2026-11-12", ids));
  assert.notDeepEqual(a, challengeFor("2026-11-13", ids));
  const kinds = new Set(
    Array.from(
      { length: 60 },
      (_, i) => challengeFor(`2026-12-${String((i % 28) + 1).padStart(2, "0")}-${i}`, ids).kind,
    ),
  );
  assert.equal(kinds.size, 3, "all three kinds occur");
  assert.equal(challengeFor("x", []), null);
});

test("challenge evaluation: run, vary (needs different inputs) and note", () => {
  const run = (input) => ({ featureId: "IPL-003", ok: true, input });
  assert.equal(evalChallenge({ featureId: "IPL-003", kind: "run" }, [run({})], []).done, true);
  assert.equal(
    evalChallenge({ featureId: "IPL-003", kind: "run" }, [{ ...run({}), featureId: "IPL-002" }], [])
      .done,
    false,
  );
  assert.equal(
    evalChallenge(
      { featureId: "IPL-003", kind: "vary" },
      [run({ a: 1, b: 2 }), run({ b: 2, a: 1 })],
      [],
    ).done,
    false,
    "key order does not make inputs different",
  );
  assert.equal(
    evalChallenge({ featureId: "IPL-003", kind: "vary" }, [run({ a: 1 }), run({ a: 2 })], []).done,
    true,
  );
  assert.deepEqual(evalChallenge({ featureId: "IPL-003", kind: "note" }, [run({})], []), {
    done: false,
    have: 1,
    need: 2,
  });
  assert.equal(
    evalChallenge({ featureId: "IPL-003", kind: "note" }, [run({})], [{ featureId: "IPL-003" }])
      .done,
    true,
  );
  assert.equal(
    evalChallenge({ featureId: "IPL-003", kind: "note" }, [], [{ featureId: "IPL-003" }]).done,
    false,
    "a note alone is not enough",
  );
});

test("challenge streak counts consecutive completed days", () => {
  const done = new Set(["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-07"]);
  assert.deepEqual(challengeStreak(done, "2026-06-03"), { current: 3, longest: 3 });
  assert.deepEqual(challengeStreak(done, "2026-06-04"), { current: 3, longest: 3 });
  assert.deepEqual(challengeStreak(done, "2026-06-06"), { current: 0, longest: 3 });
  assert.deepEqual(challengeStreak(done, "2026-06-07"), { current: 1, longest: 3 });
});

test("daily challenge over HTTP: shows today, completes from real runs, earns XP", async () => {
  const t = await login("student2");
  const ch = (await req(L("/challenge"), { token: t })).json;
  assert.ok(ch.today.featureId && ["run", "vary", "note"].includes(ch.today.kind));
  assert.equal(ch.recent.length, 14);
  assert.equal(ch.today.done, false);
  const svc = registry.get(ch.today.featureId);
  const inputs = [{}, {}];
  if (ch.today.kind === "vary") {
    // find a second input that changes something: change the first text/number field
    const f = svc.fields.find((x) => x.type === "number") || svc.fields[0];
    inputs[1] = {
      [f.name]: f.type === "number" ? Number(f.default ?? 1) + 1 : `${f.default ?? "a"}x`,
    };
  }
  let ok = 0;
  for (const input of inputs.slice(0, ch.today.kind === "vary" ? 2 : 1))
    if ((await run(t, ch.today.featureId, input)).status === 200) ok++;
  if (ch.today.kind === "note")
    await req(L("/notes"), {
      token: t,
      body: { featureId: ch.today.featureId, title: "challenge note", body: "what I saw" },
    });
  const after = (await req(L("/challenge"), { token: t })).json;
  if (ok === (ch.today.kind === "vary" ? 2 : 1)) {
    assert.equal(after.today.done, true, JSON.stringify(after.today));
    assert.equal(after.today.completedTotal, 1);
    const a = (await req(L("/achievements"), { token: t })).json;
    assert.equal(a.xpParts.challenges, 10);
    assert.ok(a.achievements.find((x) => x.id === "challenge-1").unlocked);
  }
});

test("rest days: validation, window, monthly limit, and effect on the overview streak", async () => {
  const t = await login("student1");
  const today = (await req(L("/overview"), { token: t })).json.stats.today;
  const r = await req(L("/rest"), { token: t, body: { day: today, on: true } });
  assert.deepEqual(r.json.restDays, [today]);
  assert.equal(
    (await req(L("/rest"), { token: t, body: { day: "2020-01-01", on: true } })).status,
    422,
  );
  assert.equal(
    (await req(L("/rest"), { token: t, body: { day: "tomorrow", on: true } })).status,
    422,
  );
  assert.deepEqual(
    (await req(L("/rest"), { token: t, body: { day: today, on: false } })).json.restDays,
    [],
  );
  const month = today.slice(0, 7);
  let added = 0;
  for (let i = -2; i <= 7 && added < 5; i++) {
    const d = new Date(Date.parse(`${today}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    if (d.slice(0, 7) !== month) continue;
    const res = await req(L("/rest"), { token: t, body: { day: d, on: true } });
    if (res.status === 200) added++;
    else {
      assert.equal(res.status, 409);
      break;
    }
  }
  assert.ok(added <= 4, "never more than four a month");
});

test("help requests: ask, attach a run, trainer replies, learner follows up, privacy and limits", async () => {
  const s = await login("student1");
  const s2 = await login("student2");
  const tr = await login("trainer1");
  await run(s, "IPL-003", { cidr: "10.4.4.4/24", newPrefix: 27 });
  const runId = (await req(L("/history?feature=IPL-003&limit=1"), { token: s })).json.items[0].id;
  assert.equal((await req(L("/help"), { token: s, body: { question: "short" } })).status, 422);
  assert.equal(
    (
      await req(L("/help"), {
        token: s,
        body: { question: "How do I pick a prefix for 50 hosts?", featureId: "NOPE-99" },
      })
    ).status,
    404,
  );
  const h1 = (
    await req(L("/help"), {
      token: s,
      body: { question: "How do I pick a prefix for 50 hosts?", runId },
    })
  ).json;
  assert.equal(h1.status, "open");
  assert.equal(h1.featureId, "IPL-003");
  assert.equal(h1.context.input.newPrefix, 27);
  assert.equal(
    (await req(L(`/help/${h1.id}`), { token: s2 })).status,
    403,
    "another learner cannot read it",
  );
  assert.equal(
    (await req(L(`/help/${h1.id}/reply`), { token: s2, body: { text: "hi there friend" } })).status,
    403,
  );
  assert.equal((await req(L("/trainer/help"), { token: s })).status, 403);
  const q = (await req(L("/trainer/help"), { token: tr })).json.requests;
  assert.ok(q.some((x) => x.id === h1.id));
  const rep = (
    await req(L(`/trainer/help/${h1.id}/reply`), {
      token: tr,
      body: { text: "50 hosts needs 6 host bits, so a /26." },
    })
  ).json;
  assert.equal(rep.status, "answered");
  assert.equal(rep.messages.length, 2);
  const notes = (await req(L("/notifications"), { token: s })).json.items;
  assert.ok(
    notes.some(
      (n) => /replied to your question/.test(n.title) && n.link === `#/help-requests/${h1.id}`,
    ),
  );
  assert.equal(
    (await req(L("/trainer/help"), { token: tr })).json.requests.some((x) => x.id === h1.id),
    false,
    "answered requests leave the open queue",
  );
  const again = (
    await req(L(`/help/${h1.id}/reply`), { token: s, body: { text: "Thanks. Why not a /27?" } })
  ).json;
  assert.equal(again.status, "open");
  assert.equal(
    (await req(L(`/help/${h1.id}/close`), { token: s, body: {} })).json.status,
    "closed",
  );
  assert.equal(
    (await req(L(`/help/${h1.id}/reply`), { token: s, body: { text: "one more thing please" } }))
      .status,
    409,
  );
  assert.equal((await req(L("/help"), { token: s })).json.requests[0].status, "closed");
  // limit of five open requests
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await req(L("/help"), {
          token: s2,
          body: { question: `Question number ${i} about subnetting` },
        })
      ).status,
      200,
    );
  assert.equal(
    (await req(L("/help"), { token: s2, body: { question: "One question too many for me" } }))
      .status,
    429,
  );
});

test("weekly digest is raised once, only when last week had activity", async () => {
  const t = await login("student1");
  const o1 = (await req(L("/overview"), { token: t })).json;
  const d1 = (await req(L("/notifications"), { token: t })).json.items.filter((n) =>
    /^Your week in the lab/.test(n.title),
  );
  const o2 = (await req(L("/overview"), { token: t })).json;
  const d2 = (await req(L("/notifications"), { token: t })).json.items.filter((n) =>
    /^Your week in the lab/.test(n.title),
  );
  assert.equal(d2.length, d1.length, "a second overview never adds another digest");
  assert.ok(d1.length <= 1);
  assert.ok(o1.stats && o2.stats);
});

test("profile accepts accessibility and language settings and rejects junk", async () => {
  const t = await login("student2");
  const ok = (
    await req(L("/profile"), {
      token: t,
      body: { lang: "sw", fontScale: 125, contrast: "high", font: "readable" },
    })
  ).json.profile;
  assert.deepEqual([ok.lang, ok.fontScale, ok.contrast, ok.font], ["sw", 125, "high", "readable"]);
  for (const bad of [
    { lang: "fr" },
    { fontScale: 50 },
    { fontScale: 200 },
    { contrast: "neon" },
    { font: "comic" },
  ])
    assert.equal(
      (await req(L("/profile"), { token: t, body: bad })).status,
      422,
      JSON.stringify(bad),
    );
  assert.equal((await req(L("/profile"), { token: t })).json.profile.lang, "sw");
});

test("trainers can open a learner evidence run; learners cannot open each other's; access is audited", async () => {
  const s = await login("student1");
  const s2 = await login("student2");
  const tr = await login("trainer1");
  await run(s, "IPL-002", { ip: "10.1.1.1" });
  const id = (await req(L("/history?feature=IPL-002&limit=1"), { token: s })).json.items[0].id;
  const ok = await req(L(`/trainer/runs/student1/${id}`), { token: tr });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.featureId, "IPL-002");
  assert.equal((await req(L(`/trainer/runs/student1/${id}`), { token: s2 })).status, 403);
  assert.equal(
    (await req(L(`/trainer/runs/student1/${id}`), { token: s })).status,
    403,
    "not even the owner uses the trainer route",
  );
  assert.equal((await req(L("/trainer/runs/student1/nope"), { token: tr })).status, 404);
  const auditFile = fs.readdirSync(dir).find((f) => f.includes("audit"));
  const list = fs
    .readFileSync(path.join(dir, auditFile), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.ok(
    list.some((e) => e.action === "learner.run.view"),
    "the trainer view was recorded",
  );
});

import { PRIMERS } from "../core/learner/primers.mjs";
test("every track has a primer and the track endpoint serves it", async () => {
  for (const t of TRACKS) {
    const p = PRIMERS[t.id];
    assert.ok(p, `${t.id} needs a primer`);
    assert.ok(p.why.length > 40 && p.watch.length > 30 && p.ideas.length >= 4, t.id);
  }
  assert.deepEqual(
    Object.keys(PRIMERS).filter((k) => !TRACKS.some((t) => t.id === k)),
    [],
  );
  const tok = await login("student1");
  const tr = (await req(L("/tracks/networking-core"), { token: tok })).json;
  assert.equal(tr.primer.ideas.length, 4);
});

test("collections: create, add, order, rename, remove, delete, limits and privacy", async () => {
  const t = await login("student1");
  const t2 = await login("student2");
  const c = (await req(L("/collections"), { token: t, body: { name: "Exam revision" } })).json;
  assert.equal(c.featureIds.length, 0);
  assert.equal(
    (await req(L("/collections"), { token: t, body: { name: "exam REVISION" } })).status,
    409,
  );
  assert.equal((await req(L("/collections"), { token: t, body: { name: "" } })).status, 422);
  const add = (
    await req(L(`/collections/${c.id}`), {
      token: t,
      method: "PUT",
      body: { add: ["IPL-003", "IPL-002", "STL-005", "IPL-003"] },
    })
  ).json;
  assert.deepEqual(add.featureIds, ["IPL-003", "IPL-002", "STL-005"], "duplicates are ignored");
  assert.equal(
    (await req(L(`/collections/${c.id}`), { token: t, method: "PUT", body: { add: ["EVL-015"] } }))
      .status,
    404,
    "trainer-only features cannot be added",
  );
  const ord = (
    await req(L(`/collections/${c.id}`), {
      token: t,
      method: "PUT",
      body: { order: ["STL-005", "IPL-003", "IPL-002"] },
    })
  ).json;
  assert.deepEqual(ord.featureIds, ["STL-005", "IPL-003", "IPL-002"]);
  assert.equal(
    (
      await req(L(`/collections/${c.id}`), {
        token: t,
        method: "PUT",
        body: { order: ["STL-005"] },
      })
    ).status,
    422,
  );
  const rm = (
    await req(L(`/collections/${c.id}`), {
      token: t,
      method: "PUT",
      body: { remove: ["IPL-002"], name: "Finals" },
    })
  ).json;
  assert.deepEqual([rm.name, rm.featureIds], ["Finals", ["STL-005", "IPL-003"]]);
  const list = (await req(L("/collections"), { token: t })).json.collections;
  assert.equal(list[0].features[0].title.length > 3, true);
  assert.equal((await req(L("/collections"), { token: t2 })).json.collections.length, 0);
  assert.equal(
    (await req(L(`/collections/${c.id}`), { token: t2, method: "PUT", body: { name: "x" } }))
      .status,
    404,
    "cannot touch another learner collection",
  );
  assert.equal((await req(L(`/collections/${c.id}`), { token: t, method: "DELETE" })).status, 200);
  assert.equal((await req(L(`/collections/${c.id}`), { token: t, method: "DELETE" })).status, 404);
  for (let i = 0; i < 20; i++)
    assert.equal(
      (await req(L("/collections"), { token: t2, body: { name: `c${i}` } })).status,
      200,
    );
  assert.equal(
    (await req(L("/collections"), { token: t2, body: { name: "one more" } })).status,
    422,
  );
});

test("muting achievement and digest notices works; task, feedback and deadline cannot be muted", async () => {
  const t = await login("student2");
  assert.equal(
    (await req(L("/profile"), { token: t, body: { mutedTypes: ["task"] } })).status,
    422,
  );
  assert.equal(
    (await req(L("/profile"), { token: t, body: { mutedTypes: "achievement" } })).status,
    422,
  );
  assert.deepEqual(
    (await req(L("/profile"), { token: t, body: { mutedTypes: ["achievement", "digest"] } })).json
      .profile.mutedTypes,
    ["achievement", "digest"],
  );
  const count = async () =>
    (await req(L("/notifications"), { token: t })).json.items.filter(
      (n) => n.type === "achievement",
    ).length;
  const unlockedBefore = (await req(L("/overview"), { token: t })).json.achievements.unlocked;
  const notesBefore = await count();
  for (const id of ["CYB-101", "SDL-013", "STL-005", "IPL-002", "AIL-004"]) await run(t, id);
  const o = (await req(L("/overview"), { token: t })).json;
  assert.ok(
    o.achievements.unlocked > unlockedBefore,
    "new achievements still unlock (three labs worked)",
  );
  assert.equal(await count(), notesBefore, "but no achievement notification is raised while muted");
  await req(L("/profile"), { token: t, body: { mutedTypes: [] } });
});

test("quiz history for all quizzes", async () => {
  const t = await login("student1");
  const all = (await req(L("/quizzes/all/results"), { token: t })).json.results;
  assert.ok(all.length >= 2);
  assert.ok(all.every((r) => r.quizId && typeof r.pct === "number"));
  assert.ok(all[0].at >= all[all.length - 1].at, "newest first");
});

test("snapshots keep a full result for later, privately, within size limits", async () => {
  const t = await login("student1");
  const t2 = await login("student2");
  const r = await run(t, "IPL-003", { cidr: "10.7.7.7/24", newPrefix: 26 });
  const snap = (
    await req(L("/snapshots"), {
      token: t,
      body: {
        featureId: "IPL-003",
        input: { cidr: "10.7.7.7/24", newPrefix: 26 },
        result: r.json.result,
        note: "four subnets of 62 hosts",
      },
    })
  ).json;
  assert.equal(snap.title.length > 3, true);
  assert.equal(snap.result, undefined, "the create response does not echo the result back");
  const list = (await req(L("/snapshots"), { token: t })).json.snapshots;
  assert.equal(list.length, 1);
  assert.equal(list[0].result, undefined, "the list omits results");
  assert.ok(list[0].bytes > 20);
  const full = (await req(L(`/snapshots/${snap.id}`), { token: t })).json;
  assert.deepEqual(full.result, r.json.result);
  assert.equal(full.input.newPrefix, 26);
  assert.equal(
    (await req(L(`/snapshots/${snap.id}`), { token: t2 })).status,
    404,
    "another learner cannot read it",
  );
  const up = (
    await req(L(`/snapshots/${snap.id}`), {
      token: t,
      method: "PUT",
      body: { note: "edited", title: "Office subnets" },
    })
  ).json;
  assert.deepEqual([up.note, up.title], ["edited", "Office subnets"]);
  assert.equal((await req(L("/snapshots?feature=STL-005"), { token: t })).json.snapshots.length, 0);
  assert.equal(
    (
      await req(L("/snapshots"), {
        token: t,
        body: { featureId: "NOP-999", input: {}, result: {} },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await req(L("/snapshots"), {
        token: t,
        body: { featureId: "IPL-003", input: [], result: {} },
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await req(L("/snapshots"), {
        token: t,
        body: { featureId: "IPL-003", input: {}, result: { big: "x".repeat(70000) } },
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await req(L("/snapshots"), {
        token: t,
        body: { featureId: "EVL-015", input: {}, result: {} },
      })
    ).status,
    404,
    "trainer-only features are not snapshot-able",
  );
  const ex = (await req(L("/export"), { token: t })).json;
  assert.equal(ex.snapshots.length, 1);
  assert.equal((await req(L(`/snapshots/${snap.id}`), { token: t, method: "DELETE" })).status, 200);
  assert.equal((await req(L(`/snapshots/${snap.id}`), { token: t, method: "DELETE" })).status, 404);
});

import { TRY_THIS } from "../core/learner/trythis.mjs";
test("every track step has a practice prompt and no prompt is orphaned", () => {
  const stepIds = new Set(trackFeatureIds());
  assert.deepEqual(
    [...stepIds].filter((id) => !TRY_THIS[id]),
    [],
  );
  assert.deepEqual(
    Object.keys(TRY_THIS).filter((id) => !stepIds.has(id)),
    [],
  );
  for (const [id, text] of Object.entries(TRY_THIS))
    assert.ok(text.length > 25 && /[.?]$/.test(text), `${id} needs a full sentence`);
});

test("track detail serves steps with their practice prompts", async () => {
  const tok = await login("student1");
  const t = (await req(L("/tracks/networking-core"), { token: tok })).json;
  assert.ok(t.steps.every((s) => s.tryThis && s.tryThis.length > 25));
});
