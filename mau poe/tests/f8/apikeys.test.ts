import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, SYSADMIN, boot, bff, makeClock, who } from "./helpers";
import { APIKEYS_COL } from "../../src/backend/platform/apikeys";

test("a key authenticates as a service account with exactly its roles; only a hash is stored", async () => {
  const app = await boot();
  const { key, info } = app.apiKeys.create(ADMIN, {
    name: "Main portal",
    roles: ["registrar", "programme_coordinator"],
  });
  assert.match(key, /^poe_k\d{6}_[A-Za-z0-9_-]{43}$/);
  const actor = app.apiKeys.authenticate(key, "10.0.0.5")!;
  assert.equal(actor.id, "svc:main-portal");
  assert.deepEqual(actor.roles, ["registrar", "programme_coordinator"]);
  const stored = JSON.stringify(app.store.get(APIKEYS_COL, info.id));
  assert.ok(!stored.includes(key.split("_")[2]), "the secret is not stored");
  assert.ok(!("hash" in info));
});

test("wrong, malformed, unknown, revoked and expired keys are all refused the same way", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const { key, info } = app.apiKeys.create(ADMIN, {
    name: "Portal",
    roles: ["registrar"],
    expiresInDays: 2,
  });
  assert.ok(app.apiKeys.authenticate(key, "1.1.1.1"));
  assert.equal(
    app.apiKeys.authenticate(key.slice(0, -1) + (key.endsWith("A") ? "B" : "A"), "1.1.1.1"),
    null,
  );
  assert.equal(app.apiKeys.authenticate("poe_k999999_" + "A".repeat(43), "1.1.1.1"), null);
  assert.equal(app.apiKeys.authenticate("nonsense", "1.1.1.1"), null);
  assert.equal(app.apiKeys.authenticate("", "1.1.1.1"), null);
  clk.advance(3 * 86_400_000);
  assert.equal(app.apiKeys.authenticate(key, "1.1.1.1"), null);
  assert.equal(app.apiKeys.list()[0].status, "expired");
  const k2 = app.apiKeys.create(ADMIN, { name: "Other", roles: ["registrar"] });
  assert.ok(app.apiKeys.authenticate(k2.key, "1.1.1.1"));
  app.apiKeys.revoke(ADMIN, k2.info.id);
  assert.equal(app.apiKeys.authenticate(k2.key, "1.1.1.1"), null);
  void info;
});

test("keys cannot hold administrator roles, unknown roles or an empty role list, and names and limits are checked", async () => {
  const app = await boot();
  for (const roles of [["system_admin"], ["institution_admin"], ["wizard"], []])
    assert.throws(() => app.apiKeys.create(ADMIN, { name: "Portal", roles }), /role/);
  assert.throws(
    () => app.apiKeys.create(ADMIN, { name: "x", roles: ["registrar"] }),
    /name must be/,
  );
  assert.throws(
    () => app.apiKeys.create(ADMIN, { name: "Portal", roles: ["registrar"], expiresInDays: 0 }),
    /1 to 730/,
  );
  assert.throws(
    () =>
      app.apiKeys.create(ADMIN, { name: "Portal", roles: ["registrar"], ipAllowlist: ["hello"] }),
    /not an IP/,
  );
  for (let i = 0; i < 50; i++)
    app.apiKeys.create(ADMIN, { name: `Key ${i}`, roles: ["registrar"] });
  assert.throws(
    () => app.apiKeys.create(ADMIN, { name: "One more", roles: ["registrar"] }),
    /at most 50/,
  );
});

test("an IP allow-list refuses other addresses and the refusal is audited; CIDR ranges work", async () => {
  const app = await boot();
  const { key } = app.apiKeys.create(ADMIN, {
    name: "Portal",
    roles: ["registrar"],
    ipAllowlist: ["10.1.0.0/16", "203.0.113.7"],
  });
  assert.ok(app.apiKeys.authenticate(key, "10.1.200.3"));
  assert.ok(app.apiKeys.authenticate(key, "203.0.113.7"));
  assert.ok(app.apiKeys.authenticate(key, "::ffff:10.1.0.9"));
  assert.equal(app.apiKeys.authenticate(key, "10.2.0.1"), null);
  assert.ok(
    app.store.list("audit.chain", (l: any) => l.payload?.action === "apikey.refused_ip").length >=
      1,
  );
});

test("last-used is written at most once a minute so API calls do not each write to the journal", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const { key, info } = app.apiKeys.create(ADMIN, { name: "Portal", roles: ["registrar"] });
  app.apiKeys.authenticate(key, "1.1.1.1");
  const v1 = app.store.version(APIKEYS_COL, info.id);
  for (let i = 0; i < 50; i++) app.apiKeys.authenticate(key, "1.1.1.1");
  assert.equal(app.store.version(APIKEYS_COL, info.id), v1);
  clk.advance(61_000);
  app.apiKeys.authenticate(key, "1.1.1.2");
  assert.equal(app.store.version(APIKEYS_COL, info.id), v1 + 1);
  assert.equal(app.store.get<any>(APIKEYS_COL, info.id).lastUsedIp, "1.1.1.2");
});

test("rotation issues a replacement with the same roles and keeps the old key working only for the grace period", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const old = app.apiKeys.create(ADMIN, {
    name: "Portal",
    roles: ["registrar"],
    ipAllowlist: ["10.0.0.0/8"],
  });
  const r = app.apiKeys.rotate(ADMIN, old.info.id, 2);
  assert.deepEqual(r.info.roles, ["registrar"]);
  assert.deepEqual(r.info.ipAllowlist, ["10.0.0.0/8"]);
  assert.equal(r.info.rotatedFrom, old.info.id);
  assert.ok(app.apiKeys.authenticate(old.key, "10.0.0.1"));
  assert.ok(app.apiKeys.authenticate(r.key, "10.0.0.1"));
  clk.advance(3 * 3_600_000);
  assert.equal(app.apiKeys.authenticate(old.key, "10.0.0.1"), null);
  assert.ok(app.apiKeys.authenticate(r.key, "10.0.0.1"));
  app.apiKeys.revoke(ADMIN, r.info.id);
  assert.throws(() => app.apiKeys.rotate(ADMIN, r.info.id), /revoked/);
});

test("a machine key can read what its roles allow but cannot approve settings or manage keys", async () => {
  const app = await boot();
  const { key } = app.apiKeys.create(ADMIN, {
    name: "Portal",
    roles: ["qa_officer", "programme_coordinator"],
  });
  const actor = app.apiKeys.authenticate(key, "1.1.1.1")!;
  assert.equal((await bff(app, actor, "GET", "/settings/overview")).status, 200);
  assert.equal(
    (await bff(app, actor, "POST", "/platform/keys", { name: "Escalate", roles: ["registrar"] }))
      .status,
    403,
  );
  const v = app.settings.create(who("qa1", "qa_officer"), {
    kind: "sampling_rule",
    name: "Policy",
  });
  await app.settings.submit(who("qa1", "qa_officer"), v.id);
  assert.equal(
    (await bff(app, actor, "POST", `/settings/versions/${encodeURIComponent(v.id)}/approve`, {}))
      .status,
    403,
  );
});

test("key management through the API is for administrators and the full key appears only in the create response", async () => {
  const app = await boot();
  const c = await bff(app, SYSADMIN, "POST", "/platform/keys", {
    name: "Reporting",
    roles: ["auditor"],
    expiresInDays: 30,
  });
  assert.equal(c.status, 201);
  assert.match(c.body.key, /^poe_/);
  const o = await bff(app, SYSADMIN, "GET", "/platform/overview");
  assert.ok(!JSON.stringify(o.body).includes(c.body.key));
  assert.equal(o.body.keys[0].status, "active");
  assert.equal(
    (
      await bff(app, who("c", "programme_coordinator"), "POST", "/platform/keys", {
        name: "Nope",
        roles: ["auditor"],
      })
    ).status,
    403,
  );
  assert.equal(
    (await bff(app, SYSADMIN, "POST", `/platform/keys/${c.body.info.id}/revoke`)).body.status,
    "revoked",
  );
  assert.equal(
    (await bff(app, SYSADMIN, "POST", "/platform/keys", { name: "Bad", roles: ["system_admin"] }))
      .status,
    422,
  );
});
