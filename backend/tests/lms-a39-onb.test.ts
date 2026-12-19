import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a39-onb-rules.ts";
import * as D from "../src/lib/help-content-defaults.ts";

const d = (s: string) => new Date(s);
const now = d("2027-03-01T12:00:00Z");

test("every starter article and checklist passes its own validation", () => {
  for (const a of [
    D.TUTORIAL_COURSE_NAV,
    D.TUTORIAL_ASSIGNMENT,
    D.TUTORIAL_QUIZ,
    D.TUTORIAL_LIVE,
    D.TUTORIAL_LIBRARY,
    D.GUIDE_AI,
    D.GUIDANCE_INTEGRITY,
    D.GUIDANCE_ACCESSIBILITY,
    D.GUIDE_COURSE_DESIGN,
    D.GUIDE_ASSESSMENT_DESIGN,
    D.GUIDE_ADMIN_OPS,
  ])
    assert.equal(r.articleProblem(a), null, a.slug);
  for (const c of [D.STUDENT_CHECKLIST, D.TRAINER_CHECKLIST, D.ADMIN_CHECKLIST])
    assert.equal(r.templateProblem(c), null);
  const slugs = new Set(
    [
      D.TUTORIAL_COURSE_NAV,
      D.TUTORIAL_ASSIGNMENT,
      D.TUTORIAL_QUIZ,
      D.TUTORIAL_LIVE,
      D.TUTORIAL_LIBRARY,
      D.GUIDE_AI,
      D.GUIDANCE_INTEGRITY,
      D.GUIDANCE_ACCESSIBILITY,
      D.GUIDE_COURSE_DESIGN,
      D.GUIDE_ASSESSMENT_DESIGN,
      D.GUIDE_ADMIN_OPS,
    ].map((a) => a.slug),
  );
  for (const c of [D.STUDENT_CHECKLIST, D.TRAINER_CHECKLIST, D.ADMIN_CHECKLIST])
    for (const i of c)
      if (i.helpSlug) assert.ok(slugs.has(i.helpSlug), `${i.key} links to missing ${i.helpSlug}`);
  assert.equal(slugs.size, 11);
});

test("ONB audiences and visibility", () => {
  assert.equal(r.audienceOf("STUDENT"), "STUDENT");
  assert.equal(r.audienceOf("TRAINER"), "TRAINER");
  assert.equal(r.audienceOf("REGISTRAR"), "ADMIN");
  assert.equal(r.audienceOf("EMPLOYER"), "OTHER");
  assert.equal(r.visibleTo({ audience: [] }, "EMPLOYER"), true);
  assert.equal(r.visibleTo({ audience: ["ALL"] }, "EMPLOYER"), true);
  assert.equal(r.visibleTo({ audience: ["STUDENT"] }, "TRAINER"), false);
  assert.equal(r.visibleTo({ audience: ["ADMIN"] }, "ICT_ADMIN"), true);
  assert.equal(r.visibleTo({ audience: ["REGISTRAR"] }, "REGISTRAR"), true);
});

test("ONB article validation", () => {
  const ok = {
    slug: "how-to-x",
    kind: "guide",
    title: "How to do X",
    summary: "A short summary here.",
    body: "x".repeat(40),
    audience: ["STUDENT"],
  };
  assert.equal(r.articleProblem(ok), null);
  assert.match(r.articleProblem({ ...ok, slug: "X" })!, /Slug/);
  assert.match(r.articleProblem({ ...ok, kind: "poem" })!, /Kind/);
  assert.match(r.articleProblem({ ...ok, audience: ["CLOWN"] })!, /audience/);
  assert.match(
    r.articleProblem({ ...ok, kind: "tutorial", steps: ["only one step"] })!,
    /three steps/,
  );
  assert.match(r.articleProblem({ ...ok, steps: ["ok", "this one is fine"] })!, /sentence/);
  const v = {
    ...ok,
    kind: "video",
    mediaUrl: "https://v.example/x.mp4",
    durationSec: 90,
    transcript: "t".repeat(60),
  };
  assert.equal(r.articleProblem(v), null);
  assert.match(r.articleProblem({ ...v, transcript: "short" })!, /transcript/);
  assert.match(r.articleProblem({ ...v, mediaUrl: null })!, /video/);
  assert.match(r.articleProblem({ ...v, durationSec: 9000 })!, /length/);
  const dl = { ...ok, kind: "download", mediaAssetId: "abc", format: "pdf" };
  assert.equal(r.articleProblem(dl), null);
  assert.match(r.articleProblem({ ...dl, format: "exe" })!, /Format/);
  assert.match(r.articleProblem({ ...dl, mediaAssetId: null })!, /file/);
  assert.match(r.articleProblem({ ...v, mediaUrl: "javascript:alert(1)" })!, /address/);
});

test("ONB step progress", () => {
  let s: number[] = [];
  s = r.markStep(s, 1, 4);
  s = r.markStep(s, 0, 4);
  s = r.markStep(s, 1, 4);
  assert.deepEqual(s, [0, 1]);
  assert.equal(r.progressPct(s, 4), 50);
  assert.equal(r.nextStepIndex(s, 4), 2);
  assert.equal(r.isDone(s, 4), false);
  s = r.markStep(r.markStep(s, 2, 4), 3, 4);
  assert.equal(r.isDone(s, 4), true);
  assert.equal(r.nextStepIndex(s, 4), null);
  assert.deepEqual(r.markStep(s, 3, 4, false), [0, 1, 2]);
  assert.throws(() => r.markStep(s, 4, 4));
  assert.throws(() => r.markStep(s, -1, 4));
  assert.equal(r.progressPct([], 0), 0);
});

test("ONB search ranking", () => {
  assert.deepEqual(r.tokens("How can I submit the assignment?"), ["submit", "assignment"]);
  const a = r.scoreText("submit assignment", {
      title: "Submit an assignment",
      summary: "Upload your work",
      body: "…",
    }),
    b = r.scoreText("submit assignment", {
      title: "Using the library",
      summary: "Find books",
      body: "you may submit an assignment reference list",
    });
  assert.ok(a > b && b > 0);
  assert.equal(r.scoreText("zebra", { title: "Library", body: "books" }), 0);
  assert.equal(r.scoreText("the and", { title: "the and" }), 0);
  assert.match(
    r.snippet(
      "A long text about libraries. To submit an assignment, open Assignments and choose Submit.",
      "assignment",
      60,
    ),
    /assignment/,
  );
  assert.ok(r.snippet("short", "nomatch").startsWith("short"));
});

test("ONB checklists", () => {
  const items = [
    { key: "step_a", title: "First thing", detail: "", required: true },
    { key: "step_b", title: "Second thing", detail: "", required: true },
    { key: "step_c", title: "Optional thing", detail: "", required: false },
  ];
  assert.equal(r.templateProblem(items), null);
  assert.match(r.templateProblem(items.slice(0, 2))!, /3 to 30/);
  assert.match(r.templateProblem([items[0], { ...items[0] }, items[2]])!, /twice/);
  assert.match(r.templateProblem(items.map((i) => ({ ...i, required: false })))!, /required/);
  assert.match(r.templateProblem([{ ...items[0], key: "A B" }, items[1], items[2]])!, /key/);
  let st = r.checklistState(items, []);
  assert.equal(st.complete, false);
  assert.equal(st.next!.key, "step_a");
  st = r.checklistState(items, ["step_a", "step_b"]);
  assert.equal(st.complete, true);
  assert.equal(st.pct, 67);
  assert.equal(st.next!.key, "step_c");
  assert.equal(r.checklistState(items, ["step_a", "step_b", "step_c"]).next, null);
  assert.equal(r.tickProblem(items, "step_a"), null);
  assert.match(r.tickProblem(items, "zzz")!, /not on/);
  const c = {
    startedAt: d("2027-02-10T00:00:00Z"),
    completedAt: null as Date | null,
    lastNudgedAt: null as Date | null,
  };
  assert.equal(r.stalledChecklist(c, now), true);
  assert.equal(r.stalledChecklist({ ...c, completedAt: now }, now), false);
  assert.equal(r.stalledChecklist({ ...c, lastNudgedAt: d("2027-02-27T00:00:00Z") }, now), false);
  assert.equal(r.stalledChecklist({ ...c, startedAt: d("2027-02-27T00:00:00Z") }, now), false);
});

test("ONB first login window", () => {
  assert.equal(
    r.showFirstLogin({ createdAt: d("2027-02-25T00:00:00Z"), lastLoginAt: null }, null, now),
    true,
  );
  assert.equal(
    r.showFirstLogin(
      { createdAt: d("2027-02-25T00:00:00Z"), lastLoginAt: null },
      { dismissedAt: now },
      now,
    ),
    false,
  );
  assert.equal(
    r.showFirstLogin({ createdAt: d("2026-06-01T00:00:00Z"), lastLoginAt: now }, null, now),
    false,
  );
});

test("ONB review scheduling", () => {
  assert.equal(r.nextReviewFrom(now, 180).toISOString(), "2027-08-28T12:00:00.000Z");
  assert.match(r.reviewProblem(10)!, /30 to 730/);
  assert.equal(r.reviewProblem(180), null);
  assert.equal(r.reviewState(d("2027-02-20T00:00:00Z"), now).state, "overdue");
  assert.equal(r.reviewState(d("2027-03-10T00:00:00Z"), now).state, "due_soon");
  assert.equal(r.reviewState(d("2027-09-10T00:00:00Z"), now).state, "scheduled");
  assert.equal(r.reviewState(null, now).state, "unscheduled");
  assert.match(r.versionNoteProblem("x")!, /changed/);
  assert.equal(r.versionNoteProblem("Fixed the steps"), null);
  assert.deepEqual(r.lineDiff("a\nb", "a\nc"), { added: 1, removed: 1 });
});

test("ONB escalation routes and ticket prefill", () => {
  assert.equal(r.helpdeskOpen(d("2027-03-01T08:00:00Z")), true);
  assert.equal(r.helpdeskOpen(d("2027-03-01T14:30:00Z")), false);
  assert.equal(r.helpdeskOpen(d("2027-03-06T08:00:00Z")), false);
  assert.equal(r.helpdeskOpen(d("2027-03-01T04:00:00Z")), false);
  const s = r.escalationRoutes(
    { audience: "STUDENT", category: "technical" },
    d("2027-03-01T08:00:00Z"),
  );
  assert.deepEqual(
    s.map((x) => x.key),
    ["ticket", "trainer", "ict"],
  );
  assert.equal(s.find((x) => x.key === "ict")!.available, true);
  assert.deepEqual(
    r.escalationRoutes({ audience: "STUDENT", category: "wellbeing" }, now).map((x) => x.key),
    ["ticket", "counsellor"],
  );
  assert.ok(r.escalationRoutes({ audience: "ADMIN" }, now).some((x) => x.key === "ict"));
  assert.ok(
    r
      .escalationRoutes({ audience: "STUDENT", category: "accessibility" }, now)
      .some((x) => x.key === "accessibility"),
  );
  const p = r.prefillTicket({ slug: "tutorial-quiz-taking", title: "Take a quiz" }, null);
  assert.match(p.subject, /Take a quiz/);
  assert.match(p.body, /tutorial-quiz-taking/);
  assert.equal(p.category, "technical");
  assert.equal(r.prefillTicket({}, "fees").subject, "I need help");
});

test("ONB faq relevance and role feed", () => {
  assert.equal(r.faqRelevant("fees", "STUDENT"), true);
  assert.equal(r.faqRelevant("fees", "TRAINER"), false);
  assert.equal(r.faqRelevant("admin", "STUDENT"), false);
  assert.equal(r.faqRelevant("unknown-category", "STUDENT"), true);
  const arts = [
    {
      slug: "t1",
      kind: "tutorial",
      title: "B tut",
      summary: "s",
      audience: ["STUDENT"],
      updatedAt: now,
    },
    {
      slug: "t2",
      kind: "tutorial",
      title: "A tut",
      summary: "s",
      audience: ["STUDENT"],
      updatedAt: now,
    },
    {
      slug: "g1",
      kind: "guide",
      title: "Guide",
      summary: "s",
      audience: ["ADMIN"],
      updatedAt: now,
    },
    {
      slug: "p1",
      kind: "policy_page",
      title: "Policy",
      summary: "s",
      audience: [],
      updatedAt: now,
    },
  ];
  const f = r.feedFor("STUDENT", arts, { t2: 100, t1: 40 });
  assert.deepEqual(
    f.start.map((a) => a.slug),
    ["t1"],
  );
  assert.deepEqual(
    f.continueLearning.map((a) => a.slug),
    ["t1"],
  );
  assert.deepEqual(
    f.all.map((a) => a.slug),
    ["t2", "t1", "p1"],
  );
  assert.equal(
    r.feedFor("REGISTRAR", arts, {}).all.some((a) => a.slug === "g1"),
    true,
  );
});
