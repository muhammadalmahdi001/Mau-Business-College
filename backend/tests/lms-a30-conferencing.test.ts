import test from "node:test";
import assert from "node:assert/strict";
import { conferencingStatus, parseBbbRoot } from "../src/lib/conferencing-rules.ts";

test("LIVE036: unset provider lists what is missing and is not configured", () => {
  const s = conferencingStatus({});
  assert.equal(s.configured, false);
  assert.equal(s.problems.length, 2);
});
test("LIVE036: good config has no problems; the secret never appears in the result", () => {
  const s = conferencingStatus({
    BBB_SERVER_URL: "https://bbb.example.ke/bigbluebutton",
    BBB_SHARED_SECRET: "a".repeat(32),
    BBB_CHECKSUM_ALGORITHM: "SHA256",
  });
  assert.equal(s.configured, true);
  assert.deepEqual(s.problems, []);
  assert.equal(s.algorithm, "sha256");
  assert.doesNotMatch(JSON.stringify(s), /aaaa/);
});
test("LIVE036: http, short secrets, embedded credentials and bad algorithms are flagged", () => {
  const s = conferencingStatus({
    BBB_SERVER_URL: "http://u:p@bbb.example.ke",
    BBB_SHARED_SECRET: "short",
    BBB_CHECKSUM_ALGORITHM: "md5",
  });
  assert.equal(s.problems.length, 4);
  assert.match(
    conferencingStatus({ BBB_SERVER_URL: "not a url", BBB_SHARED_SECRET: "x".repeat(20) })
      .problems[0],
    /valid URL/,
  );
});
test("LIVE036: BBB root response parsing", () => {
  assert.deepEqual(
    parseBbbRoot("<response><returncode>SUCCESS</returncode><version>2.0</version></response>"),
    { ok: true, version: "2.0" },
  );
  assert.equal(parseBbbRoot("<html>nginx</html>").ok, false);
});
