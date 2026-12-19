import { test } from "node:test";
import assert from "node:assert/strict";
import { isAutoMarkable, normaliseQuestion, studentView } from "../src/lib/quiz-engine";

test("scenario needs reading text; it is stored and shown to the student", () => {
  assert.match(
    String(normaliseQuestion({ type: "scenario", prompt: "What should the manager do?" } as any)),
    /scenario text/,
  );
  const n = normaliseQuestion({
    type: "scenario",
    prompt: "What should the manager do?",
    config: { stem: "  A shop in Nakuru loses stock every Friday. " },
  } as any);
  assert.equal(typeof n, "object");
  const q = n as any;
  assert.equal(q.config.stem, "A shop in Nakuru loses stock every Friday.");
  assert.equal(isAutoMarkable({ type: "scenario", correctAnswer: null, config: q.config }), false);
  assert.equal(
    (
      studentView({
        id: "q1",
        type: "scenario",
        prompt: q.prompt ?? "p",
        marks: 5,
        ...q,
      } as any) as any
    ).stem,
    "A shop in Nakuru loses stock every Friday.",
  );
});
test("scenario text can also frame an auto-marked MCQ", () => {
  const n = normaliseQuestion({
    type: "mcq",
    prompt: "Which control fits?",
    options: ["Stock count", "Discount"],
    correctAnswer: "Stock count",
    config: { stem: "Stock goes missing." },
  } as any) as any;
  assert.equal(n.config.stem, "Stock goes missing.");
});
