import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a45-ai-rules.js";
const d = (s: string) => new Date(s);
test("AI051/052 cost and budget levels", () => {
  assert.equal(r.estimateTokens(400), 100);
  assert.equal(r.costOf(1000, 1000, { inPer1k: 1, outPer1k: 2 }), 3);
  assert.equal(r.costOf(1000, 1000, null), null);
  const b = { monthlyTokens: 1000, monthlyCost: 10, alertPct: 80 };
  assert.equal(r.courseBudgetStatus({ tokens: 100, cost: 1 }, b).level, "ok");
  assert.equal(r.courseBudgetStatus({ tokens: 850, cost: 1 }, b).level, "warn");
  assert.equal(r.courseBudgetStatus({ tokens: 1000, cost: 1 }, b).level, "over");
  assert.equal(r.alertWanted("warn", []), "warn");
  assert.equal(r.alertWanted("warn", ["warn"]), null);
  assert.equal(r.alertWanted("ok", []), null);
  const t = r.totalsOf([
    {
      feature: "tutor",
      promptTokens: 10,
      responseTokens: 5,
      costEstimate: 1,
      createdAt: d("2027-01-01"),
    },
    {
      feature: "tutor",
      promptTokens: 20,
      responseTokens: 5,
      costEstimate: 2,
      createdAt: d("2027-01-02"),
    },
  ]);
  assert.equal(t.totalTokens, 40);
  assert.equal(t.calls, 2);
});
test("AI071 priority and shedding", () => {
  assert.ok(r.PRIORITY_RANK.critical < r.PRIORITY_RANK.low);
  assert.equal(r.shedDecision("critical", 10, 10).shed, false);
  assert.equal(r.shedDecision("low", 10, 10).shed, true);
  assert.ok(r.priorityOverrideProblem("urgent"));
  assert.equal(r.priorityOverrideProblem("high"), null);
});
test("AI072 cache keys and decisions", () => {
  const k = {
    feature: "semantic-search",
    modelId: "m",
    system: "s",
    messages: [{ role: "user", content: "hi" }],
  };
  assert.equal(r.cacheKeyOf(k), r.cacheKeyOf({ ...k }));
  assert.notEqual(r.cacheKeyOf(k), r.cacheKeyOf({ ...k, modelId: "n" }));
  const base = {
    feature: "semantic-search",
    allowed: ["semantic-search"],
    messageCount: 1,
    promptChars: 100,
    hasPii: false,
    duringAssessment: false,
    requested: true,
    personalised: false,
  };
  assert.equal(r.cacheDecision(base).cache, true);
  assert.equal(r.cacheDecision({ ...base, hasPii: true }).cache, false);
  assert.equal(r.cacheDecision({ ...base, personalised: true }).cache, false);
  assert.equal(r.cacheDecision({ ...base, duringAssessment: true }).cache, false);
  assert.equal(r.cacheDecision({ ...base, feature: "tutor" }).cache, false);
  assert.equal(r.cacheTtlSeconds("semantic-search"), 3600);
  assert.equal(r.storableResponse(""), false);
});
test("AI073 abuse verdicts and escalating blocks", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(r.blockMinutesFor), [0, 5, 15, 60, 240, 1440]);
  const calm = { safetyBlocks10m: 0, repeats5m: 0, promptChars: 100, calls1m: 1, strikes: 0 };
  assert.equal(r.abuseVerdict(calm).abusive, false);
  assert.equal(r.abuseVerdict({ ...calm, calls1m: 500 }).abusive, true);
  assert.equal(r.abuseVerdict({ ...calm, promptChars: 999_999 }).abusive, true);
  assert.equal(r.blockedNow(d("2027-01-02"), d("2027-01-01")), true);
  assert.equal(r.blockedNow(null, new Date()), false);
});
test("AI074 privacy redaction and block", () => {
  assert.equal(r.luhnValid("4111 1111 1111 1111"), true);
  assert.equal(r.luhnValid("4111 1111 1111 1112"), false);
  const red = r.redact("Mail me at ann@example.com or call 0712345678");
  assert.ok(red.total >= 1);
  assert.ok(!red.text.includes("ann@example.com"));
  assert.equal(r.privacyDecision("off", "ann@example.com").action, "pass");
  assert.equal(r.privacyDecision("redact", "ann@example.com").action, "redact");
  assert.equal(r.privacyDecision("block", "ann@example.com").action, "block");
  assert.equal(r.privacyDecision("block", "plain words").action, "pass");
});
test("AI075/076 assessment policy decisions", () => {
  const open = { mode: "open", allowedFeatures: [], windowStart: null, windowEnd: null },
    none = { mode: "none", allowedFeatures: [], windowStart: null, windowEnd: null };
  assert.equal(
    r.assessmentDecision({ policy: none, feature: "tutor", sitting: true, now: new Date() })
      .allowed,
    false,
  );
  assert.equal(
    r.assessmentDecision({ policy: open, feature: "tutor", sitting: true, now: new Date() })
      .allowed,
    true,
  );
  assert.equal(
    r.assessmentDecision({ policy: null, feature: "tutor", sitting: true, now: new Date() })
      .allowed,
    false,
  );
  assert.equal(
    r.assessmentDecision({ policy: null, feature: "tutor", sitting: false, now: new Date() })
      .allowed,
    true,
  );
  assert.ok(
    r.assessmentPolicyProblem({
      mode: "bogus",
      allowedFeatures: [],
      windowStart: null,
      windowEnd: null,
    }),
  );
  assert.equal(
    r.inWindow({ windowStart: d("2027-01-01"), windowEnd: d("2027-01-02") }, d("2027-01-03")),
    false,
  );
  assert.equal(
    r.stillSitting({
      startedAt: d("2027-01-01T08:00:00Z"),
      endedAt: null,
      durationMinutes: 60,
      now: d("2027-01-01T08:30:00Z"),
    }),
    true,
  );
  assert.equal(
    r.stillSitting({
      startedAt: d("2027-01-01T08:00:00Z"),
      endedAt: null,
      durationMinutes: 60,
      now: d("2027-01-01T12:00:00Z"),
    }),
    false,
  );
});
test("AI077 course switch", () => {
  assert.equal(
    r.availabilityDecision({
      courseSwitch: { enabled: false, allowedFeatures: [] },
      feature: "tutor",
    }).allowed,
    false,
  );
  assert.equal(
    r.availabilityDecision({
      courseSwitch: { enabled: true, allowedFeatures: ["tutor"] },
      feature: "tutor",
    }).allowed,
    true,
  );
  assert.equal(
    r.availabilityDecision({
      courseSwitch: { enabled: true, allowedFeatures: ["tutor"] },
      feature: "summary",
    }).allowed,
    false,
  );
  assert.ok(r.switchProblem({ enabled: true, allowedFeatures: ["x"], knownFeatures: ["tutor"] }));
});
test("AI078 disclosure", () => {
  assert.ok(r.withDisclosure("Hello", "AI tutor").endsWith("— AI tutor"));
  assert.equal(r.disclosureProblem({ contentType: "summary" }), null);
  assert.ok(r.disclosureProblem({ contentType: "bogus" }));
  assert.ok(r.disclosureLabel("tutor", "m1").length > 3);
});
test("AI080/081 decisions and versions", () => {
  const rows = [
    {
      stage: "privacy",
      decision: "redact",
      rule: "r2",
      createdAt: d("2027-01-01T00:00:02Z"),
      userId: "u",
      feature: "tutor",
    },
    {
      stage: "killswitch",
      decision: "allow",
      rule: "r1",
      createdAt: d("2027-01-01T00:00:01Z"),
      userId: "u",
      feature: "tutor",
    },
  ];
  assert.deepEqual(r.explainDecision(rows), ["killswitch: allow (r1)", "privacy: redact (r2)"]);
  assert.equal(r.decisionTotals(rows).length, 2);
  assert.deepEqual(r.versionChange("a", "b"), { changed: true, from: "a" });
  assert.equal(r.versionChange(null, "b").changed, false);
  assert.equal(r.modelIdProblem("claude-sonnet-5-5"), null);
  assert.ok(r.modelIdProblem("x y"));
});
test("AI082 evaluation scoring and running", async () => {
  const e = { mustInclude: ["paris"], mustNotInclude: ["london"], minChars: 5 };
  assert.equal(r.scoreAnswer(e, "It is Paris.").failures.length, 0);
  assert.ok(r.scoreAnswer(e, "London").failures.length >= 1);
  assert.ok(r.evalCaseProblem({ name: "", prompt: "", expect: {} }));
  const res = await r.runCases(
    [
      { name: "a", prompt: "capital of France?", expect: e },
      { name: "b", prompt: "x", expect: { mustInclude: ["zzz"] } },
    ],
    async (c) => ({ ok: true, text: c.name === "a" ? "Paris is it" : "nope" }),
  );
  const s = r.summariseRun(res);
  assert.equal(s.total, 2);
  assert.equal(s.passed, 1);
  assert.equal(s.failed, 1);
});
test("AI083 benchmark verdicts", () => {
  assert.equal(r.benchmarkVerdict({ avgScore: 0.9, p95LatencyMs: 100 }, null).verdict, "baseline");
  assert.equal(
    r.benchmarkVerdict({ avgScore: 0.9, p95LatencyMs: 100 }, { avgScore: 0.9, p95LatencyMs: 100 })
      .verdict,
    "same",
  );
  assert.equal(
    r.benchmarkVerdict({ avgScore: 0.6, p95LatencyMs: 100 }, { avgScore: 0.9, p95LatencyMs: 100 })
      .verdict,
    "worse",
  );
  assert.equal(
    r.benchmarkVerdict({ avgScore: 0.99, p95LatencyMs: 100 }, { avgScore: 0.8, p95LatencyMs: 100 })
      .verdict,
    "better",
  );
  assert.ok(r.benchmarkNameProblem("x"));
});
test("AI084 grounding score", () => {
  const src = [
    {
      id: "1",
      text: "Photosynthesis converts sunlight, water and carbon dioxide into glucose and oxygen inside chloroplasts.",
    },
  ];
  const good = r.groundingScore(
    "Photosynthesis converts sunlight water and carbon dioxide into glucose and oxygen.",
    src,
  );
  assert.equal(good.verdict, "grounded");
  const bad = r.groundingScore(
    "Mitochondria generate adenosine triphosphate through oxidative phosphorylation.",
    src,
  );
  assert.notEqual(bad.verdict, "grounded");
  assert.equal(r.groundingScore("Anything goes here today.", []).verdict, "no_sources");
});
test("AI085/087 health and latency", () => {
  assert.equal(r.percentile([1, 2, 3, 4, 100], 50), 3);
  assert.equal(
    r.healthOf({ calls: 0, failures: 0, p95Ms: 0 }).level ??
      r.healthOf({ calls: 0, failures: 0, p95Ms: 0 }),
    "idle",
  );
  assert.ok(r.latencyLimitProblem({ warnMs: 100, breachMs: 50 }));
  assert.equal(r.latencyLimitProblem(r.DEFAULT_LATENCY), null);
});
test("AI068 failover order demotes broken providers", () => {
  const o = r.failoverOrder(
    ["a", "b"],
    [
      { provider: "a", keyed: true, approved: true, circuit: "open" },
      { provider: "b", keyed: true, approved: true },
    ],
  );
  assert.equal(o.order[0], "b");
  assert.ok(o.demoted.includes("a"));
  assert.ok(r.failoverConfigProblem([], ["a"]));
  assert.ok(r.failoverConfigProblem(["a", "a"], ["a"]));
});
test("AI091-094 context, resources, tools, access", () => {
  assert.equal(r.contextDecision({ courseId: "c", canOpen: false }).allowed, false);
  assert.equal(r.contextDecision({ courseId: "c", canOpen: true }).allowed, true);
  const rules = [{ kind: "grades", role: "STUDENT", allowed: false }];
  assert.equal(r.resourceDecision(rules, "grades", "STUDENT").allowed, false);
  assert.equal(r.resourceDecision(rules, "course_content", "STUDENT").allowed, true);
  assert.equal(
    r.resourceFilter(rules, "STUDENT", [
      { kind: "grades", id: "1" },
      { kind: "library", id: "2" },
    ]).allowed.length,
    1,
  );
  const grant = {
    enabled: true,
    requiresApproval: false,
    argRules: { n: { type: "number" as const, max: 5, required: true } },
  };
  assert.equal(r.toolDecision(grant, { n: 3 }).decision, "allow");
  assert.equal(r.toolDecision(grant, { n: 9 }).decision, "deny");
  assert.equal(r.toolDecision(null, {}).decision, "deny");
  assert.equal(
    r.toolDecision({ ...grant, requiresApproval: true }, { n: 1 }).decision,
    "needs_approval",
  );
  assert.ok(r.toolGrantProblem({ tool: "Bad Name", role: "STUDENT", argRules: {} }));
  assert.ok(r.dataAccessProblem({ resourceKind: "x", purpose: "ok purpose here" }));
  assert.equal(
    r.accessSummary([
      { userId: "u", subjectUserId: "s", resourceKind: "grades" },
      { userId: "u", subjectUserId: null, resourceKind: "library" },
    ]).sensitive,
    1,
  );
});
test("AI099 export pseudonyms and filters", () => {
  assert.equal(r.userRef("u1", "salt"), r.userRef("u1", "salt"));
  assert.notEqual(r.userRef("u1", "salt"), r.userRef("u2", "salt"));
  assert.ok(r.exportFilterProblem({ from: d("2027-02-01"), to: d("2027-01-01") }));
  assert.equal(r.exportFilterProblem({}), null);
});
test("AI100 kill switch decisions", () => {
  const sw = [{ scope: "feature", target: "tutor", engaged: true }];
  assert.equal(r.killDecision(sw, { feature: "tutor" }).blocked, true);
  assert.equal(r.killDecision(sw, { feature: "summary" }).blocked, false);
  assert.equal(
    r.killDecision([{ scope: "all", target: "", engaged: true }], { feature: "x" }).blocked,
    true,
  );
  assert.ok(r.killProblem({ scope: "bogus", target: "", reason: "because" }));
  assert.equal(r.autoTripAdvice({ calls: 100, failures: 95, safetyBlocks: 0 }).trip, true);
  assert.equal(r.autoTripAdvice({ calls: 5, failures: 5, safetyBlocks: 0 }).trip, false);
});
