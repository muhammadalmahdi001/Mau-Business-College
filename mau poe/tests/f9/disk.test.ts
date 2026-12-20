import { test } from "node:test";
import assert from "node:assert/strict";
import { boot, tmpDir } from "../b5/harness";

test("POE-F9-DISK-001: health supervision reports a nearly-full disk as a failure with the percentage, and is healthy when the threshold is met", async () => {
  const env = await boot({ dataDir: tmpDir() });
  try {
    const ok = await env.call<any>("POE-AUTO-018", { minFreeDiskPct: 0 });
    assert.equal(ok.checks.find((c: any) => c.name === "disk_space").ok, true);
    env.tick(60_000);
    const full = await env.call<any>("POE-AUTO-018", { minFreeDiskPct: 100.5 });
    const d = full.checks.find((c: any) => c.name === "disk_space");
    assert.equal(d.ok, false);
    assert.match(JSON.stringify(d), /% disk free/);
    assert.notEqual(full.status, "healthy");
  } finally {
    env.close();
  }
});
