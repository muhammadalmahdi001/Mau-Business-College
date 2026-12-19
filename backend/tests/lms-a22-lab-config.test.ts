import test from "node:test";
import assert from "node:assert/strict";
import { labUrlProblem, resolveLabUrl } from "../src/integration/lab-config-rules.js";

test("DEV006: lab address validation", () => {
  assert.equal(labUrlProblem("https://lab.example.org", true), null);
  assert.equal(labUrlProblem("http://localhost:4100", false), null);
  assert.match(labUrlProblem("http://lab.example.org", true) ?? "", /https/);
  assert.match(labUrlProblem("https://user:pw@lab.example.org", false) ?? "", /secrets/);
  assert.match(labUrlProblem("https://lab.example.org/?token=abc", false) ?? "", /query/);
  assert.ok(labUrlProblem("not a url", false));
  assert.ok(labUrlProblem("ftp://lab.example.org", false));
});
test("DEV006: saved address wins over env, trailing slash trimmed, none when neither", () => {
  assert.deepEqual(resolveLabUrl({ baseUrl: "https://a.org/" }, "https://env.org"), {
    url: "https://a.org",
    source: "setting",
  });
  assert.deepEqual(resolveLabUrl({}, "https://env.org/"), {
    url: "https://env.org",
    source: "env",
  });
  assert.deepEqual(resolveLabUrl(undefined, undefined), { url: null, source: "none" });
  assert.deepEqual(resolveLabUrl({ baseUrl: "  " }, undefined), { url: null, source: "none" });
});
