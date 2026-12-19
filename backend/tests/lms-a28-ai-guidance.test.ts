import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasNumberedSteps,
  toNumberedSteps,
  STEP_BY_STEP_INSTRUCTION,
} from "../src/lib/ai-guidance-rules";

test("instruction asks for numbered steps", () => {
  assert.match(STEP_BY_STEP_INSTRUCTION, /numbered steps/);
});
test("detects numbered steps", () => {
  assert.equal(hasNumberedSteps("1. Add up sales.\n2. Subtract costs."), true);
  assert.equal(hasNumberedSteps("Profit is sales minus costs."), false);
});
test("fallback becomes numbered, short text unchanged", () => {
  const out = toNumberedSteps("Add sales. Subtract costs. The result is profit.");
  assert.equal(out, "1. Add sales.\n2. Subtract costs.\n3. The result is profit.");
  assert.equal(toNumberedSteps("Short answer."), "Short answer.");
  assert.equal(toNumberedSteps("1. a\n2. b"), "1. a\n2. b");
});
