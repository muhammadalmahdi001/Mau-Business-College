// The core security RULES of the event exchange, each asserted on a lite gateway (no labs) so the suite is fast enough to be used by the
// Also covers: INT-187 (this is the suite the mutation tester runs; tools/quality/mutate.mjs breaks 30 rules and requires a failure here or in the unit suites).
// mutation tester (tools/quality/mutate.mjs): if someone breaks a rule, one of these tests must fail.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startLite, envelope } from "../helpers/lite.mjs";
let L;
before(async () => {
  L = await startLite({ env: { MAU_REPLAY_WINDOW_SEC: "60" } });
  L.addIdentity("mp_s");
  L.addIdentity("mp_other", "OTHER");
  L.addIdentity("mp_a", "DEMO", "assessor");
});
after(async () => {
  await L.stop();
});
const res = (o = {}) => ({
  unified_id: "mp_s",
  source_assessment_id: `A-${Math.random().toString(36).slice(2)}`,
  result_kind: "practice",
  score: 3,
  max_score: 5,
  official: false,
  ...o,
});
const ev = (data, o = {}) => envelope("assessment.result", data, o);
test("RULE: an unsigned, mis-signed or stale request is refused", async () => {
  assert.equal(
    (
      await L.call("/api/v1/integration/events", {
        method: "POST",
        body: ev(res()),
        headers: { "X-Mau-Source": "vbl" },
      })
    ).status,
    401,
    "unsigned",
  );
  assert.equal(
    (await L.publish("vbl", ev(res()), { secret: "x".repeat(48) })).status,
    401,
    "wrong secret",
  );
  assert.equal(
    (await L.publish("vbl", ev(res()), { ts: Math.floor(Date.now() / 1000) - 3600 })).status,
    401,
    "stale timestamp",
  );
  assert.equal((await L.publish("vbl", ev(res()))).status, 202, "a correct request is accepted");
});
test("RULE: the same signed request cannot be replayed", async () => {
  const s = L.signed("vbl", ev(res()));
  const a = await L.call("/api/v1/integration/events", {
      method: "POST",
      headers: s.headers,
      raw: s.body,
    }),
    b = await L.call("/api/v1/integration/events", {
      method: "POST",
      headers: s.headers,
      raw: s.body,
    });
  assert.equal(a.status, 202);
  assert.equal(b.status, 409);
});
test("RULE: only the portal may issue official results, and portal results must be official", async () => {
  assert.equal(
    (await L.publish("vbl", ev(res({ official: true, result_kind: "summative", unit_ref: "U1" }))))
      .status,
    403,
  );
  assert.equal(
    (
      await L.publish(
        "vtl",
        ev(res({ official: true, result_kind: "summative" }), { source: "vtl" }),
      )
    ).status,
    403,
  );
  assert.equal(
    (await L.publish("portal", ev(res({ official: false }), { source: "portal" }))).status,
    422,
  );
});
test("RULE: a source may only publish the event types it is the authority for", async () => {
  const unit = envelope(
    "unit.reference",
    { code: "X1", title: "x", programme_code: "P1", labs: ["vbl"] },
    { source: "vtl" },
  );
  assert.equal((await L.publish("vtl", unit)).status, 403);
  assert.equal(
    (await L.publish("vbl", { ...ev(res()), source: "vtl" })).status,
    403,
    "the envelope source must match the authenticated source",
  );
});
test("RULE: unknown identities and identities of another institution are refused", async () => {
  assert.equal((await L.publish("vbl", ev(res({ unified_id: "mp_nobody" })))).status, 422);
  assert.equal((await L.publish("vbl", ev(res({ unified_id: "mp_other" })))).status, 403);
});
test("RULE: only an active assessor decides competence, never on themselves, and a practice result cannot carry a competency outcome", async () => {
  L.addIdentity("mp_self", "DEMO", "assessor");
  const at = new Date().toISOString(),
    dec = (o) =>
      res({
        result_kind: "competency_decision",
        outcome: "competent",
        competency_ref: "C1",
        decided_at: at,
        ...o,
      });
  L.addIdentity("mp_s3", "DEMO", "student");
  assert.equal(
    (await L.publish("vbl", ev(dec({ assessor_unified_id: "mp_s3" })))).status,
    403,
    "a student is not an assessor (a DIFFERENT student, so the self-assessment rule is not what refuses it)",
  );
  assert.equal(
    (await L.publish("vbl", ev(dec({ unified_id: "mp_self", assessor_unified_id: "mp_self" }))))
      .status,
    403,
    "nobody assesses themselves",
  );
  assert.equal(
    (await L.publish("vbl", ev(res({ outcome: "competent" })))).status,
    422,
    "practice results carry no competency outcome",
  );
  const good = await L.publish("vbl", ev(dec({ assessor_unified_id: "mp_a" })));
  assert.equal(good.status, 202, JSON.stringify(good.json));
});
test("RULE: evidence versions are gapless and a version cannot change its hash", async () => {
  const e = (v, h, id) =>
    envelope(
      "evidence.reference",
      {
        unified_id: "mp_s",
        source_evidence_id: "EV-1",
        version: v,
        sha256: h.repeat(64),
        submitted_at: new Date().toISOString(),
      },
      { id },
    );
  assert.equal((await L.publish("vbl", e(1, "a"))).status, 202);
  assert.equal((await L.publish("vbl", e(3, "b"))).status >= 400, true, "version gap");
  assert.equal(
    (await L.publish("vbl", e(1, "c"))).status >= 400,
    true,
    "same version, different hash",
  );
  assert.equal((await L.publish("vbl", e(2, "d"))).status, 202);
});
test("RULE: an event id cannot be reused with different content", async () => {
  const id = "ev-fixed-" + Date.now();
  assert.equal((await L.publish("vbl", ev(res(), { id }))).status, 202);
  const b = await L.publish("vbl", ev(res({ score: 4 }), { id }));
  assert.ok(b.status === 409 || b.status === 422, `status ${b.status}`);
});
test("RULE: the audit chain still verifies after all of the above", () => {
  assert.ok(L.gw.audit.verify().ok);
});
