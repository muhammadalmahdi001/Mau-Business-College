import test from "node:test";
import assert from "node:assert/strict";
import { authorizeProblem, pkceChallenge, poeRole, redirectWith } from "../src/lib/poe-contract.js";

const client = { id: "mau-poe", redirectUris: ["https://poe.example/api/poe/auth/sso/callback"] };
const good = {
  response_type: "code", client_id: "mau-poe", redirect_uri: "https://poe.example/api/poe/auth/sso/callback",
  scope: "openid profile", state: "s", code_challenge: pkceChallenge("v".repeat(50)), code_challenge_method: "S256",
};
test("portal roles map to POE role families", () => {
  assert.equal(poeRole("STUDENT"), "student");
  assert.equal(poeRole("TRAINER"), "trainer");
  assert.equal(poeRole("ICT_ADMIN"), "admin");
  assert.equal(poeRole("QA_OFFICER"), "auditor");
  assert.equal(poeRole("REGISTRAR"), "registrar");
  assert.equal(poeRole("FINANCE_OFFICER"), null);
  assert.equal(poeRole("APPLICANT"), null);
});
test("authorize request: good passes, wrong client/redirect are fatal, missing PKCE is an OAuth error", () => {
  assert.equal(authorizeProblem(good, client), null);
  assert.equal(authorizeProblem({ ...good, client_id: "x" }, client)?.fatal, true);
  assert.equal(authorizeProblem({ ...good, redirect_uri: "https://evil.example/cb" }, client)?.fatal, true);
  const p = authorizeProblem({ ...good, code_challenge_method: "plain" }, client);
  assert.equal(p?.fatal, false);
  assert.equal(p?.error, "invalid_request");
});
test("redirect carries code and state", () => {
  const u = new URL(redirectWith(good.redirect_uri, { code: "c1", state: "s" }));
  assert.equal(u.searchParams.get("code"), "c1");
  assert.equal(u.searchParams.get("state"), "s");
});
