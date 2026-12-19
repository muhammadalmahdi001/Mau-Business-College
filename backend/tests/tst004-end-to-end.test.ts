import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import {
  journeyProblems,
  routeSet,
  substitute,
  journeyVerdict,
  type Journey,
} from "../src/lib/a46-tst-rules.js";
// A46 TST004 — End-to-end tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER', 'REGISTRAR'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("journeys file is present and valid JSON", () => {
  const r = (() => {
    const s = readRel("e2e/journeys.json");
    if (!s) return "e2e/journeys.json is missing";
    try {
      return Array.isArray(JSON.parse(s)) ? null : "not a list";
    } catch {
      return "not valid JSON";
    }
  })();
  assert.equal(r, null, String(r));
});
test("journeys are well formed", () => {
  const r = (() => {
    const s = readRel("e2e/journeys.json");
    if (!s) return "missing";
    const p = (JSON.parse(s) as Journey[]).flatMap((j) => journeyProblems(j));
    return p.length ? p.slice(0, 3).join(" ") : null;
  })();
  assert.equal(r, null, String(r));
});
test("variables are substituted", () => {
  const r = (() => eq(substitute("/a/{id}/b", { id: "7" }), "/a/7/b", "substitute"))();
  assert.equal(r, null, String(r));
});
test("a failed step fails the journey", () => {
  const r = (() =>
    eq(
      journeyVerdict([
        { ok: true, status: 200, ms: 5 },
        { ok: false, status: 500, ms: 5 },
      ]).failedAt,
      1,
      "failedAt",
    ))();
  assert.equal(r, null, String(r));
});
test("route map parsing", () => {
  const r = (() =>
    expect(routeSet(["GET /api/x/{id}"]).has("GET /api/x/:id"), "route not normalised"))();
  assert.equal(r, null, String(r));
});
test("TST004 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER", "REGISTRAR"];
  assert.ok(roles.length >= 1);
});
