import test from "node:test";
import assert from "node:assert/strict";
import { checkEnv } from "../src/lib/env.js";

const base = {
  DATABASE_URL: "postgresql://u:p@h/db",
  FRONTEND_ORIGIN: "https://portal.example.ac.ke",
  JWT_SECRET: "x".repeat(40),
  SUPABASE_URL: "https://a.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
  SUPABASE_STORAGE_BUCKET: "b",
  TRUST_PROXY: "1",
} as NodeJS.ProcessEnv;
const keys = (env: NodeJS.ProcessEnv, level: string) =>
  checkEnv(env)
    .filter((i) => i.level === level)
    .map((i) => i.key);

test("virtual lab url without secrets is an error in production and a warning elsewhere", () => {
  const env = { ...base, VBL_INTEGRATION_URL: "https://lab.example.ac.ke" };
  assert.ok(keys({ ...env, NODE_ENV: "production" }, "error").includes("PORTAL_WEBHOOK_SECRET"));
  assert.ok(keys({ ...env, NODE_ENV: "production" }, "error").includes("PORTAL_SSO_SECRET"));
  assert.ok(keys({ ...env, NODE_ENV: "development" }, "warn").includes("PORTAL_SSO_SECRET"));
});
test("short or placeholder secrets are rejected in production", () => {
  const env = {
    ...base,
    NODE_ENV: "production",
    VBL_INTEGRATION_URL: "https://lab.example.ac.ke",
    PORTAL_WEBHOOK_SECRET: "short",
    PORTAL_SSO_SECRET: "y".repeat(40),
    INTEGRATION_SECRET_ENCRYPTION_KEY: "k",
  };
  assert.deepEqual(keys(env, "error"), ["PORTAL_WEBHOOK_SECRET"]);
});
test("no virtual lab url means no virtual lab checks", () => {
  assert.deepEqual(keys({ ...base, NODE_ENV: "production" }, "error"), []);
});
test("bad url is an error", () => {
  assert.ok(keys({ ...base, VBL_INTEGRATION_URL: "lab" }, "error").includes("VBL_INTEGRATION_URL"));
});

import { effectivePolicy } from "../src/lib/security-config.js";
test("effective policy shows defaults and configured values", () => {
  const d = Object.fromEntries(effectivePolicy({} as NodeJS.ProcessEnv).map((p) => [p.key, p]));
  assert.equal(d.password_min_length.value, "10 characters");
  assert.equal(d.password_min_length.source, "default");
  assert.equal(d.lockout_failures.value, "5");
  assert.equal(d.session_length.value, "720 minutes");
  const c = Object.fromEntries(
    effectivePolicy({
      PASSWORD_MIN_LENGTH: "14",
      LOGIN_MAX_FAILURES: "3",
      SESSION_TTL_MINUTES: "60",
    } as unknown as NodeJS.ProcessEnv).map((p) => [p.key, p]),
  );
  assert.equal(c.password_min_length.value, "14 characters");
  assert.equal(c.password_min_length.source, "configured");
  assert.equal(c.lockout_failures.value, "3");
  assert.equal(c.session_length.value, "60 minutes");
});
test("invalid policy values fall back to the default the code really uses", () => {
  const d = Object.fromEntries(
    effectivePolicy({
      PASSWORD_MIN_LENGTH: "4",
      SESSION_TTL_MINUTES: "99999",
      BCRYPT_ROUNDS: "40",
    } as unknown as NodeJS.ProcessEnv).map((p) => [p.key, p]),
  );
  assert.equal(d.password_min_length.value, "10 characters");
  assert.equal(d.session_length.value, "99999 minutes"); // what routes/auth.ts really applies; the checks warn about it
  assert.equal(d.password_hash_cost.value, "12 rounds");
});
