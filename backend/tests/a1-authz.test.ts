// Batch A1 — pure-logic regression tests for IAM-001/010/012/015/031 (no database or network).
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideStrict,
  parsePermission,
  violatesSeparationOfDuties,
  isSelfEscalation,
} from "../src/lib/authz-core.js";
import { evaluateAccountState, revalidationConfig } from "../src/lib/account-state.js";

test("strict resolver denies when no row exists (deny-by-default)", () => {
  assert.deepEqual(decideStrict("FINANCE.REFUND_APPROVE", []), {
    allowed: false,
    reason: "NO_GRANT",
  });
});
test("strict resolver allows only on an explicit grant", () => {
  assert.deepEqual(decideStrict("RESULTS.PUBLISH", [{ isGranted: true }]), {
    allowed: true,
    reason: "EXPLICIT_GRANT",
  });
});
test("explicit denial overrides an explicit grant", () => {
  assert.equal(
    decideStrict("RESULTS.PUBLISH", [{ isGranted: true }, { isGranted: false }]).allowed,
    false,
  );
});
test("malformed permission identifiers are rejected, never allowed", () => {
  for (const bad of [
    "",
    "FINANCE",
    "finance.refund",
    "FINANCE.",
    ".READ",
    "A.B",
    "FINANCE.REFUND APPROVE",
    "FINANCE.READ;DROP",
  ]) {
    assert.equal(parsePermission(bad), null, bad);
    assert.equal(decideStrict(bad, [{ isGranted: true }]).allowed, false, bad);
  }
});
test("RESOURCE.ACTION parsing", () => {
  assert.deepEqual(parsePermission("STUDENT_RECORD.CORRECT"), {
    resourceType: "STUDENT_RECORD",
    action: "CORRECT",
  });
});
test("separation of duties: requester cannot approve own request; unknown actors fail closed", () => {
  assert.equal(violatesSeparationOfDuties("u1", "u1"), true);
  assert.equal(violatesSeparationOfDuties("u1", "u2"), false);
  assert.equal(violatesSeparationOfDuties(null, "u2"), true);
  assert.equal(violatesSeparationOfDuties("u1", undefined), true);
});
test("a role cannot grant itself a permission", () => {
  assert.equal(isSelfEscalation("REGISTRAR", "REGISTRAR", true), true);
  assert.equal(isSelfEscalation("SUPER_ADMIN", "REGISTRAR", true), false);
  assert.equal(isSelfEscalation("REGISTRAR", "REGISTRAR", false), false);
});
test("account state: inactive, missing and role-changed accounts invalidate a still-unexpired token", () => {
  assert.equal(evaluateAccountState("TRAINER", { isActive: true, role: "TRAINER" }), "OK");
  assert.equal(evaluateAccountState("TRAINER", { isActive: false, role: "TRAINER" }), "INACTIVE");
  assert.equal(evaluateAccountState("TRAINER", null), "MISSING");
  assert.equal(
    evaluateAccountState("SUPER_ADMIN", { isActive: true, role: "STUDENT" }),
    "ROLE_CHANGED",
  );
});
test("revalidation config defaults: enabled, 30s TTL, fail-closed only in production", () => {
  assert.deepEqual(revalidationConfig({} as NodeJS.ProcessEnv), {
    enabled: true,
    ttlMs: 30000,
    failClosed: false,
  });
  assert.equal(
    revalidationConfig({ AUTH_REVALIDATE_ACCOUNT: "false" } as NodeJS.ProcessEnv).enabled,
    false,
  );
  assert.equal(
    revalidationConfig({ NODE_ENV: "production" } as NodeJS.ProcessEnv).failClosed,
    true,
  );
  assert.equal(
    revalidationConfig({ AUTH_REVALIDATE_TTL_SECONDS: "0" } as NodeJS.ProcessEnv).ttlMs,
    0,
  );
});
