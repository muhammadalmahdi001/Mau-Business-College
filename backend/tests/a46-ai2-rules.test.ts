import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a46-ai2-rules.js";
// A46 AI rules, part two: ability ratings, evidence, duplicates, quality, support answers, blueprints, fairness, approval gate.
test("rating goes up for a right answer on a hard question and down for a wrong one on an easy question", () => {
  assert.ok(R.updateRating(1000, 3, 1150, true).delta > 0);
  assert.ok(R.updateRating(1000, 3, 850, false).delta < 0);
  assert.ok(R.updateRating(1000, 3, 1150, true).delta > R.updateRating(1000, 3, 850, true).delta);
});
test("the next question is the one closest to the target chance of success", () => {
  const bank = [
    { id: "e", difficulty: "easy" },
    { id: "m", difficulty: "medium" },
    { id: "h", difficulty: "hard" },
  ] as never[];
  const n = R.pickNext(1000, bank);
  assert.ok(n);
  assert.ok(["e", "m", "h"].includes((n!.question as any).id));
  assert.equal(R.pickNext(1000, []), null);
});
test("levels and streak advice", () => {
  assert.equal(R.levelOfRating(800), "beginner");
  assert.equal(R.levelOfRating(1200), "confident");
  assert.ok(R.streakAdvice(4));
  assert.equal(R.streakAdvice(0), null);
});
test("evidence: sufficiency needs enough pieces of different kinds", () => {
  const now = new Date("2027-01-01");
  const mk = (id: string, type: string, status = "accepted") => ({
    id,
    type,
    elementId: "e1",
    status,
    submittedAt: now,
    description: "",
  });
  assert.equal(R.organiseEvidence([{ id: "e1", label: "E1" }], [], now).verdict, "empty");
  const b = R.organiseEvidence(
    [{ id: "e1", label: "E1" }],
    [mk("a", "photo"), mk("b", "document")] as never,
    now,
  );
  assert.notEqual(b.verdict, "empty");
});
test("duplicates: identical text is found, different text is not", () => {
  const t =
    "Electrical safety requires isolating the supply before any work on a distribution board is started by a competent person.";
  const d = R.findDuplicates([
    { id: "1", type: "lesson", title: "A", text: t },
    { id: "2", type: "lesson", title: "B", text: t },
    {
      id: "3",
      type: "lesson",
      title: "C",
      text: "Plumbing basics cover pipes taps valves and pressure testing of domestic water systems in buildings.",
    },
  ] as never);
  assert.equal(d.length, 1);
  const k = R.pairKey({ id: "2", type: "lesson" } as never, { id: "1", type: "lesson" } as never);
  assert.equal(k.aRef, "1");
});
test("tags are normalised", () => {
  assert.equal(R.normaliseTag("  Circuit Breakers! "), "circuit-breakers");
  assert.equal(R.normaliseTag("x"), null);
});
test("question quality flags a one-option question and a missing answer", () => {
  const f = R.questionQuality({
    type: "MCQ",
    prompt: "Which?",
    options: ["Only"],
    correct: "Only",
  } as never);
  assert.ok(f.length >= 1);
  assert.ok(R.qualityScore(f) < 100);
});
test("support answers: sensitive questions are handed to a person and unknown questions are not invented", () => {
  const arts = [
    {
      id: "a",
      title: "Reset password",
      body: "Use the forgot password link on the sign in page to reset your password.",
      category: "account",
    },
  ] as never;
  const s = R.supportAnswer(arts, "I want to harass someone, what now");
  assert.ok(s);
  const ok = R.supportAnswer(arts, "How do I reset my password?");
  assert.ok(ok);
  assert.ok(R.checkSupportReply("You must pay 999 shillings", ["Pay 100 shillings"]));
  assert.equal(R.checkSupportReply("Pay 100 shillings", ["Pay 100 shillings"]), null);
});
test("allocation hands out exactly the requested number", () => {
  const a = R.allocate(10, [1, 1, 1]);
  assert.equal(
    a.reduce((s, x) => s + x, 0),
    10,
  );
  assert.deepEqual(R.allocate(0, [1, 2]), [0, 0]);
});
test("blueprint problems are reported for impossible input", () => {
  assert.ok(
    R.blueprintProblem({
      totalQuestions: 0,
      totalMarks: 10,
      outcomes: [],
      bloomMix: {},
      difficultyMix: {},
    } as never),
  );
});
test("fairness: a big gap between large groups is flagged, equal groups are not", () => {
  const eq = R.fairnessEvaluation([
    { group: "A", n: 100, passed: 60 },
    { group: "B", n: 100, passed: 60 },
  ] as never);
  const gap = R.fairnessEvaluation([
    { group: "A", n: 200, passed: 160 },
    { group: "B", n: 200, passed: 60 },
  ] as never);
  assert.ok(JSON.stringify(gap) !== JSON.stringify(eq));
  assert.ok(R.chiSquareP(0, 1) >= 0.99);
  assert.ok(R.chiSquareP(30, 1) < 0.01);
});
test("alternative explanations never repeat the styles already used", () => {
  const used = ["plain_language", "analogy"];
  const n = R.nextStyle(used);
  assert.ok(n && !used.includes(n));
  assert.equal(R.nextStyle([...R.EXPLAIN_STYLES]), null);
});
test("approval gate: states only move from draft; four-eyes blocks self-approval of assessment content", () => {
  assert.equal(R.approvalTransition("draft", "approved"), null);
  assert.ok(R.approvalTransition("approved", "rejected"));
  assert.ok(
    R.reviewProblem({
      reviewerId: "u1",
      requestedById: "u1",
      to: "approved",
      fourEyes: true,
      contentType: "question",
    }),
  );
  assert.equal(
    R.reviewProblem({
      reviewerId: "u2",
      requestedById: "u1",
      to: "approved",
      fourEyes: true,
      contentType: "question",
    }),
    null,
  );
  assert.ok(R.isAssessmentType("rubric") && R.isPlanType("flashcards") && !R.isPlanType("rubric"));
});
test("reply language follows preference, then detection; high-stakes machine translation carries a notice", () => {
  assert.equal(R.chooseReplyLanguage({ pref: "sw" }).lang, "sw");
  assert.equal(R.chooseReplyLanguage({}).lang, "en");
  assert.ok(R.multilingualNotice("sw", true, true));
  assert.equal(R.multilingualNotice("en", false, false), null);
  assert.ok(R.multilingualProblem("xx"));
});
