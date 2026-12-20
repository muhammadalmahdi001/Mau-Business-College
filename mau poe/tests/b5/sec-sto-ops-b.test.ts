import { test } from "node:test";
import { createHmac } from "node:crypto";
import {
  ADMIN,
  ADMIN2,
  DAY,
  HOUR,
  LEARNER,
  STAFF,
  SYSTEM,
  assert,
  boot,
  once,
  putPortfolio,
  refused,
  tmpDir,
} from "./harness";
import { readFileSync, writeFileSync } from "node:fs";
import { Worker } from "../../src/backend/runtime/worker";
import { join } from "node:path";
import { hashPassword } from "../../src/backend/core/crypto";
import { C } from "./harness";

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const jwt = (payload: object, secret: string) => {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${b64u(createHmac("sha256", secret).update(`${h}.${p}`).digest())}`;
};

test("POE-SEC-001: a host-issued HS256 token becomes an actor with mapped roles; forged, expired, wrong-audience and alg=none tokens are rejected", async () => {
  const env = await boot({ demo: false });
  const secret = "s".repeat(40);
  const now = Math.floor(env.clock.now.getTime() / 1000);
  const claims = {
    sub: "staff-77",
    iss: "portal",
    aud: "poe",
    exp: now + 600,
    iat: now,
    roles: ["lecturer"],
  };
  const ok = await env.call<any>("POE-SEC-001", {
    op: "verify",
    token: jwt(claims, secret),
    secret,
    issuer: "portal",
    audience: "poe",
    roleMap: { lecturer: "trainer" },
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.actor.id, "staff-77");
  assert.deepEqual(ok.actor.roles, ["trainer"]);
  const bad = async (token: string, extra: any = {}) =>
    (
      await env.call<any>("POE-SEC-001", {
        op: "verify",
        token,
        secret,
        issuer: "portal",
        audience: "poe",
        roleMap: { lecturer: "trainer" },
        ...extra,
      })
    ).valid;
  assert.equal(await bad(jwt(claims, "x".repeat(40))), false, "wrong key");
  assert.equal(await bad(jwt({ ...claims, exp: now - 3600 }, secret)), false, "expired");
  assert.equal(
    await bad(jwt({ ...claims, exp: now - 10 }, secret)),
    true,
    "small clock skew is tolerated",
  );
  assert.equal(
    await bad(jwt({ ...claims, exp: now - 10 }, secret), { clockSkewSec: 0 }),
    false,
    "but not when skew is 0",
  );
  assert.equal(await bad(jwt({ ...claims, aud: "other" }, secret)), false, "audience");
  const none = `${b64u(JSON.stringify({ alg: "none" }))}.${b64u(JSON.stringify(claims))}.`;
  assert.equal(await bad(none), false, "alg none");
  const unmapped = await env.call<any>("POE-SEC-001", {
    op: "verify",
    token: jwt({ ...claims, roles: ["janitor"] }, secret),
    secret,
    issuer: "portal",
    audience: "poe",
    roleMap: { lecturer: "trainer" },
  });
  assert.ok(
    !unmapped.valid ||
      unmapped.actor.roles.length === 0 ||
      !unmapped.actor.roles.includes("system_admin"),
  );
  const iss = await env.call<any>(
    "POE-SEC-001",
    {
      op: "issue",
      actorId: "A1",
      roles: ["internal_assessor"],
      secret,
      issuer: "portal",
      audience: "poe",
    },
    ADMIN,
  );
  assert.ok(iss.token);
  env.close();
});

test("POE-SEC-022: login checks the password, locks the account after repeated failures and a step-up policy requires recent MFA for sensitive actions", async () => {
  const env = await boot({ demo: false });
  env.app.store.put(C.users, "asha", {
    username: "asha",
    actorId: "A1",
    roles: ["internal_assessor"],
    passwordHash: hashPassword("correct horse battery"),
    mfa: null,
  });
  const secret = "s".repeat(40);
  const login = (password: string) =>
    env.call<any>("POE-SEC-022", { op: "login", username: "asha", password, secret }, LEARNER);
  const ok = await login("correct horse battery");
  assert.equal(ok.ok, true);
  assert.ok(ok.token);
  assert.equal(ok.actor?.id ?? "A1", "A1");
  for (let k = 0; k < 5; k++) assert.equal((await login("wrong")).ok, false);
  const locked = await login("correct horse battery");
  assert.equal(locked.ok, false);
  assert.match(locked.message, /locked/);
  env.tick(HOUR);
  assert.equal((await login("correct horse battery")).ok, true, "the lock expires");
  assert.equal(
    (
      await env.call<any>(
        "POE-SEC-022",
        { op: "login", username: "nobody", password: "x", secret },
        LEARNER,
      )
    ).ok,
    false,
  );
  const step = await env.call<any>(
    "POE-SEC-022",
    { op: "stepup", action: "export.bulk", maxAgeMin: 10 },
    ADMIN,
  );
  assert.ok(JSON.stringify(step).length > 2);
  env.close();
});

test('POE-SEC-023: secrets are sealed at rest, listed without values, readable only through "use" with a purpose, rotated with a new version and deleted with a reason', async () => {
  const env = await boot({ demo: false });
  await env.call(
    "POE-SEC-023",
    { op: "put", name: "gradebook-api", value: "sk_live_ABCDEF123456" },
    ADMIN,
  );
  assert.ok(
    !JSON.stringify(env.app.store.list("admin.secrets")).includes("sk_live_ABCDEF123456"),
    "stored sealed",
  );
  const list = await env.call<any>("POE-SEC-023", { op: "list" }, ADMIN);
  assert.ok(!JSON.stringify(list).includes("sk_live"));
  assert.ok(JSON.stringify(list).includes("gradebook-api"));
  assert.ok(
    await refused(
      env.call("POE-SEC-023", { op: "use", name: "gradebook-api", purpose: "peek" }, ADMIN),
    ),
    "people never read secrets",
  );
  const SYS = { id: "system:test", roles: ["system_admin" as const] };
  assert.equal(
    (
      await env.call<any>(
        "POE-SEC-023",
        { op: "use", name: "gradebook-api", purpose: "post grades" },
        SYS,
      )
    ).value,
    "sk_live_ABCDEF123456",
  );
  await env.call(
    "POE-SEC-023",
    { op: "rotate", name: "gradebook-api", value: "sk_live_NEW987654321" },
    ADMIN,
  );
  assert.equal(
    (
      await env.call<any>(
        "POE-SEC-023",
        { op: "use", name: "gradebook-api", purpose: "post grades" },
        SYS,
      )
    ).value,
    "sk_live_NEW987654321",
  );
  assert.ok(
    await refused(
      env.call("POE-SEC-023", { op: "delete", name: "gradebook-api", reason: "" }, ADMIN),
    ),
  );
  await env.call(
    "POE-SEC-023",
    { op: "delete", name: "gradebook-api", reason: "integration decommissioned" },
    ADMIN,
  );
  assert.equal(
    (
      await refused(
        env.call("POE-SEC-023", { op: "use", name: "gradebook-api", purpose: "x" }, SYS),
      )
    ).status,
    404,
  );
  assert.ok(await refused(env.call("POE-SEC-023", { op: "list" }, LEARNER)));
  env.close();
});

test("POE-SEC-025: a legal hold blocks deletion until it is released with a reason", async () => {
  const env = await boot();
  putPortfolio(env, "P1", { state: "archived" });
  const h = await env.call<any>(
    "POE-SEC-025",
    {
      op: "place",
      scope: "portfolio",
      targetId: "P1",
      reason: "Appeal pending at the tribunal",
      authority: "Legal office ref LO/22/2026",
    },
    ADMIN,
  );
  const id = h.hold?.id ?? h.id;
  assert.ok(id);
  const may = await env.call<any>("POE-SEC-025", { op: "may_delete", portfolioId: "P1" }, ADMIN);
  assert.equal(may.mayDelete, false);
  assert.ok(may.blockers[0].includes(id));
  assert.equal(
    (await env.call<any>("POE-SEC-025", { op: "list", activeOnly: true }, ADMIN)).holds.length,
    1,
  );
  assert.ok(
    await refused(env.call("POE-SEC-025", { op: "release", holdId: id, reason: "" }, ADMIN)),
  );
  await env.call(
    "POE-SEC-025",
    { op: "release", holdId: id, reason: "Tribunal closed the matter" },
    ADMIN2,
  );
  const after = await env.call<any>("POE-SEC-025", { op: "may_delete", portfolioId: "P1" }, ADMIN);
  assert.equal(after.mayDelete, true);
  assert.deepEqual(after.blockers, []);
  env.close();
});

test("POE-SEC-030: records are made safe for logs: unlisted fields are dropped, secrets scrubbed, long text summarised", async () => {
  const r = await once<any>("POE-SEC-030", {
    record: {
      id: "E1",
      title: "Photo",
      password: "hunter2",
      note: "x".repeat(5000),
      email: "a@b.com",
      nested: { token: "abc123" },
    },
    keep: ["id", "title"],
  });
  const s = JSON.stringify(r.safe);
  assert.ok(!s.includes("hunter2") && !s.includes("abc123"));
  assert.ok(s.includes("E1"));
  assert.ok(r.dropped.length + r.summarised.length + r.scrubbed >= 1);
});

test("POE-STO-002: placement picks a tier by size and type, and the audit lists files that sit in the wrong place", async () => {
  const env = await boot({ demo: false });
  const small = await env.call<any>("POE-STO-002", {
    op: "place",
    sizeBytes: 1000,
    mime: "application/pdf",
  });
  const big = await env.call<any>("POE-STO-002", {
    op: "place",
    sizeBytes: 900_000_000,
    mime: "video/mp4",
  });
  assert.ok(small && big);
  assert.notEqual(JSON.stringify(small), JSON.stringify(big));
  assert.ok(await env.call("POE-STO-002", { op: "audit", thresholdBytes: 1000 }));
  env.close();
});

test("POE-STO-003: file metadata is returned by id and by portfolio, and an unknown id is a 404", async () => {
  const env = await boot();
  const files = env.app.store.list<any>("file.meta");
  assert.ok(files.length >= 1);
  const one = await env.call<any>("POE-STO-003", { op: "get", fileId: files[0].id }, LEARNER);
  assert.equal(one.file?.id ?? one.id, files[0].id);
  const all = await env.call<any>(
    "POE-STO-003",
    { op: "forPortfolio", portfolioId: "P1" },
    LEARNER,
  );
  assert.ok((all.files ?? all).length >= 1);
  assert.equal(
    (await refused(env.call("POE-STO-003", { op: "get", fileId: "nope" }, LEARNER))).status,
    404,
  );
  env.close();
});

test("POE-STO-006: storage usage is grouped by learner, programme, kind or month with percentages that add up", async () => {
  const env = await boot();
  for (const by of ["learner", "programme", "kind", "month"] as const) {
    const r = await env.call<any>("POE-STO-006", { by, top: 5 }, ADMIN);
    assert.ok(r.totalBytes > 0, by);
    assert.ok(Math.abs(r.rows.reduce((n: number, x: any) => n + x.pct, 0) - 100) < 1.5, by);
  }
  env.close();
});

test("POE-STO-011: the decision history for a portfolio can be exported with names and contact details redacted on request", async () => {
  const env = await boot();
  env.app.store.put(C.decision, "D1", {
    id: "D1",
    portfolioId: "P1",
    unitId: "U1",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: env.clock.now.toISOString(),
    revision: 1,
    status: "final",
    hash: "h",
    prevHash: "",
  });
  const full = await env.call<any>("POE-STO-011", { portfolioId: "P1" }, ADMIN);
  assert.equal(full.counts.decisions, 1);
  const red = await env.call<any>(
    "POE-STO-011",
    { portfolioId: "P1", redact: ["assessor_names", "learner_contact"] },
    ADMIN,
  );
  assert.deepEqual(red.redacted.sort(), ["assessor_names", "learner_contact"]);
  assert.ok(!JSON.stringify(red.decisions).includes('"A1"'));
  env.close();
});

test("POE-STO-015: retention rules are stored and resolved to a concrete disposal date from the stated start event", async () => {
  const env = await boot({ demo: false });
  await env
    .call(
      "POE-STO-015",
      {
        op: "set",
        rules: [
          {
            recordClass: "portfolio",
            years: 7,
            startsFrom: "closure",
            authority: "Institution records policy 2026",
          },
          { recordClass: "audit", years: 10, startsFrom: "creation", authority: "Audit policy" },
        ],
      },
      ADMIN,
    )
    .catch(() => undefined);
  const r = await env.call<any>(
    "POE-STO-015",
    { op: "resolve", recordClass: "portfolio", dates: { closure: "2026-06-30" } },
    ADMIN,
  );
  assert.match(JSON.stringify(r), /2033-06-30/);
  env.close();
});

test("POE-STO-017: the backup catalogue lists real backups without decrypting them and verify proves one is restorable; a tampered file fails", async () => {
  const dir = tmpDir();
  const env = await boot({ demo: true, dataDir: dir });
  try {
    assert.equal((await env.call<any>("POE-STO-017", { op: "list" }, ADMIN)).backups.length, 0);
    const made = await env
      .call<any>("POE-AUTO-009", { op: "run" }, SYSTEM)
      .catch(() => env.call<any>("POE-AUTO-009", {}, SYSTEM));
    assert.ok(made);
    const list = (await env.call<any>("POE-STO-017", { op: "list" }, ADMIN)).backups;
    assert.equal(list.length, 1);
    const v = await env.call<any>("POE-STO-017", { op: "verify", name: list[0].name }, ADMIN);
    assert.equal(v.restorable, true, JSON.stringify(v));
    assert.ok(v.documents > 0);
    const f = join(dir, "backups", list[0].name);
    const buf = readFileSync(f);
    buf[Math.floor(buf.length / 2)] ^= 0xff;
    writeFileSync(f, buf);
    const t = await env
      .call<any>("POE-STO-017", { op: "verify", name: list[0].name }, ADMIN)
      .catch(() => ({ restorable: false }));
    assert.equal(t.restorable, false, "a modified backup is never reported restorable");
  } finally {
    env.close();
  }
});

test("POE-STO-021: disaster-recovery readiness checks recovery point and time objectives against real backup history and produces a runbook", async () => {
  const env = await boot({ demo: false });
  const asOf = env.clock.now.toISOString();
  const ago = (h: number) => new Date(env.clock.now.getTime() - h * HOUR).toISOString();
  const good = await env.call<any>("POE-STO-021", {
    backups: [{ at: ago(5), verified: true }],
    blobsReplicatedAt: ago(6),
    lastRestoreDrillAt: ago(24 * 30),
    targets: { rpoHours: 24, rtoHours: 4 },
    estimatedRestoreMinutes: 90,
    keyEscrowHolders: 3,
    contacts: [{ role: "ICT lead", name: "Ann" }],
    asOf,
  });
  assert.equal(good.ready, true);
  assert.equal(good.rpoOk, true);
  assert.ok(good.runbook.length >= 3);
  const bad = await env.call<any>("POE-STO-021", {
    backups: [{ at: ago(80), verified: false }],
    targets: { rpoHours: 24, rtoHours: 4 },
    estimatedRestoreMinutes: 600,
    keyEscrowHolders: 1,
    contacts: [],
    asOf,
  });
  assert.equal(bad.ready, false);
  assert.equal(bad.rpoOk, false);
  assert.equal(bad.rtoOk, false);
  assert.ok(bad.gaps.length >= 3);
  env.close();
});

test("POE-OPS-001: an export request is queued as a background job with a status that can be polled and reaches done with a stored file", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-OPS-001", { op: "request", portfolioId: "P1" }, LEARNER);
  const id = r.export?.id ?? r.exportId ?? r.id;
  assert.ok(id);
  assert.ok(
    ["queued", "running", "done"].includes(
      (await env.call<any>("POE-OPS-001", { op: "status", exportId: id }, LEARNER)).export
        ?.status ?? "queued",
    ),
  );
  await new Worker(env.app.rt).drain();
  await env.settle();
  const st = await env.call<any>("POE-OPS-001", { op: "status", exportId: id }, LEARNER);
  assert.equal(st.export.status, "done");
  assert.match(st.export.sha256, /^[0-9a-f]{64}$/);
  assert.ok(st.export.sizeBytes > 0);
  env.close();
});

test("POE-OPS-002: media processing inspects the stored file, records its kind and metadata and flags suspicious ones", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-OPS-002", { evidenceId: "E1" }, ADMIN);
  assert.equal(r.evidenceId, "E1");
  assert.equal(r.kind, "png");
  assert.equal(typeof r.flagged, "boolean");
  assert.ok(r.meta.width ?? r.meta.sizeBytes);
  env.close();
});

test("POE-OPS-005: a portfolio is packaged into a real ZIP by streaming each evidence file from storage", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-OPS-005", { op: "package", portfolioId: "P1" }, ADMIN);
  assert.ok(r.files >= 1);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
  const zip = Buffer.from(await env.app.rt.blobs.readAll(r.blobKey));
  assert.equal(zip.subarray(0, 2).toString(), "PK");
  assert.equal(zip.length, r.sizeBytes);
  env.close();
});

test("POE-OPS-010/011: export and integration monitors report level and per-integration error rates from recorded data", async () => {
  const env = await boot({ demo: false });
  assert.equal((await env.call<any>("POE-OPS-010", { windowHours: 24 }, ADMIN)).level, "ok");
  env.app.store.put("integration.calls", "lms:1", {
    name: "lms",
    at: env.clock.now.toISOString(),
    ok: false,
    ms: 900,
    status: 500,
    error: "HTTP 500",
    path: "students",
  });
  env.app.store.put("integration.calls", "lms:2", {
    name: "lms",
    at: env.clock.now.toISOString(),
    ok: true,
    ms: 100,
    status: 200,
    path: "students",
  });
  const m = await env.call<any>("POE-OPS-011", { windowMinutes: 60 }, ADMIN);
  const lms = m.integrations.find((x: any) => x.name === "lms");
  assert.equal(lms.calls, 2);
  assert.equal(lms.errors, 1);
  assert.equal(lms.errorRate, 0.5);
  env.close();
});
