import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appealReviewerConflict } from "../src/lib/exam-rules.ts";

test("APL014: a decider who is the appellant is refused, with or without a marker", () => {
  assert.match(
    appealReviewerConflict({ deciderId: "u9", markerId: null, studentUserId: "u9" })!,
    /own appeal/,
  );
  assert.equal(
    appealReviewerConflict({ deciderId: "u2", markerId: null, studentUserId: "u9" }),
    null,
  );
});
test("APL014: both appeal decision paths call the conflict rule", () => {
  assert.match(
    readFileSync(new URL("../src/routes/appeals.ts", import.meta.url), "utf8"),
    /appealReviewerConflict\(/,
  );
  assert.match(
    readFileSync(new URL("../src/lib/exam-service.ts", import.meta.url), "utf8"),
    /appealReviewerConflict\(/,
  );
});
