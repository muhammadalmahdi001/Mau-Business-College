import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/a44-col-rules.js";
const d = (s: string) => new Date(s);
test("COL002/003 topics and prompts", () => {
  assert.equal(C.topicProblems({ title: "Week 1", kind: "topic" }).length, 0);
  assert.match(C.topicProblems({ title: "ab" })[0], /title/);
  assert.match(C.topicProblems({ title: "Prompt", kind: "prompt", prompt: "short" })[0], /prompt/);
  assert.ok(
    C.topicProblems({ title: "Past", dueAt: d("2020-01-01") }, d("2026-01-01")).some((x) =>
      /past/.test(x),
    ),
  );
  const weak = C.promptQuality("Talk.");
  const strong = C.promptQuality(
    "Compare two approaches to inventory control. Explain one strength of each in at least 150 words and reply to two peers by Friday.",
  );
  assert.ok(strong.score > weak.score);
  assert.equal(strong.score, 100);
  assert.ok(weak.hints.length >= 3);
});
test("COL013 restricted access", () => {
  const who = { userId: "u1", role: "STUDENT", groups: ["prog1"], groupIds: ["g1"] };
  assert.equal(C.canEnter([], who).ok, true);
  assert.equal(C.canEnter(["group:g1"], who).ok, true);
  assert.equal(C.canEnter(["group:g2"], who).ok, false);
  assert.equal(C.canEnter(["programme:prog1"], who).ok, true);
  assert.equal(C.canEnter(["user:u9"], who).ok, false);
  assert.equal(C.canEnter(["role:STUDENT"], who).ok, true);
  assert.equal(C.canEnter(["group:zzz"], { ...who, role: "PRINCIPAL" }).ok, true);
  assert.ok(C.restrictionProblems(["bad", "group:ok"]).length === 1);
});
test("COL014 anonymity", () => {
  const a = C.aliasFor("u1", "t1", "s"),
    b = C.aliasFor("u1", "t1", "s"),
    c = C.aliasFor("u1", "t2", "s"),
    e = C.aliasFor("u2", "t1", "s");
  assert.equal(a, b);
  assert.notEqual(a, e);
  assert.match(a, /^[A-Z][a-z]+ [A-Z][a-z]+ \d{3}$/);
  void c;
  assert.deepEqual(C.mayPostAnonymously("off", true), {
    ok: false,
    anonymous: false,
    reason: "This topic does not allow anonymous posts.",
  });
  assert.equal(C.mayPostAnonymously("required", false).anonymous, true);
  assert.equal(C.mayPostAnonymously("optional", true).anonymous, true);
  assert.equal(C.mayPostAnonymously("optional", false).anonymous, false);
  assert.equal(C.mayUnmask("TRAINER"), false);
  assert.equal(C.mayUnmask("QA_OFFICER"), true);
});
test("COL006 attachments", () => {
  const ok = { fileName: "notes.pdf", mimeType: "application/pdf", bytes: 1000 };
  assert.equal(C.attachmentProblems(ok, 0).length, 0);
  assert.ok(C.attachmentProblems(ok, 5).length);
  assert.ok(
    C.attachmentProblems({ ...ok, fileName: "run.exe", mimeType: "application/zip" }, 0).length,
  );
  assert.ok(
    C.attachmentProblems({ ...ok, fileName: "notes.png" }, 0).some((x) => /extension/.test(x)),
  );
  assert.ok(C.attachmentProblems({ ...ok, bytes: 99_000_000 }, 0).length);
  assert.ok(C.attachmentProblems({ ...ok, fileName: "a/b.pdf" }, 0).length);
  assert.ok(C.attachmentProblems({ ...ok, mimeType: "application/x-msdownload" }, 0).length);
});
test("COL008 notification decisions and mentions", () => {
  const ev = { isReplyToMe: false, mentionsMe: false, isMine: false };
  assert.equal(C.shouldNotify("all", ev), "now");
  assert.equal(C.shouldNotify("off", ev), "skip");
  assert.equal(C.shouldNotify("digest", ev), "digest");
  assert.equal(C.shouldNotify("digest", { ...ev, mentionsMe: true }), "now");
  assert.equal(C.shouldNotify("mentions", ev), "skip");
  assert.equal(C.shouldNotify("mentions", { ...ev, isReplyToMe: true }), "now");
  assert.equal(C.shouldNotify("all", { ...ev, isMine: true }), "skip");
  assert.deepEqual(C.mentionsOf("hi @Jane.Doe and @bob, also @jane.doe"), ["jane.doe", "bob"]);
  const dg = C.digestText(
    "Week 1",
    Array.from({ length: 7 }, (_, i) => ({
      alias: "A",
      body: "x".repeat(200),
      at: d("2026-01-01"),
    })),
  );
  assert.equal(dg.title, "7 new posts in Week 1");
  assert.match(dg.body, /and 2 more/);
});
test("COL009 search", () => {
  const hit = C.searchScore(
      "inventory control",
      "Inventory control keeps stock low. Control the inventory.",
      1,
    ),
    miss = C.searchScore("inventory", "Nothing relevant here", 1);
  assert.ok(hit > 0);
  assert.equal(miss, 0);
  assert.ok(
    C.searchScore("inventory", "inventory", 1, true) >
      C.searchScore("inventory", "inventory", 1, false),
  );
  assert.ok(
    C.searchScore("inventory", "inventory", 1) > C.searchScore("inventory", "inventory", 800),
  );
  assert.ok(C.searchScore("invent", "inventory plan", 0) > 0);
  assert.equal(C.searchScore("the and", "the and", 0), 0);
  assert.match(C.snippet("a ".repeat(100) + "needle here", "needle"), /needle/);
});
test("COL011/029/030 reports and escalation", () => {
  assert.equal(C.severityFor("threat", ""), "critical");
  assert.equal(C.severityFor("spam", "buy now"), "low");
  assert.equal(C.severityFor("other", "he said he will hurt myself"), "critical");
  assert.equal(C.severityFor("harassment", "x"), "high");
  assert.equal(C.severityFor("abuse", "rude"), "normal");
  assert.ok(C.reportProblems({ category: "nope", detail: "short" }).length === 2);
  assert.equal(C.startLevel("critical"), 3);
  assert.equal(C.startLevel("high"), 2);
  assert.equal(C.startLevel("low"), 0);
  const base = {
    severity: "normal",
    status: "open",
    createdAt: d("2026-01-01T00:00:00Z"),
    escalatedAt: null,
    level: 0,
  };
  assert.equal(C.escalationDue(base, d("2026-01-02T00:00:00Z")).due, false);
  const late = C.escalationDue(base, d("2026-01-04T00:00:00Z"));
  assert.equal(late.due, true);
  assert.equal(late.nextLevel, 1);
  assert.ok(late.overdueHours > 20);
  assert.equal(C.escalationDue({ ...base, status: "resolved" }, d("2027-01-01")).due, false);
  assert.equal(C.escalationDue({ ...base, level: 3 }, d("2027-01-01")).due, false);
  assert.equal(C.mayHandle(2, "PRINCIPAL"), true);
  assert.equal(C.mayHandle(2, "TRAINER"), false);
  assert.equal(C.mayHandle(0, "TRAINER"), true);
  assert.equal(C.mayHandle(3, "SUPER_ADMIN"), true);
  assert.equal(C.reportTransition("open", "in_review"), true);
  assert.equal(C.reportTransition("resolved", "open"), false);
  const prior = [
    { subjectId: "x", createdAt: d("2026-01-01") },
    { subjectId: "x", createdAt: d("2026-01-10") },
    { subjectId: "y", createdAt: d("2026-01-10") },
  ];
  assert.equal(C.harassmentPattern(prior, "x", d("2026-01-15")).repeat, true);
  assert.equal(C.harassmentPattern(prior, "y", d("2026-01-15")).repeat, false);
  assert.equal(C.harassmentPattern(prior, "x", d("2026-06-01")).repeat, false);
});
test("COL012 edit history", () => {
  assert.deepEqual(C.lineDiff("a\nb\nc", "a\nc\nd"), { added: ["d"], removed: ["b"] });
  const p = { authorId: "u", createdAt: d("2026-01-01T10:00:00Z"), locked: false };
  assert.equal(C.mayEditPost(p, "u", "STUDENT", d("2026-01-01T10:10:00Z")).ok, true);
  assert.equal(C.mayEditPost(p, "u", "STUDENT", d("2026-01-01T11:00:00Z")).ok, false);
  assert.equal(C.mayEditPost(p, "other", "STUDENT", d("2026-01-01T10:01:00Z")).ok, false);
  assert.equal(C.mayEditPost(p, "x", "SUPER_ADMIN", d("2026-02-01")).ok, true);
  assert.equal(
    C.mayEditPost({ ...p, locked: true }, "u", "STUDENT", d("2026-01-01T10:01:00Z")).ok,
    false,
  );
});
test("COL015/016/025 grading and rubrics", () => {
  const crit = [
    { key: "content", label: "Content", max: 10, weight: 3 },
    { key: "style", label: "Style", max: 10, weight: 1 },
  ];
  assert.equal(C.rubricProblems(crit).length, 0);
  assert.ok(C.rubricProblems([]).length);
  assert.ok(C.rubricProblems([{ key: "A b", label: "", max: 0 }]).length >= 3);
  assert.ok(C.rubricProblems([crit[0], crit[0]]).some((x) => /repeated/.test(x)));
  const r = C.rubricScore(crit, { content: 10, style: 0 }, 100);
  assert.equal(r.total, 75);
  assert.equal(r.percent, 75);
  assert.deepEqual(C.rubricScore(crit, { content: 5 }, 100).missing, ["style"]);
  assert.deepEqual(C.rubricScore(crit, { content: 11, style: 1 }, 100).over, ["content"]);
  const m = C.participationMark(
    [
      { body: "word ".repeat(20), isReply: false },
      { body: "word ".repeat(20), isReply: true },
      { body: "short", isReply: true },
    ],
    { minPosts: 1, minReplies: 2, minWords: 15 },
    100,
  );
  assert.equal(m.mainPosts, 1);
  assert.equal(m.replies, 1);
  assert.equal(m.suggested, 75);
  const pt = C.peerTotals(crit, [
    { reviewerId: "a", scores: { content: 8, style: 6 } },
    { reviewerId: "b", scores: { content: 6, style: 8 } },
  ]);
  assert.equal(pt.per[0].avg, 7);
  assert.equal(pt.reviews, 2);
  assert.equal(C.mayReviewPeer("a", "a"), false);
});
test("COL017 interaction analytics", () => {
  const posts = [
    { id: "1", authorId: "a", parentId: null },
    { id: "2", authorId: "b", parentId: "1" },
    { id: "3", authorId: "a", parentId: "2" },
    { id: "4", authorId: "a", parentId: null },
  ];
  const s = C.interactionStats(posts, ["a", "b", "c"]);
  assert.deepEqual(s.isolated, ["c"]);
  assert.equal(s.reciprocal, 1);
  assert.ok(s.gini > 0.3);
  assert.equal(s.rows.find((r) => r.userId === "a")?.posts, 3);
  assert.equal(C.interactionStats([], []).gini, 0);
});
test("COL028/031/032 guidelines and retention", () => {
  assert.ok(C.guidelineProblems({ title: "x", body: "short" }).length === 2);
  assert.equal(C.acknowledgementStatus(2, [{ version: 2 }]), "current");
  assert.equal(C.acknowledgementStatus(2, [{ version: 1 }]), "outdated");
  assert.equal(C.acknowledgementStatus(1, []), "never");
  const t = {
    retentionDays: 90,
    retentionAction: "archive",
    lastPostAt: d("2026-01-01"),
    createdAt: d("2025-12-01"),
    archivedAt: null,
  };
  assert.equal(C.retentionDue(t, d("2026-02-01")).due, false);
  const due = C.retentionDue(t, d("2026-06-01"));
  assert.equal(due.due, true);
  assert.equal(due.action, "archive");
  assert.equal(C.retentionDue({ ...t, legalHold: true }, d("2030-01-01")).due, false);
  assert.equal(C.retentionDue({ ...t, retentionDays: null }, d("2030-01-01")).due, false);
  assert.equal(C.retentionDue({ ...t, archivedAt: d("2026-02-01") }, d("2030-01-01")).due, false);
  assert.ok(C.retentionProblems(5, "archive").length);
  assert.ok(C.retentionProblems(90, "burn").length);
  assert.equal(C.retentionProblems(null, "delete").length, 0);
});
test("COL018-020 groups and membership", () => {
  assert.equal(C.groupProblems({ name: "Team A", kind: "study", maxMembers: 6 }).length, 0);
  assert.ok(C.groupProblems({ name: "x", kind: "nope", maxMembers: 1 }).length === 3);
  const g = { status: "open", maxMembers: 3 };
  assert.equal(C.joinDecision(g, 1, false, false, true).ok, true);
  assert.equal(C.joinDecision(g, 3, false, false, true).ok, false);
  assert.equal(C.joinDecision(g, 1, true, false, true).ok, false);
  assert.equal(C.joinDecision(g, 1, false, true, true).ok, false);
  assert.equal(C.joinDecision(g, 1, false, true, false).ok, true);
  assert.equal(
    C.joinDecision({ status: "archived", maxMembers: 3 }, 0, false, false, false).ok,
    false,
  );
  assert.equal(C.leaveDecision("lead", 1, 3).promote, true);
  assert.equal(C.leaveDecision("member", 1, 3).promote, false);
  const ids = Array.from({ length: 10 }, (_, i) => "u" + i);
  const parts = C.autoGroups(ids, 3, "s");
  assert.equal(parts.flat().length, 10);
  assert.ok(Math.max(...parts.map((p) => p.length)) - Math.min(...parts.map((p) => p.length)) <= 1);
  assert.deepEqual(C.autoGroups(ids, 3, "s"), parts);
  assert.deepEqual(C.autoGroups(ids, 1, "s"), []);
  assert.equal(C.groupHealth(0, 0, 0), "empty");
  assert.equal(C.groupHealth(4, 0, 0), "quiet");
  assert.equal(C.groupHealth(4, 9, 1), "uneven");
  assert.equal(C.groupHealth(4, 9, 3), "active");
});
test("COL021/026 contributions and shared marks", () => {
  const rows = [
    { userId: "a", kind: "task_done", units: 2 },
    { userId: "a", kind: "post", units: 1 },
    { userId: "b", kind: "post", units: 1 },
  ];
  const s = C.contributionShares(rows, ["a", "b", "c"]);
  assert.equal(s[0].userId, "a");
  assert.equal(s[0].points, 7);
  assert.equal(s.find((x) => x.userId === "c")?.points, 0);
  assert.equal(Math.round(s.reduce((t, x) => t + x.share, 0)), 100);
  assert.deepEqual(C.freeRiders(s), ["c"]);
  const eq = C.sharedMark(70, s, "equal");
  assert.ok(eq.every((m) => m.mark === 70));
  const w = C.sharedMark(70, s, "weighted");
  assert.ok(w.find((m) => m.userId === "a")!.mark > w.find((m) => m.userId === "c")!.mark);
  assert.ok(w.every((m) => m.mark <= 100));
  assert.equal(
    C.submissionDecision({ status: "open" }, true, true, false, d("2026-01-02"), d("2026-01-01"))
      .late,
    false,
  );
  assert.equal(
    C.submissionDecision({ status: "open" }, true, true, false, d("2026-01-01"), d("2026-01-02"))
      .late,
    true,
  );
  assert.equal(C.submissionDecision({ status: "open" }, false, true, false, null).ok, false);
  assert.equal(C.submissionDecision({ status: "open" }, true, false, false, null).ok, false);
  assert.equal(C.submissionDecision({ status: "open" }, true, true, true, null).ok, false);
});
test("COL022/023 workspaces and shared documents", () => {
  assert.equal(C.sharedDocProblems("https://docs.google.com/document/d/1").length, 0);
  assert.ok(C.sharedDocProblems("http://docs.google.com/x").length);
  assert.ok(C.sharedDocProblems("https://evil.example.com/x").length);
  assert.ok(C.sharedDocProblems("not a url").length);
  assert.ok(C.sharedDocProblems("https://docs.google.com.evil.com/x").length);
  assert.equal(C.taskMove("todo", "doing"), true);
  assert.equal(C.taskMove("done", "todo"), false);
  assert.equal(C.taskMove("blocked", "done"), false);
  assert.deepEqual(
    C.workspaceProgress([
      { kind: "task", status: "done" },
      { kind: "task", status: "blocked" },
      { kind: "note", status: "todo" },
    ]),
    { tasks: 2, done: 1, percent: 50, blocked: 1 },
  );
  assert.ok(C.workItemProblems({ kind: "document", title: "Doc" }).length);
  assert.equal(C.workItemProblems({ kind: "task", title: "Do it" }).length, 0);
});
test("COL027 csv safety", () => {
  assert.equal(C.csvSafe("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(C.csvSafe("-5+3"), "'-5+3");
  assert.equal(C.csvSafe("fine"), "fine");
  assert.equal(C.csvSafe(null), "");
});
test("COL033-035 team learning, brainstorm, archive", () => {
  const ph = [
    { key: "i", title: "I", weight: 30 },
    { key: "t", title: "T", weight: 30 },
    { key: "a", title: "A", weight: 40 },
  ];
  assert.equal(C.tblPhaseProblems(ph).length, 0);
  assert.ok(C.tblPhaseProblems([{ key: "i", title: "I", weight: 50 }]).length);
  const r = C.tblResult(
    ph,
    [
      { phase: "i", userId: "u", groupId: "g", score: 60 },
      { phase: "t", userId: null, groupId: "g", score: 90 },
    ],
    "u",
    "g",
  );
  assert.equal(r.complete, false);
  assert.equal(r.total, 75);
  assert.deepEqual(C.teamGain(60, 90), { gain: 30, teamBeatIndividuals: true });
  const cl = C.clusterIdeas([
    { id: "1", text: "Install solar panels on campus roofs" },
    { id: "2", text: "Solar panels for campus buildings" },
    { id: "3", text: "Run a recycling competition" },
  ]);
  assert.equal(cl[0].ids.length, 2);
  assert.equal(cl[cl.length - 1].label, "other ideas");
  assert.deepEqual(
    C.rankIdeas([
      { votes: 1, createdAt: d("2026-01-02") },
      { votes: 3, createdAt: d("2026-01-03") },
      { votes: 1, createdAt: d("2026-01-01") },
    ]).map((x) => x.votes),
    [3, 1, 1],
  );
  assert.ok(C.ideaProblems("a").length);
  assert.equal(C.archiveDecision({ status: "open", kind: "group" }, "TRAINER", 2, false).ok, false);
  assert.equal(
    C.archiveDecision({ status: "open", kind: "group" }, "TRAINER", 2, true).warnings.length,
    1,
  );
  assert.equal(
    C.archiveDecision({ status: "archived", kind: "group" }, "TRAINER", 0, false).ok,
    false,
  );
  assert.equal(
    C.archiveManifest(
      { name: "G", kind: "study", createdAt: d("2026-01-01") },
      { members: 1, posts: 2, items: 3, ideas: 4, contributions: 5 },
      d("2026-02-01"),
    ).readOnly,
    true,
  );
});
