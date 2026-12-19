import test from "node:test";
import assert from "node:assert/strict";
import {
  retentionCutoffs,
  retentionEnforcement,
  retentionSchedule,
} from "../src/lib/retention-schedule.js";

const now = new Date("2026-10-24T00:00:00Z");
test("GOV009: purge cut-offs equal the published schedule (no drift)", () => {
  const env = { RETENTION_FAILED_LOGIN_DAYS: "10" } as NodeJS.ProcessEnv;
  const c = retentionCutoffs(env, now);
  const days = (d: Date) => Math.round((now.getTime() - d.getTime()) / 86_400_000);
  const rules = new Map(retentionSchedule(env).map((r) => [r.key, r.days]));
  assert.equal(days(c.failedLogins), rules.get("failed_logins"));
  assert.equal(days(c.resetTokens), rules.get("reset_tokens"));
  assert.equal(days(c.readNotifications), rules.get("read_notifications"));
  assert.equal(days(c.failedLogins), 10);
});
test("GOV009: academic, financial and audit records are never purged", () => {
  for (const k of ["academic_records", "financial_records", "audit_log"])
    assert.equal(retentionSchedule().find((r) => r.key === k)?.action, "kept");
});
test("GOV009: a switched-off scheduler is reported, not hidden", () => {
  assert.equal(retentionEnforcement({} as NodeJS.ProcessEnv).enforced, false);
  assert.match(retentionEnforcement({} as NodeJS.ProcessEnv).message, /OFF/);
  assert.equal(
    retentionEnforcement({ REMINDER_SCHEDULER_ENABLED: "true" } as NodeJS.ProcessEnv).enforced,
    true,
  );
});
