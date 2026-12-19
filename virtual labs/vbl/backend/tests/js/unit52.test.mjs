import test from "node:test";
import assert from "node:assert/strict";
import * as h from "../../vbl/static/app/helpers52.js";

test("connector body: ints, lists, json, bool, secrets left out when blank", () => {
  const b = h.connectorBody("OIDC", {
    issuer: "https://idp.example",
    client_id: "c",
    redirect_uri: "https://x/app/",
    allowed_domains: "a.test, b.test",
    role_map: '{"s":"trainer"}',
    auto_create: "yes",
    client_secret: "  ",
    enabled: "yes",
  });
  assert.deepEqual(b.config.allowed_domains, ["a.test", "b.test"]);
  assert.deepEqual(b.config.role_map, { s: "trainer" });
  assert.equal(b.config.auto_create, true);
  assert.deepEqual(b.secrets, {});
  assert.equal(b.enabled, true);
  assert.equal(
    h.connectorBody("MODEL", { provider: "openai", model: "m", max_tokens: "300", api_key: "k" })
      .config.max_tokens,
    300,
  );
  assert.throws(() => h.connectorBody("MODEL", { max_tokens: "3.5" }), /whole number/);
  assert.throws(() => h.connectorBody("OIDC", { role_map: "[1]" }), /object/);
  assert.throws(() => h.connectorBody("OIDC", { role_map: "{x" }), /JSON/);
  assert.throws(() => h.connectorBody("NOPE", {}), /Choose/);
});
test("connector body: a blank clears only a setting that had a value; a ticked box clears a secret", () => {
  const b = h.connectorBody(
    "ZOOM",
    { api_base: "", client_id: "c", clear_client_secret: "yes" },
    { config: { api_base: "https://z" } },
  );
  assert.equal(b.config.api_base, "");
  assert.equal(b.config.account_id, undefined);
  assert.deepEqual(b.secrets, { client_secret: "" });
});
test("gaps: sandbox payment needs no secrets, the real provider does", () => {
  assert.deepEqual(
    h.connectorGaps("PAYMENT", { config: { provider: "SANDBOX" }, secrets_set: [] }),
    [],
  );
  assert.equal(
    h.connectorGaps("PAYMENT", { config: { provider: "DARAJA" }, secrets_set: ["passkey"] }).length,
    2,
  );
  assert.ok(
    h
      .connectorGaps("MODEL", { config: { provider: "anthropic" }, secrets_set: [] })
      .includes("Model name"),
  );
});
test("oidc return: code and state, or an error, or nothing", () => {
  assert.deepEqual(h.oidcReturn("?code=a&state=b"), { code: "a", state: "b" });
  assert.equal(h.oidcReturn("?error=access_denied").error, "access_denied");
  assert.equal(h.oidcReturn("?code=a"), null);
  assert.equal(h.oidcReturn(""), null);
});
test("payment body: Kenyan numbers, minor units, never more than owed", () => {
  const b = h.paymentBody(
    { invoice_id: "i", phone: "0712 345 678", amount: "1.50" },
    { outstanding_minor: 500 },
    "KES",
  );
  assert.equal(b.amount_minor, 150);
  assert.ok(b.idempotency_key.length >= 8);
  assert.throws(() => h.paymentBody({ invoice_id: "i", phone: "123" }), /Kenyan/);
  assert.throws(
    () =>
      h.paymentBody(
        { invoice_id: "i", phone: "0712345678", amount: "9" },
        { outstanding_minor: 500 },
      ),
    /more than/,
  );
  assert.throws(() => h.paymentBody({ phone: "0712345678" }), /invoice/);
  assert.equal(h.paymentBody({ invoice_id: "i", phone: "0712345678" }).amount_minor, undefined);
});
test("payment moves", () => {
  assert.deepEqual(h.payMoves({ status: "PENDING", provider: "SANDBOX" }), ["refresh", "answer"]);
  assert.deepEqual(h.payMoves({ status: "PENDING", provider: "DARAJA" }), ["refresh"]);
  assert.deepEqual(h.payMoves({ status: "PAID", receipt_id: null }), ["retry"]);
  assert.deepEqual(h.payMoves({ status: "PAID", receipt_id: "r" }), []);
});
test("fine policy and ISBN", () => {
  assert.deepEqual(
    h.finePolicyBody({ per_day: "0.50", cap: "5", grace_days: "1", block_at: "2" }),
    { per_day_minor: 50, cap_minor: 500, grace_days: 1, currency: "KES", block_at_minor: 200 },
  );
  assert.throws(() => h.finePolicyBody({ per_day: "1", cap: "0.50" }), /less than/);
  assert.throws(() => h.finePolicyBody({ per_day: "x", cap: "1" }), /late day/);
  assert.equal(h.isbnCheck("0-306-40615-2"), "0306406152");
  assert.equal(h.isbnCheck("9780306406157"), "9780306406157");
  assert.equal(h.isbnCheck("9780306406158"), null);
  assert.deepEqual(h.fineMoves({ status: "OPEN" }), ["PAID", "WAIVED"]);
  assert.deepEqual(h.fineMoves({ status: "PAID" }), []);
});
test("references: the proposer cannot verify; source must be https", () => {
  assert.deepEqual(h.refMoves({ status: "PROPOSED", proposed_by: "u1" }, { user_id: "u1" }), [
    "reject",
  ]);
  assert.deepEqual(h.refMoves({ status: "PROPOSED", proposed_by: "u1" }, { user_id: "u2" }), [
    "verify",
    "reject",
  ]);
  assert.deepEqual(h.refMoves({ status: "VERIFIED" }, {}), ["retire"]);
  assert.throws(
    () =>
      h.referenceBody({
        mapping_id: "m",
        reference_code: "a",
        document_title: "b",
        edition: "c",
        source_url: "http://x",
      }),
    /https/,
  );
});
test("rubric map: both or neither, whole points, each portal criterion once", () => {
  const crit = [
    { id: "a", description: "A" },
    { id: "b", description: "B" },
  ];
  assert.deepEqual(h.rubricMapItems(crit, { "pid-a": "p1", "pts-a": "40" }), [
    { criterion_id: "a", portal_criterion_id: "p1", max_points: 40 },
  ]);
  assert.throws(() => h.rubricMapItems(crit, { "pid-a": "p1" }), /both/);
  assert.throws(() => h.rubricMapItems(crit, { "pid-a": "p", "pts-a": "0" }), /1 to 1000/);
  assert.throws(
    () => h.rubricMapItems(crit, { "pid-a": "p", "pts-a": "1", "pid-b": "p", "pts-b": "1" }),
    /twice/,
  );
  assert.throws(() => h.rubricMapItems(crit, {}), /at least one/);
});
test("attendance helpers", () => {
  assert.equal(h.stripDataUrl("data:text/csv;base64,QUJD"), "QUJD");
  assert.equal(h.minPresent(""), undefined);
  assert.equal(h.minPresent("30"), 30);
  assert.throws(() => h.minPresent("500"), /1 to 240/);
  assert.ok(h.reportProblem(null));
  assert.ok(h.reportProblem({ size: 9e6 }));
  assert.equal(h.reportProblem({ size: 10 }), "");
});
