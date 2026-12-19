import test from "node:test";
import assert from "node:assert/strict";
import {
  checkArticle,
  normaliseTags,
  rankArticles,
  scoreArticle,
} from "../src/lib/support-kb-rules.ts";

const a = (title: string, body: string, tags: string[] = [], helpful = 0, notHelpful = 0) => ({
  title,
  body,
  tags,
  helpful,
  notHelpful,
});

test("SUP022: article validation", () => {
  assert.match(checkArticle({ title: "abc", body: "x".repeat(40) })!, /title/);
  assert.match(checkArticle({ title: "Reset password", body: "short" })!, /30/);
  assert.match(
    checkArticle({ title: "Reset password", body: "x".repeat(40), category: "nope" })!,
    /category/,
  );
  assert.equal(
    checkArticle({ title: "Reset password", body: "x".repeat(40), category: "technical" }),
    null,
  );
});
test("SUP022: search ranks title above tag above body, drops non-matches", () => {
  const list = [
    a("Fees", "how to reset your password here"),
    a("Reset password", "steps"),
    a("Login help", "steps", ["password"]),
  ];
  const ranked = rankArticles(list, "password");
  assert.deepEqual(
    ranked.map((x) => x.title),
    ["Reset password", "Login help", "Fees"],
  );
  assert.equal(rankArticles(list, "zzzz").length, 0);
  assert.equal(scoreArticle(list[0], " "), 0);
});
test("SUP022: helpful votes only break ties", () => {
  const [x, y] = [a("Exam rules", "b", [], 0, 0), a("Exam rules", "b", [], 50, 0)];
  assert.equal(rankArticles([x, y], "exam")[0], y);
});
test("SUP022: tags are trimmed, lower-cased, de-duplicated and capped", () => {
  assert.deepEqual(normaliseTags([" Wifi ", "wifi", "", "Login"]), ["wifi", "login"]);
  assert.equal(normaliseTags(Array.from({ length: 20 }, (_, i) => "t" + i)).length, 8);
});
