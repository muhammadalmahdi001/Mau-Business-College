// A19 (ADM019) — saved retention days win over environment, which wins over defaults. Pure.
import test from "node:test";
import assert from "node:assert/strict";
import { applyRetentionSetting } from "../src/lib/retention-schedule.js";

test("saved days override env; unset fields leave env alone; input is not mutated", () => {
  const env = {
    RETENTION_FAILED_LOGIN_DAYS: "30",
    RETENTION_RESET_TOKEN_DAYS: "7",
    OTHER: "x",
  } as NodeJS.ProcessEnv;
  const out = applyRetentionSetting(env, { failedLoginDays: 90, readNotificationDays: 400 });
  assert.equal(out.RETENTION_FAILED_LOGIN_DAYS, "90");
  assert.equal(out.RETENTION_RESET_TOKEN_DAYS, "7");
  assert.equal(out.RETENTION_READ_NOTIFICATION_DAYS, "400");
  assert.equal(out.OTHER, "x");
  assert.equal(env.RETENTION_FAILED_LOGIN_DAYS, "30");
});
test("an empty setting changes nothing", () =>
  assert.deepEqual(applyRetentionSetting({ A: "1" } as NodeJS.ProcessEnv, {}), { A: "1" }));
