import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a38-lms-rules.ts";
const now = new Date("2027-03-10T12:00:00Z");
test("LMS029 versionGap and dependency parsing", () => {
  assert.equal(R.versionGap("4.17.1", "4.18.0"), "minor");
  assert.equal(R.versionGap("^4.17.1", "5.0.0"), "major");
  assert.equal(R.versionGap("4.17.1", "4.17.3"), "patch");
  assert.equal(R.versionGap("4.17.1", "4.17.1"), "current");
  assert.equal(R.versionGap("x", "1.0.0"), "unknown");
  assert.equal(R.versionGap("1.0.0", null), "unknown");
  assert.deepEqual(
    R.readDependencies({ dependencies: { a: "^1.2.3" }, devDependencies: { b: "~2.0.0" } }),
    [
      { name: "a", kind: "runtime", current: "1.2.3" },
      { name: "b", kind: "dev", current: "2.0.0" },
    ],
  );
});
test("LMS030 changes are described, secrets are hidden", () => {
  assert.equal(R.changed({ a: 1 }, { a: 1 }), false);
  assert.equal(R.changed(null, undefined), false);
  assert.equal(R.changed(1, 2), true);
  assert.equal(
    R.describeChange("sec37.apiToken", "old", "new"),
    'sec37.apiToken: "[hidden]" → "[hidden]"',
  );
  assert.equal(R.describeChange("lms.timeZone", "A", "B"), 'lms.timeZone: "A" → "B"');
  assert.match(R.describeChange("k", undefined, 5), /set to 5/);
  assert.match(R.describeChange("k", 5, null), /cleared/);
});
test("LMS026 flag rollout is stable and respects roles/users", () => {
  assert.equal(R.bucketOf("f", "u1"), R.bucketOf("f", "u1"));
  assert.ok(R.bucketOf("f", "u1") < 100);
  const f = { enabled: true, percent: 50, roles: ["TRAINER"], userIds: ["vip"] };
  assert.equal(R.flagDecision(f, "f", { id: "vip", role: "STUDENT" }), true);
  assert.equal(R.flagDecision(f, "f", { id: "x", role: "TRAINER" }), true);
  let on = 0;
  for (let i = 0; i < 1000; i++)
    if (R.flagDecision({ ...f, roles: [], userIds: [] }, "f", { id: `u${i}`, role: "STUDENT" }))
      on++;
  assert.ok(on > 400 && on < 600, `about half, got ${on}`);
  assert.equal(
    R.flagDecision({ ...f, enabled: false }, "f", { id: "vip", role: "STUDENT" }),
    false,
  );
  assert.equal(R.flagDecision(null, "f", null), false);
  assert.equal(
    R.flagDecision({ enabled: true, percent: 100, roles: [], userIds: [] }, "f", null),
    true,
  );
  assert.equal(
    R.flagDecision({ enabled: true, percent: 50, roles: [], userIds: [] }, "f", null),
    false,
  );
  assert.match(R.flagProblem("Bad Key", 5)!, /Flag keys/);
  assert.match(R.flagProblem("good.key", 101)!, /percent/);
  assert.equal(R.flagProblem("good.key", 10), null);
});
test("LMS039 maintenance blocks everyone except admins, allowed roles and health", () => {
  const w = {
    startsAt: new Date("2027-03-10T11:00:00Z"),
    endsAt: new Date("2027-03-10T14:00:00Z"),
    active: true,
    message: "Back at 17:00",
    allowRoles: ["REGISTRAR"],
  };
  const d = R.maintenanceDecision(w, now, { role: "STUDENT" }, "/api/courses");
  assert.equal(d.blocked, true);
  assert.equal(d.retryAfterSeconds, 7200);
  assert.equal(d.message, "Back at 17:00");
  assert.equal(
    R.maintenanceDecision(w, now, { role: "SUPER_ADMIN" }, "/api/courses").blocked,
    false,
  );
  assert.equal(R.maintenanceDecision(w, now, { role: "REGISTRAR" }, "/api/courses").blocked, false);
  assert.equal(R.maintenanceDecision(w, now, null, "/api/health").blocked, false);
  assert.equal(R.maintenanceDecision(w, now, null, "/api/auth/login").blocked, false);
  assert.equal(
    R.maintenanceDecision(w, new Date("2027-03-10T15:00:00Z"), null, "/api/x").blocked,
    false,
  );
  assert.equal(R.maintenanceDecision({ ...w, active: false }, now, null, "/api/x").blocked, false);
  assert.equal(R.maintenanceDecision(null, now, null, "/api/x").blocked, false);
  assert.match(R.windowProblem(now, now, "hello there")!, /end after/);
  assert.match(
    R.windowProblem(now, new Date(now.getTime() + 80 * 3_600_000), "hello there")!,
    /72 hours/,
  );
  assert.match(R.windowProblem(now, new Date(now.getTime() + 3_600_000), "x")!, /message/);
  assert.equal(R.windowProblem(now, new Date(now.getTime() + 3_600_000), "Back soon"), null);
});
test("LMS036 time zones: parts, offsets, scheduling across zones", () => {
  assert.equal(R.zonedParts(new Date("2027-03-10T21:30:00Z"), "Africa/Nairobi").hour, 0);
  assert.equal(R.zonedParts(new Date("2027-03-10T21:30:00Z"), "Africa/Nairobi").day, 11);
  assert.equal(R.offsetMinutes(now, "Africa/Nairobi"), 180);
  assert.equal(R.offsetMinutes(now, "UTC"), 0);
  assert.equal(
    R.utcFromLocal(2027, 3, 10, 14, 0, "Africa/Nairobi").toISOString(),
    "2027-03-10T11:00:00.000Z",
  );
  assert.equal(
    R.utcFromLocal(2027, 7, 1, 9, 0, "America/New_York").toISOString(),
    "2027-07-01T13:00:00.000Z",
  );
  assert.equal(
    R.utcFromLocal(2027, 1, 1, 9, 0, "America/New_York").toISOString(),
    "2027-01-01T14:00:00.000Z",
  );
  assert.equal(R.validZone("Africa/Nairobi"), true);
  assert.equal(R.validZone("Mars/Base"), false);
  assert.equal(R.inHours(new Date("2027-03-10T20:00:00Z"), "Africa/Nairobi", 22, 6), true);
  assert.equal(R.inHours(new Date("2027-03-10T09:00:00Z"), "Africa/Nairobi", 22, 6), false);
});
test("LMS037 formats: numbers, money, dates, validation", () => {
  const f = {
    dateFormat: "dd/MM/yyyy",
    timeFormat: "24h",
    currency: "KES",
    currencyDisplay: "symbol",
    decimalSeparator: ".",
    thousandSeparator: ",",
  };
  assert.equal(R.formatNumber(1234567.891, f, 2), "1,234,567.89");
  assert.equal(R.formatNumber(-1500, f), "-1,500");
  assert.equal(R.formatNumber(NaN, f), "");
  assert.equal(
    R.formatNumber(1234.5, { decimalSeparator: ",", thousandSeparator: "." }, 1),
    "1.234,5",
  );
  assert.equal(R.formatMoney(35000, f), "KES 35,000.00");
  const d = new Date("2027-01-09T14:05:00Z");
  assert.equal(R.formatDate(d, f, "Africa/Nairobi"), "09/01/2027");
  assert.equal(R.formatDate(d, f, "Africa/Nairobi", true), "09/01/2027 17:05");
  assert.equal(
    R.formatDate(d, { ...f, dateFormat: "yyyy-MM-dd", timeFormat: "12h" }, "UTC", true),
    "2027-01-09 2:05 pm",
  );
  assert.equal(R.formatDate(d, { ...f, dateFormat: "d MMM yyyy" }, "UTC"), "9 Jan 2027");
  assert.equal(
    R.localeProblem({
      code: "sw",
      currency: "KES",
      dateFormat: "dd/MM/yyyy",
      decimalSeparator: ".",
      thousandSeparator: ",",
      timeFormat: "24h",
    }),
    null,
  );
  assert.match(
    R.localeProblem({
      code: "SWAHILI",
      currency: "KES",
      dateFormat: "dd/MM/yyyy",
      decimalSeparator: ".",
      thousandSeparator: ",",
      timeFormat: "24h",
    })!,
    /codes/,
  );
  assert.match(
    R.localeProblem({
      code: "en",
      currency: "KES",
      dateFormat: "dd/MM/yyyy",
      decimalSeparator: ",",
      thousandSeparator: ",",
      timeFormat: "24h",
    })!,
    /differ/,
  );
  assert.match(
    R.localeProblem({
      code: "en",
      currency: "ksh",
      dateFormat: "dd/MM/yyyy",
      decimalSeparator: ".",
      thousandSeparator: ",",
      timeFormat: "24h",
    })!,
    /Currency/,
  );
});
test("LMS038 terminology tokens", () => {
  const m = { unit: { label: "Subject", plural: "Subjects" } };
  assert.equal(
    R.applyTerms("Pick a {term:unit} or two {term:unit|plural}; {term:lesson}", m),
    "Pick a Subject or two Subjects; lesson",
  );
  assert.equal(R.termLabel(m, "unit", "unit", true), "Subjects");
  assert.ok(R.TERM_KEYS.includes("programme"));
});
test("LMS032 list queries are clamped and sort-whitelisted", () => {
  const o = {
    sortable: ["name", "createdAt"],
    defaultSort: "-createdAt",
    maxPage: 100,
    defaultPage: 25,
  };
  assert.deepEqual(R.listQuery({}, o), {
    page: 1,
    size: 25,
    skip: 0,
    sortField: "createdAt",
    direction: "desc",
    search: "",
  });
  const q = R.listQuery({ page: "3", size: "500", sort: "name", q: "  hello " }, o);
  assert.equal(q.size, 100);
  assert.equal(q.skip, 200);
  assert.equal(q.sortField, "name");
  assert.equal(q.direction, "asc");
  assert.equal(q.search, "hello");
  assert.equal(R.listQuery({ sort: "-password" }, o).sortField, "createdAt");
  assert.equal(R.listQuery({ page: "-4", size: "abc" }, o).page, 1);
});
test("LMS022 percentiles and route keys", () => {
  const h = new Array(R.BUCKETS.length + 1).fill(0);
  h[0] = 90;
  h[4] = 8;
  h[7] = 2;
  assert.equal(R.percentile(h, 0.5), 10);
  assert.equal(R.percentile(h, 0.95), 250);
  assert.equal(R.percentile(h, 0.99), 2500);
  assert.equal(R.percentile(new Array(10).fill(0), 0.5), 0);
  assert.equal(R.bucketIndex(5), 0);
  assert.equal(R.bucketIndex(30), 2);
  assert.equal(R.bucketIndex(99999), R.BUCKETS.length);
  assert.equal(R.routeKey("GET", "/api/students/123/grades?x=1"), "GET /api/students/:id/grades");
  assert.equal(R.slow(100, 900), true);
  assert.equal(R.slow(100, 300), false);
});
test("LMS016 cache freshness", () => {
  assert.equal(R.fresh(1000, 500, 1400), true);
  assert.equal(R.fresh(1000, 500, 1500), false);
  assert.equal(R.hitRate(3, 1), 75);
  assert.equal(R.hitRate(0, 0), 0);
});
test("LMS024/025 backup health and DR plan checks", () => {
  const runs = [
    {
      status: "success",
      startedAt: new Date("2027-03-10T01:00:00Z"),
      finishedAt: new Date("2027-03-10T01:20:00Z"),
    },
    { status: "failed", startedAt: new Date("2027-03-09T01:00:00Z"), finishedAt: null },
  ];
  const h = R.backupHealth(runs, 1440, now);
  assert.equal(h.ageMinutes, 640);
  assert.equal(h.withinRpo, true);
  assert.equal(h.failedLast7d, 1);
  assert.equal(R.backupHealth(runs, 60, now).withinRpo, false);
  assert.equal(R.backupHealth([], 60, now).lastSuccessAt, null);
  const steps = R.DR_STEPS_REQUIRED.map((k) => ({
    key: k,
    owner: "ICT",
    instruction: "Do the documented thing.",
  }));
  assert.deepEqual(R.drPlanProblems({ rtoMinutes: 240, rpoMinutes: 60, steps }), []);
  assert.match(R.drPlanProblems({ rtoMinutes: 0, rpoMinutes: 60, steps }).join(), /RTO/);
  assert.match(
    R.drPlanProblems({ rtoMinutes: 10, rpoMinutes: 1, steps: steps.slice(1) }).join(),
    /Missing step: declare/,
  );
  assert.match(
    R.drPlanProblems({ rtoMinutes: 10, rpoMinutes: 1, steps: [...steps, steps[0]] }).join(),
    /unique/,
  );
  assert.equal(R.restoreTestOverdue(null, now), true);
  assert.equal(R.restoreTestOverdue(new Date("2027-01-01T00:00:00Z"), now), false);
  assert.equal(R.restoreTestOverdue(new Date("2026-01-01T00:00:00Z"), now), true);
});
test("LMS013 API versions", () => {
  assert.deepEqual(R.apiVersionOf("/api/v1/students"), { version: "v1", rest: "/api/students" });
  assert.deepEqual(R.apiVersionOf("/api/v2"), { version: "v2", rest: "/api" });
  assert.equal(R.apiVersionOf("/api/students").version, null);
  assert.equal(R.apiVersionOf("/api/integration/v1/x").version, null);
  assert.equal(R.sunsetHeader(new Date("2027-12-31T00:00:00Z")), "Fri, 31 Dec 2027 00:00:00 GMT");
});
test("LMS027 learning policy validation and defaults", () => {
  assert.equal(R.policyProblem("quiz.maxAttempts", 3), null);
  assert.match(R.policyProblem("quiz.maxAttempts", 99)!, /range/);
  assert.match(R.policyProblem("pass.markPercent", 101)!, /range/);
  assert.match(R.policyProblem("reading.progressive", 1)!, /on or off/);
  assert.match(R.policyProblem("nope", 1)!, /Unknown/);
  assert.match(R.policyProblem("late.penaltyPercent", 1.5)!, /whole/);
  assert.equal(R.policyValue({}, "pass.markPercent"), 40);
  assert.equal(R.policyValue({ "pass.markPercent": 55 }, "pass.markPercent"), 55);
  assert.equal(R.policyValue({ "pass.markPercent": 555 }, "pass.markPercent"), 40);
  assert.equal(R.policyValue({}, "quiz.maxAttempts"), 1);
});
test("LMS005 continuous 8-week terms", () => {
  const anchor = new Date("2027-01-04T00:00:00Z");
  const a = R.termContext(anchor, new Date("2027-01-04T00:00:00Z"));
  assert.equal(a.termNumber, 1);
  assert.equal(a.weekOfTerm, 1);
  assert.equal(a.academicYear, "2027/28");
  const b = R.termContext(anchor, new Date("2027-03-01T00:00:00Z"));
  assert.equal(b.termNumber, 2);
  assert.equal(b.weekOfTerm, 1);
  assert.equal(b.startsOn.toISOString().slice(0, 10), "2027-03-01");
  assert.equal(b.endsOn.toISOString().slice(0, 10), "2027-04-25");
  assert.equal(R.termContext(anchor, new Date("2027-02-28T00:00:00Z")).weekOfTerm, 8);
  const c = R.termContext(anchor, new Date("2027-10-11T00:00:00Z"));
  assert.equal(c.termNumber, 6);
  const d = R.termContext(anchor, new Date("2027-12-30T00:00:00Z"));
  assert.equal(d.termNumber, 1);
  assert.equal(d.academicYear, "2028/29");
  assert.equal(R.termContext(anchor, new Date("2026-12-01T00:00:00Z")).upcoming, true);
});
test("LMS007 hierarchy checks", () => {
  assert.deepEqual(
    R.hierarchyProblems([
      { id: "m", title: "M1", order: 1, lessons: [{ id: "l", title: "L1", order: 1, blocks: 2 }] },
    ]),
    [],
  );
  const p = R.hierarchyProblems([
    { id: "a", title: "A", order: 1, lessons: [] },
    {
      id: "b",
      title: "B",
      order: 1,
      lessons: [
        { id: "x", title: "X", order: 1, blocks: 0 },
        { id: "y", title: "Y", order: 1, blocks: 1 },
      ],
    },
  ]).join(" | ");
  assert.match(p, /share position 1/);
  assert.match(p, /no lessons/);
  assert.match(p, /no topics/);
  assert.match(p, /two lessons share/);
});
test("LMS004 campus and LMS035 locale negotiation", () => {
  assert.equal(R.campusProblem("NKU", "Nakuru Main", "Africa/Nairobi"), null);
  assert.match(R.campusProblem("n", "Nakuru", "Africa/Nairobi")!, /Campus codes/);
  assert.match(R.campusProblem("NKU", "N", "Africa/Nairobi")!, /name/);
  assert.match(R.campusProblem("NKU", "Nakuru", "Nowhere/Land")!, /time zone/);
  assert.equal(R.negotiateLocale("sw-KE,sw;q=0.9,en;q=0.5", ["en", "sw"], "en"), "sw");
  assert.equal(R.negotiateLocale("fr", ["en", "sw"], "en"), "en");
  assert.equal(R.negotiateLocale(undefined, ["en"], "en"), "en");
  assert.equal(R.negotiateLocale("en;q=0.2,sw;q=0.8", ["en", "sw"], "en"), "sw");
});
