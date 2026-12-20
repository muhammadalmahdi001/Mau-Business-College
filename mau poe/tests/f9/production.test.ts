import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, utimesSync, existsSync } from "node:fs";
import { tmpdir, hostname } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { loadServerConfig } from "../../src/backend/runtime/config";
import { JournalStore } from "../../src/backend/runtime/store";

const SECRET = randomBytes(36).toString("base64");
const prodOk = {
  NODE_ENV: "production",
  POE_SECRET: SECRET,
  POE_PUBLIC_URL: "https://poe.example.ac.ke",
  POE_CORS_ORIGINS: "https://portal.example.ac.ke",
  POE_TRUSTED_PROXIES: "10.0.0.0/8",
  POE_METRICS_TOKEN: randomBytes(24).toString("hex"),
};

test("POE-F9-CFG-001: a complete production configuration is accepted", () => {
  const r = loadServerConfig(prodOk);
  assert.deepEqual(r.errors, []);
});

test("POE-F9-CFG-002: production refuses to start without CORS origins, trusted proxies, a public https address or a metrics token", () => {
  for (const [name, re] of [
    ["POE_CORS_ORIGINS", /POE_CORS_ORIGINS is required/],
    ["POE_TRUSTED_PROXIES", /POE_TRUSTED_PROXIES is required/],
    ["POE_PUBLIC_URL", /POE_PUBLIC_URL is required/],
    ["POE_METRICS_TOKEN", /POE_METRICS_TOKEN is required/],
  ] as const) {
    const env: Record<string, string | undefined> = { ...prodOk };
    delete env[name];
    assert.match(loadServerConfig(env).errors.join("\n"), re, name);
  }
});
test('POE-F9-CFG-003: "none" is an explicit, accepted answer for CORS and proxies (single-origin, no proxy)', () => {
  assert.deepEqual(
    loadServerConfig({ ...prodOk, POE_CORS_ORIGINS: "none", POE_TRUSTED_PROXIES: "none" }).errors,
    [],
  );
});
test("POE-F9-CFG-004: weak or reused secrets are refused in production", () => {
  for (const bad of [
    "a".repeat(48),
    "ChangeMe-ChangeMe-ChangeMe-ChangeMe-12345",
    "abababababababababababababababababababab",
    "password-password-password-password-123456",
  ])
    assert.ok(
      loadServerConfig({ ...prodOk, POE_SECRET: bad }).errors.some((e) => /POE_SECRET/.test(e)),
      bad,
    );
  assert.ok(
    loadServerConfig({ ...prodOk, POE_METRICS_TOKEN: SECRET }).errors.some((e) =>
      /must differ/.test(e),
    ),
  );
});
test("POE-F9-CFG-005: demo seeding and the dev actor header are refused in production, and B2 problems are reported with the variable name", () => {
  const t = loadServerConfig({
    ...prodOk,
    POE_SEED_DEMO: "1",
    POE_ALLOW_DEV_ACTOR: "1",
    POE_STORAGE: "b2",
  }).errors.join("\n");
  assert.match(t, /SEED_DEMO/);
  assert.match(t, /DEV_ACTOR/);
  assert.match(t, /POE_B2_KEY_ID/);
  assert.match(t, /POE_B2_BUCKET/);
  const ok = loadServerConfig({
    ...prodOk,
    POE_STORAGE: "b2",
    POE_B2_KEY_ID: "k",
    POE_B2_APPLICATION_KEY: "s",
    POE_B2_BUCKET: "poe-evidence",
    POE_B2_REGION: "us-west-004",
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.config.b2?.bucket, "poe-evidence");
  assert.match(loadServerConfig(prodOk).warnings.join("\n"), /local/);
});

test("POE-F9-LOCK-001: the lock file names this host and process while open, and is released on close", () => {
  const d = mkdtempSync(join(tmpdir(), "lock-"));
  try {
    const a = new JournalStore({ dir: d });
    const info = JSON.parse(readFileSync(join(d, "LOCK"), "utf8"));
    assert.equal(info.host, hostname());
    assert.equal(info.pid, process.pid);
    a.close();
    assert.ok(!existsSync(join(d, "LOCK")));
    const b = new JournalStore({ dir: d });
    b.close();
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
test("POE-F9-LOCK-002: a lock left by a crashed process on this host is taken over; a live foreign pid is not", () => {
  const d = mkdtempSync(join(tmpdir(), "lock-"));
  try {
    const lp = join(d, "LOCK");
    writeFileSync(lp, JSON.stringify({ pid: 2147483000, host: hostname(), id: "dead" }));
    const a = new JournalStore({ dir: d });
    a.close();
    writeFileSync(lp, JSON.stringify({ pid: 1, host: hostname(), id: "init" }));
    assert.throws(
      () => new JournalStore({ dir: d }),
      (e: any) => e.code === "STORE_LOCKED",
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
test('POE-F9-LOCK-003: a second CONTAINER (different host name, also "pid 1") is refused while its heartbeat is fresh, and may take over only after it stops', () => {
  const d = mkdtempSync(join(tmpdir(), "lock-"));
  try {
    const lp = join(d, "LOCK");
    writeFileSync(lp, JSON.stringify({ pid: process.pid, host: "container-A", id: "other" }));
    assert.throws(
      () => new JournalStore({ dir: d }),
      (e: any) => e.code === "STORE_LOCKED" && /one server per data volume/.test(e.message),
    );
    const old = new Date(Date.now() - 60_000);
    utimesSync(lp, old, old);
    const s = new JournalStore({ dir: d });
    s.close();
    assert.ok(!existsSync(lp));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
test("POE-F9-LOCK-004: the running server keeps its heartbeat fresh", async () => {
  const d = mkdtempSync(join(tmpdir(), "lock-"));
  const s = new JournalStore({ dir: d });
  try {
    const lp = join(d, "LOCK");
    const old = new Date(Date.now() - 20_000);
    utimesSync(lp, old, old);
    await new Promise((r) => setTimeout(r, 5600));
    const { statSync } = await import("node:fs");
    assert.ok(Date.now() - statSync(lp).mtimeMs < 8000, "heartbeat touched the file");
    assert.ok(readFileSync(lp, "utf8").includes(hostname()));
  } finally {
    s.close();
    rmSync(d, { recursive: true, force: true });
  }
});
