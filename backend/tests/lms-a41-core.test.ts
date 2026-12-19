import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/lib/a41-srch-rules.ts";
import * as g from "../src/lib/a41-gam-rules.ts";
import * as p from "../src/lib/a41-port-rules.ts";
import * as w from "../src/lib/a41-wel-rules.ts";

test("SRCH normalise, tokenise and typo handling", () => {
  assert.equal(s.normalize("  Résumé  Writing!! "), "resume writing");
  assert.deepEqual(s.tokenize("The Assignment on fees and tuition"), [
    "assignment",
    "fees",
    "tuition",
  ]);
  assert.equal(s.editDistance("assignment", "asignment"), 1);
  const vocab = new Map([
    ["assignment", 5],
    ["timetable", 3],
  ]);
  assert.deepEqual(s.correctQuery("asignment timetabl", vocab), {
    corrected: "assignment timetable",
    changed: true,
  });
});

test("SRCH020 personal-looking queries are refused for logging; short queries rejected", () => {
  assert.equal(s.looksPersonal("my phone 0712345678"), true);
  assert.equal(s.looksPersonal("fees"), false);
  assert.equal(s.cleanQuery("a").problem, "Type at least 2 characters.");
  assert.deepEqual(s.cleanQuery("  Fees  "), { q: "Fees", problem: null });
  assert.equal(s.logSafeTerm("0712345678"), null);
});

test("SRCH visibility is enforced before scoring", () => {
  const none = { all: false, courseIds: [] as string[], staff: false };
  assert.equal(s.visibleTo({ visibility: "staff", courseId: null }, none), false);
  assert.equal(
    s.visibleTo({ visibility: "course", courseId: "c1" }, { ...none, courseIds: ["c1"] }),
    true,
  );
  assert.equal(
    s.visibleTo({ visibility: "course", courseId: "c2" }, { ...none, courseIds: ["c1"] }),
    false,
  );
  assert.equal(s.visibleTo({ visibility: "public", courseId: null }, none), true);
});

test("SRCH012 synonyms expand both ways and SRCH010 autocomplete prefers history", () => {
  const syn = s.synonymMap(s.DEFAULT_SYNONYMS),
    ex = s.expandTokens(["homework"], syn);
  assert.deepEqual(ex.get("homework"), ["assignment", "coursework", "task"]);
  assert.ok(syn.get("assignment")!.includes("homework"));
  const a = s.autocomplete(
    "ass",
    [
      { text: "assignment help", kind: "course" },
      { text: "assessment", kind: "course" },
    ],
    ["assignment 2"],
    5,
  );
  assert.equal(a[0].text, "assignment 2");
  assert.equal(a[0].from, "history");
  assert.equal(a.length, 3);
});

test("SRCH024 AI answers are grounded sentence by sentence", () => {
  const r = s.groundSentences("Fees are due on 5 March. The moon is made of cheese.", [
    { title: "Fees", text: "Fees are due on 5 March each term." },
  ]);
  assert.equal(r[0].supported, true);
  assert.deepEqual(r[0].sources, [0]);
  assert.equal(r[1].supported, false);
  assert.deepEqual(r[1].sources, []);
});

test("GAM levels, forgiving streaks and percentile privacy", () => {
  assert.equal(g.levelOf(0).level, 1);
  assert.equal(g.levelOf(500).level, 5);
  assert.equal(g.levelOf(500).floor, 500);
  const st = g.replayStreak(["2026-11-01", "2026-11-02", "2026-11-04"], "2026-11-05");
  assert.equal(st.current, 3);
  assert.equal(st.longest, 3);
  assert.equal(st.atRisk, true);
  assert.equal(g.percentileBand(5, [1, 2, 3]).available, false);
  const ok = g.percentileBand(5, [1, 2, 3, 4, 6, 7]);
  assert.equal(ok.available, true);
  assert.equal((ok as { cohortSize: number }).cohortSize, 6);
});

test("GAM009 leaderboard hides points and names of learners who did not opt in", () => {
  const r = g.leaderboard(
    [{ alias: "a", points: 10, id: "1" } as never, { alias: "b", points: 5, id: "2" } as never],
    "1",
  );
  assert.equal(r.participants, 2);
  assert.equal(r.top[0].points, null);
});

test("PORT tags, share-link tokens and level rules", () => {
  assert.equal(p.normTag(" Safety First "), "safety-first");
  assert.equal(p.tagProblem(["x"], []), "A tag is at least 2 characters.");
  assert.equal(p.tagProblem(["safety"], []), null);
  assert.equal(
    p.tagProblem(["a1", "b2", "c3", "d4", "e5", "f6", "g7", "h8", "i9"], []),
    "An item can have at most 8 tags.",
  );
  assert.equal(p.hashToken("abc").length, 64);
  assert.notEqual(p.hashToken("abc"), p.hashToken("abd"));
  assert.deepEqual(p.LEVELS, ["private", "reviewers", "course", "institution"]);
  assert.deepEqual(p.VERDICTS.assessor, ["competent", "not_yet_competent", "more_evidence_needed"]);
  assert.equal(p.SHARE_MAX_DAYS, 30);
});

test("WEL confidentiality levels and escalation ladder", () => {
  assert.deepEqual(w.LEVELS, ["standard", "restricted", "sensitive"]);
  assert.deepEqual(w.LADDER, ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "PRINCIPAL"]);
  const base = { ownerUserId: "stu", handlerIds: [] as string[] };
  assert.equal(
    w.canSeeSupport({ ...base, actor: { id: "stu", role: "STUDENT" }, level: "sensitive" }),
    true,
  );
  assert.equal(
    w.canSeeSupport({ ...base, actor: { id: "t1", role: "TRAINER" }, level: "sensitive" }),
    false,
  );
  assert.equal(
    w.canSeeSupport({ ...base, actor: { id: "t1", role: "TRAINER" }, level: "standard" }),
    true,
  );
  assert.equal(
    w.canSeeSupport({ ...base, actor: { id: "c1", role: "COUNSELLOR" }, level: "sensitive" }),
    true,
  );
  assert.equal(
    w.canSeeSupport({
      ...base,
      actor: { id: "h1", role: "TRAINER" },
      handlerIds: ["h1"],
      level: "sensitive",
    }),
    true,
  );
  assert.equal(
    w.canSeeSupport({ ...base, actor: { id: "r1", role: "REGISTRAR" }, level: "sensitive" }),
    false,
  );
  assert.equal(w.MESSAGE_MAX, 3000);
});
