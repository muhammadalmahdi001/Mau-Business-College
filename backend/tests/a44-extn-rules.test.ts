import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/lib/a44-extn-rules.js";
const good: E.Manifest = {
  key: "demo-ext",
  name: "Demo extension",
  version: "1.0.0",
  description: "Shows a widget on the dashboard.",
  author: "MEASUR",
  hooks: ["dashboard.widget"],
  permissions: ["read:courses"],
  config: {
    limit: { type: "number", label: "Limit", min: 1, max: 10, default: 5 },
    apiKey: { type: "string", label: "Key", secret: true },
    mode: { type: "choice", label: "Mode", options: ["a", "b"] },
  },
};
test("EXTN001 manifest", () => {
  assert.deepEqual(E.manifestProblems(good), []);
  assert.ok(E.manifestProblems({ ...good, key: "X" }).length);
  assert.ok(E.manifestProblems({ ...good, version: "1.0" }).length);
  assert.ok(E.manifestProblems({ ...good, hooks: [] }).length);
  assert.ok(E.manifestProblems({ ...good, hooks: ["nope"] }).length);
  assert.ok(
    E.manifestProblems({ ...good, permissions: [] }).some((p) => /needs the read:courses/.test(p)),
  );
  assert.ok(
    E.manifestProblems({ ...good, permissions: ["read:courses", "call:external"] }).some((p) =>
      /network/.test(p),
    ),
  );
  assert.ok(
    E.manifestProblems({
      ...good,
      permissions: ["read:courses", "call:external"],
      network: ["http://x.com"],
    }).length,
  );
  assert.ok(E.manifestProblems({ ...good, config: { x: { type: "choice", label: "X" } } }).length);
  assert.equal(E.manifestHash(good), E.manifestHash({ ...good }));
  assert.notEqual(E.manifestHash(good), E.manifestHash({ ...good, version: "1.0.1" }));
});
test("EXTN002 permissions", () => {
  assert.equal(E.permissionRisk(["read:courses"]).level, "low");
  assert.equal(E.permissionRisk(["write:grades"]).level, "medium");
  assert.equal(E.permissionRisk(["write:grades", "manage:users", "call:external"]).level, "high");
  assert.deepEqual(E.permissionGrant(["a", "b"], ["b", "c"]), {
    missing: ["a"],
    extra: ["c"],
    ok: false,
  });
  assert.equal(E.mayUseHook("grade.release", ["write:grades"]), true);
  assert.equal(E.mayUseHook("grade.release", ["read:grades"]), false);
  assert.equal(E.mayUseHook("unknown", ["read:courses"]), false);
});
test("EXTN003 config", () => {
  const s = good.config!;
  const ok = E.configCheck(s, { limit: "7", mode: "a", apiKey: "k" });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.values.limit, 7);
  assert.equal(E.configCheck(s, {}).values.limit, 5);
  assert.ok(E.configCheck(s, { limit: 99 }).problems[0].includes("at most 10"));
  assert.ok(E.configCheck(s, { mode: "z" }).problems.length);
  assert.ok(E.configCheck(s, { nope: 1 }).problems.some((p) => /Unknown/.test(p)));
  assert.equal(
    E.configCheck({ r: { type: "string", label: "R", required: true } }, {}).problems.length,
    1,
  );
  assert.equal(E.maskConfig(s, { apiKey: "secret", limit: 3 }).apiKey, "••••••");
  assert.equal(E.maskConfig(s, { limit: 3 }).limit, 3);
});
test("EXTN004 compatibility", () => {
  assert.equal(E.satisfies(">=1.0.0 <2.0.0", "1.44.0"), true);
  assert.equal(E.satisfies(">=2.0.0", "1.44.0"), false);
  assert.equal(E.satisfies("^1.40.0", "1.44.0"), true);
  assert.equal(E.satisfies("^2.0.0", "1.44.0"), false);
  assert.equal(E.satisfies("~1.44.0", "1.44.9"), true);
  assert.equal(E.satisfies("~1.43.0", "1.44.0"), false);
  assert.equal(E.satisfies("=1.44.0", "1.44.0"), true);
  assert.equal(E.rangeValid("garbage"), false);
  assert.equal(E.compatibility({ ...good, requires: { platform: ">=9.0.0" } }).compatible, false);
  assert.equal(E.compatibility(good).compatible, true);
  assert.equal(E.upgradeKind("1.0.0", "2.0.0"), "major");
  assert.equal(E.upgradeKind("1.0.0", "1.1.0"), "minor");
  assert.equal(E.upgradeKind("1.0.0", "1.0.1"), "patch");
  assert.equal(E.upgradeKind("1.0.1", "1.0.0"), "downgrade");
  assert.equal(E.upgradeKind("1.0.0", "1.0.0"), "none");
});
test("EXTN005 security review", () => {
  assert.equal(E.securityReview(good).verdict, "approve");
  const risky = {
    ...good,
    permissions: ["read:courses", "write:grades", "call:external"],
    network: ["https://a.com"],
    hooks: ["dashboard.widget", "grade.release"],
  };
  assert.equal(E.securityReview(risky).verdict, "review");
  const blocked = {
    ...good,
    permissions: ["read:courses", "manage:users", "call:external"],
    network: ["https://a.com"],
  };
  assert.equal(E.securityReview(blocked).verdict, "reject");
  assert.ok(E.securityReview({ ...good, author: undefined }).score < E.securityReview(good).score);
});
test("EXTN006/007 lifecycle", () => {
  assert.equal(E.mayMove("registered", "reviewed"), true);
  assert.equal(E.mayMove("registered", "installed"), false);
  assert.equal(E.mayMove("removed", "installed"), false);
  assert.equal(E.mayMove("disabled", "installed"), true);
  assert.equal(
    E.approvalDecision(
      { status: "registered", reviewVerdict: null, createdById: "a" },
      "b",
      "ICT_ADMIN",
    ).ok,
    false,
  );
  assert.equal(
    E.approvalDecision(
      { status: "reviewed", reviewVerdict: "reject", createdById: "a" },
      "b",
      "ICT_ADMIN",
    ).ok,
    false,
  );
  assert.equal(
    E.approvalDecision(
      { status: "reviewed", reviewVerdict: "approve", createdById: "a" },
      "a",
      "ICT_ADMIN",
    ).ok,
    false,
  );
  assert.equal(
    E.approvalDecision(
      { status: "reviewed", reviewVerdict: "approve", createdById: "a" },
      "a",
      "SUPER_ADMIN",
    ).ok,
    true,
  );
  assert.equal(
    E.approvalDecision(
      { status: "reviewed", reviewVerdict: "review", createdById: "a" },
      "b",
      "ICT_ADMIN",
    ).ok,
    true,
  );
  const p = E.removalPlan("x", ["y"], 3);
  assert.equal(p.blocked, true);
  assert.ok(p.steps.some((s) => /3 configuration/.test(s)));
  assert.equal(E.removalPlan("x", [], 0).blocked, false);
});
test("EXTN008 integrations", () => {
  const ok = {
    key: "sis-main",
    kind: "sis",
    name: "SIS",
    endpoint: "https://sis.example.org/api",
    authMode: "oauth2",
  };
  assert.deepEqual(E.integrationProblems(ok), []);
  assert.ok(E.integrationProblems({ ...ok, endpoint: "http://x.org" }).length);
  assert.ok(E.integrationProblems({ ...ok, endpoint: "https://192.168.1.5/x" }).length);
  assert.ok(E.integrationProblems({ ...ok, endpoint: "https://localhost/x" }).length);
  assert.ok(E.integrationProblems({ ...ok, endpoint: undefined }).length);
  assert.ok(E.integrationProblems({ ...ok, kind: "nope" }).length);
  assert.equal(
    E.integrationHealth({ status: "active", lastCheckAt: null, lastCheckOk: null }),
    "never checked",
  );
  assert.equal(
    E.integrationHealth({ status: "active", lastCheckAt: new Date(), lastCheckOk: false }),
    "failing",
  );
  assert.equal(
    E.integrationHealth({ status: "active", lastCheckAt: new Date(), lastCheckOk: true }),
    "healthy",
  );
  assert.equal(
    E.integrationHealth({
      status: "active",
      lastCheckAt: new Date(Date.now() - 9 * 86_400_000),
      lastCheckOk: true,
    }),
    "stale check",
  );
  assert.equal(
    E.integrationHealth({ status: "paused", lastCheckAt: null, lastCheckOk: null }),
    "paused",
  );
});
test("EXTN009 activity types", () => {
  const f: E.ActField[] = [
    { key: "site", label: "Site", type: "text", required: true },
    { key: "score", label: "Score", type: "number" },
    { key: "kind", label: "Kind", type: "choice", options: ["a", "b"] },
  ];
  assert.deepEqual(
    E.activityTypeProblems({
      key: "field_visit",
      label: "Field visit",
      fields: f,
      scoring: "manual",
    }),
    [],
  );
  assert.ok(
    E.activityTypeProblems({ key: "X", label: "x", fields: [], scoring: "bad" }).length >= 3,
  );
  assert.ok(
    E.activityTypeProblems({
      key: "abc",
      label: "Abc",
      fields: [{ key: "t", label: "T", type: "text" }],
      scoring: "auto",
    }).some((p) => /Automatic/.test(p)),
  );
  assert.deepEqual(E.validateActivityData(f, { site: "Nairobi", score: "5", kind: "a" }), []);
  assert.equal(E.validateActivityData(f, {}).length, 1);
  assert.equal(
    E.validateActivityData(f, { site: "x", score: "abc", kind: "z", extra: 1 }).length,
    3,
  );
});
test("EXTN010 report definitions", () => {
  assert.deepEqual(
    E.reportDefProblems({
      name: "Active",
      entity: "students",
      columns: ["regNo"],
      filters: [{ field: "status", op: "eq", value: "ACTIVE" }],
    }),
    [],
  );
  assert.ok(E.reportDefProblems({ name: "x", entity: "nope", columns: [], filters: [] }).length);
  assert.ok(
    E.reportDefProblems({ name: "Active", entity: "students", columns: ["password"], filters: [] })
      .length,
  );
  assert.ok(
    E.reportDefProblems({
      name: "Active",
      entity: "students",
      columns: ["regNo"],
      filters: [{ field: "regNo", op: "drop" as never, value: 1 }],
    }).length,
  );
  const rows = [
    { a: 1, b: "Zed" },
    { a: 5, b: "amy" },
    { a: 3, b: "Bob" },
  ];
  assert.equal(E.applyFilters(rows, [{ field: "a", op: "gte", value: 3 }]).length, 2);
  assert.equal(E.applyFilters(rows, [{ field: "b", op: "contains", value: "AM" }]).length, 1);
  assert.equal(E.applyFilters(rows, [{ field: "a", op: "in", value: [1, 3] }]).length, 2);
  assert.deepEqual(
    E.sortRows(rows, "a", "desc").map((r) => r.a),
    [5, 3, 1],
  );
  assert.deepEqual(E.project(rows, ["b"])[0], { b: "Zed" });
});
test("EXTN011/012 templates", () => {
  const ct = {
    modules: [{ title: "M1", lessons: [{ title: "L1" }] }],
    assessments: [
      { title: "CAT", kind: "cat", weight: 30 },
      { title: "Exam", kind: "exam", weight: 70 },
    ],
  };
  assert.deepEqual(E.courseTemplateProblems(ct), []);
  assert.ok(E.courseTemplateProblems({ modules: [] }).length);
  assert.ok(
    E.courseTemplateProblems({ ...ct, assessments: [{ title: "x", kind: "k", weight: 50 }] }).some(
      (p) => /add up to 100/.test(p),
    ),
  );
  assert.ok(E.courseTemplateProblems({ modules: [{ title: "", lessons: [] }] }).length === 2);
  assert.deepEqual(E.courseTemplateStats(ct), { modules: 1, lessons: 1, assessments: 2 });
  const at = {
    title: "Quiz",
    durationMins: 30,
    passMark: 50,
    sections: [
      {
        title: "A",
        questions: [
          { type: "mcq", marks: 2 },
          { type: "essay", marks: 8 },
        ],
      },
    ],
  };
  assert.deepEqual(E.assessmentTemplateProblems(at), []);
  assert.deepEqual(E.assessmentTemplateStats(at), {
    questions: 2,
    totalMarks: 10,
    passMarks: 5,
    minutesPerMark: 3,
  });
  assert.ok(E.assessmentTemplateProblems({ ...at, durationMins: 1 }).length);
  assert.ok(
    E.assessmentTemplateProblems({
      ...at,
      sections: [{ title: "A", questions: [{ type: "oral", marks: 0 }] }],
    }).length === 2,
  );
});
test("EXTN013 grading scales", () => {
  assert.deepEqual(E.scaleProblems(E.DEFAULT_BANDS, 50), []);
  assert.ok(
    E.scaleProblems([{ min: 10, max: 100, grade: "A" }], 50).some((p) => /start at 0/.test(p)),
  );
  assert.ok(
    E.scaleProblems(
      [
        { min: 0, max: 50, grade: "F" },
        { min: 60, max: 100, grade: "P" },
      ],
      50,
    ).some((p) => /Gap/.test(p)),
  );
  assert.ok(
    E.scaleProblems(
      [
        { min: 0, max: 60, grade: "F" },
        { min: 50, max: 100, grade: "P" },
      ],
      50,
    ).some((p) => /overlap/.test(p)),
  );
  assert.ok(E.scaleProblems([{ min: 0, max: 100, grade: "A" }], 150).length);
  assert.equal(E.gradeFor(E.DEFAULT_BANDS, 72, 50)?.grade, "A");
  assert.equal(E.gradeFor(E.DEFAULT_BANDS, 69.5, 50)?.grade, "B");
  assert.equal(E.gradeFor(E.DEFAULT_BANDS, 49, 50)?.passed, false);
  assert.equal(E.gradeFor(E.DEFAULT_BANDS, 0, 50)?.grade, "E");
  assert.equal(E.gradeFor(E.DEFAULT_BANDS, 100, 50)?.points, 4);
});
test("EXTN014 policies", () => {
  assert.deepEqual(E.policyProblems("pass_mark_pct", 55), []);
  assert.ok(E.policyProblems("pass_mark_pct", 150).length);
  assert.ok(E.policyProblems("pass_mark_pct", "abc").length);
  assert.ok(E.policyProblems("nope", 1)[0].includes("Unknown"));
  assert.ok(E.policyProblems("allow_late_enrolment", "yes").length);
  assert.ok(E.policyProblems("grade_visibility", "never").length);
  assert.equal(E.policyProblems("grade_visibility", "immediate").length, 0);
  const rows = [
    { scope: "global", scopeId: "", value: 40 },
    { scope: "programme", scopeId: "p1", value: 45 },
    { scope: "course", scopeId: "c1", value: 60 },
  ];
  assert.deepEqual(E.resolvePolicy("pass_mark_pct", rows, { courseId: "c1", programmeId: "p1" }), {
    value: 60,
    source: "course",
  });
  assert.deepEqual(E.resolvePolicy("pass_mark_pct", rows, { courseId: "c2", programmeId: "p1" }), {
    value: 45,
    source: "programme",
  });
  assert.deepEqual(E.resolvePolicy("pass_mark_pct", rows, {}), { value: 40, source: "global" });
  assert.deepEqual(E.resolvePolicy("max_quiz_attempts", [], {}), { value: 3, source: "default" });
});
test("EXTN015 metadata", () => {
  assert.deepEqual(
    E.metaFieldProblems({
      entity: "course",
      key: "delivery_mode",
      label: "Delivery",
      type: "choice",
      options: ["online"],
    }),
    [],
  );
  assert.ok(E.metaFieldProblems({ entity: "x", key: "A", label: "", type: "bad" }).length === 4);
  assert.ok(
    E.metaFieldProblems({ entity: "course", key: "mode", label: "Mode", type: "choice" }).length,
  );
  const f = (type: string, extra = {}) => ({ type, label: "F", required: false, ...extra });
  assert.equal(E.metaValueProblems(f("number"), "x").length, 1);
  assert.equal(E.metaValueProblems(f("number"), "4").length, 0);
  assert.equal(E.metaValueProblems(f("date"), "nope").length, 1);
  assert.equal(E.metaValueProblems(f("date"), "2026-01-01").length, 0);
  assert.equal(E.metaValueProblems(f("boolean"), "true").length, 1);
  assert.equal(E.metaValueProblems(f("url"), "http://x.com").length, 1);
  assert.equal(E.metaValueProblems(f("url"), "https://x.com").length, 0);
  assert.equal(E.metaValueProblems(f("text", { required: true }), "").length, 1);
  assert.equal(E.metaValueProblems(f("choice", { options: ["a"] }), "b").length, 1);
});
test("EXTN017 notification templates", () => {
  assert.deepEqual(
    E.templateProblems(
      "grade_released",
      "Your grade for {{title}}",
      "Hello {{name}}, you scored {{score}}.",
    ),
    [],
  );
  assert.ok(
    E.templateProblems("grade_released", "x", "Hello {{name}}, you scored {{nope}}.")[0].length,
  );
  assert.ok(
    E.templateProblems("nope", "Subject", "Body text long enough")[0].includes("Unknown event"),
  );
  assert.ok(
    E.templateProblems("grade_released", "Subject", "<script>alert(1)</script> {{name}}").some(
      (p) => /Scripts/.test(p),
    ),
  );
  assert.equal(
    E.renderTemplate("Hi {{name}} {{ score }}", { name: "<b>Ann</b>", score: 80 }),
    "Hi bAnn/b 80",
  );
  assert.equal(E.renderTemplate("{{missing}}!", {}), "!");
  for (const [event, t] of Object.entries(E.DEFAULT_TEMPLATES))
    assert.deepEqual(E.templateProblems(event, t.subject, t.body), [], event);
});
test("EXTN019 locales", () => {
  assert.equal(E.localeCodeOk("sw"), true);
  assert.equal(E.localeCodeOk("pt-BR"), true);
  assert.equal(E.localeCodeOk("SWA"), false);
  assert.deepEqual(
    E.localeProblems({ code: "rw", name: "Kinyarwanda", status: "planned", coverage: 0 }),
    [],
  );
  assert.ok(
    E.localeProblems({ code: "rw", name: "Kinyarwanda", status: "beta", coverage: 40 })[0].includes(
      "60%",
    ),
  );
  assert.ok(
    E.localeProblems({ code: "rw", name: "Kinyarwanda", status: "live", coverage: 90 })[0].includes(
      "95%",
    ),
  );
  assert.deepEqual(
    E.localeProblems({ code: "rw", name: "Kinyarwanda", status: "live", coverage: 96 }),
    [],
  );
  assert.equal(E.coverageOf(["a", "b", "c", "d"], { a: "x", b: " ", c: "z" }), 50);
  assert.equal(E.coverageOf([], {}), 0);
  assert.equal(E.RTL_LANGS.has("ar"), true);
  assert.ok(E.EXTRA_LOCALES.every((l) => E.localeCodeOk(l.code)));
});
