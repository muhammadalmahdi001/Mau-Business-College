// Needs the backend's installed packages (zod), so it runs under `npm test` in a full checkout.
import test from "node:test";
import assert from "node:assert/strict";
import { GRADE_BANDS } from "../src/lib/grade-scale.ts";
import { SETTING_SCHEMAS, SETTING_DEFAULTS } from "../src/lib/settings.ts";

test("letter scale setting: valid scales are accepted, broken ones are refused", () => {
  const schema = SETTING_SCHEMAS["academic.gradeScale"];
  assert.equal(schema.safeParse(SETTING_DEFAULTS["academic.gradeScale"]).success, true);
  assert.equal(schema.safeParse(GRADE_BANDS).success, true);
  assert.equal(
    schema.safeParse([
      { min: 50, letter: "P" },
      { min: 80, letter: "D" },
    ]).success,
    false,
  ); // nothing starts at 0
  assert.equal(
    schema.safeParse([
      { min: 0, letter: "F" },
      { min: 0, letter: "G" },
    ]).success,
    false,
  ); // same start
  assert.equal(
    schema.safeParse([
      { min: 0, letter: "F" },
      { min: 50, letter: "f" },
    ]).success,
    false,
  ); // same letter
  assert.equal(schema.safeParse([{ min: 0, letter: "F" }]).success, false); // too few
  assert.equal(
    schema.safeParse([
      { min: 0, letter: "F" },
      { min: 101, letter: "A" },
    ]).success,
    false,
  ); // out of range
});
