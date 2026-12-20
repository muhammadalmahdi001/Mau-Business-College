import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createApp } from "../../src/backend/runtime/app";
import { createHttpServer, gracefulClose } from "../../src/backend/runtime/server";
import { hashPassword } from "../../src/backend/core/crypto";
import { C } from "../../src/backend/runtime/collections";
import { secret, QA, QA2, ADMIN, goLive } from "./helpers";
import { STARTERS } from "../../src/backend/platform/settings/kinds";

const open = (dataDir: string) => createApp({ secret, dataDir } as never);

test("settings, versions, keys, subscriptions and counters survive a restart and keep working", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poe-durable-"));
  try {
    let app = open(dir);
    await goLive(
      app,
      "sampling_rule",
      "*",
      { ...STARTERS.sampling_rule, baseRatePct: 33 },
      QA,
      ADMIN,
    );
    const draft = app.settings.newDraft(QA, "sampling_rule:default");
    app.settings.update(QA, draft.id, {
      content: { ...STARTERS.sampling_rule, baseRatePct: 44 },
      changeNote: "raise",
    });
    await app.settings.submit(QA, draft.id);
    const { key } = app.apiKeys.create(ADMIN, { name: "Portal", roles: ["registrar"] });
    const { sub, secret: whsec } = app.webhooks.create(ADMIN, {
      url: "https://hooks.example.test/x",
      events: ["portfolio.*"],
    });
    app.rt.bus.publish("portfolio.submitted", { portfolioId: "P1" });
    const lastSeq = app.rt.bus.lastSeq();
    app.close();

    app = open(dir);
    assert.equal(
      app.settings.resolve<any>("sampling_rule")!.content.baseRatePct,
      33,
      "the version in force is still in force",
    );
    assert.equal(
      app.settings.getVersion(draft.id).status,
      "submitted",
      "the open version is still waiting",
    );
    await app.settings.approve(QA2, draft.id);
    assert.equal(app.settings.resolve<any>("sampling_rule")!.content.baseRatePct, 44);
    assert.deepEqual(
      app.settings.versionsOf("sampling_rule:default").map((v) => v.status),
      ["active", "superseded"],
    );
    assert.ok(app.apiKeys.authenticate(key, "1.1.1.1"), "the key still works");
    assert.equal(app.webhooks.get(sub.id).events[0], "portfolio.*");
    assert.equal(
      app.webhooks.secretFor(sub, 1),
      whsec,
      "the signing secret is derived, so it survives without being stored",
    );
    assert.equal(app.rt.bus.lastSeq() >= lastSeq, true);
    const next = app.rt.bus.publish("portfolio.returned", {});
    assert.ok(next.seq > lastSeq, "event numbers continue, never repeat");
    assert.equal(
      app.apiKeys.create(ADMIN, { name: "Second", roles: ["registrar"] }).info.id,
      "k000002",
      "key numbering continues",
    );
    app.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a pending webhook delivery is delivered after a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poe-durable-"));
  const hits: string[] = [];
  const fetchImpl = (async (_u: any, init: any) => {
    hits.push(init.headers["X-Poe-Event"]);
    return new Response("ok");
  }) as unknown as typeof fetch;
  try {
    let app = createApp({ secret, dataDir: dir, fetchImpl } as never);
    app.webhooks.create(ADMIN, {
      url: "http://hooks.example.test/x",
      events: ["portfolio.*"],
      allowPrivateNetwork: true,
    });
    app.rt.bus.publish("portfolio.submitted", { portfolioId: "P1" });
    await app.rt.bus.drain();
    app.close();
    assert.equal(hits.length, 0, "closed before the job ran");
    app = createApp({ secret, dataDir: dir, fetchImpl } as never);
    await app.settle();
    assert.deepEqual(hits, ["portfolio.submitted"]);
    app.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("whole path over real HTTP: sign in, create, check, submit, a second person approves, the machine key reads it, and metrics count it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poe-e2e-"));
  const app = open(dir);
  for (const [u, roles, id] of [
    ["qa.one", ["qa_officer"], "qa-1"],
    ["qa.two", ["qa_officer"], "qa-2"],
    ["root", ["institution_admin", "system_admin"], "root-1"],
  ] as const)
    app.store.put(C.users, u, {
      username: u,
      roles,
      actorId: id,
      passwordHash: hashPassword(`${u}-long-password`),
      mfa: null,
      createdAt: new Date().toISOString(),
    });
  const server = createHttpServer(app, { log: () => undefined, loginAttemptsPerMinute: 100 });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/poe/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        origin: base,
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  const login = async (u: string) => {
    const r = await fetch(`${base}/api/poe/auth/login`, {
      method: "POST",
      headers: { origin: base },
      body: JSON.stringify({ username: u, password: `${u}-long-password` }),
    });
    assert.equal(r.status, 200, `${u} signs in from the app's own origin`);
    return ((await r.json()) as any).token as string;
  };
  try {
    const [one, two, root] = [await login("qa.one"), await login("qa.two"), await login("root")];
    const made = await call(one, "POST", "/settings", {
      kind: "sampling_rule",
      name: "Sampling policy",
      content: { ...STARTERS.sampling_rule, baseRatePct: 28 },
    });
    assert.equal(made.status, 201);
    const vid = encodeURIComponent(made.body.versionId);
    assert.equal(
      (await call(one, "POST", `/settings/versions/${vid}/check`)).body.validation.valid,
      true,
    );
    assert.equal((await call(one, "POST", `/settings/versions/${vid}/submit`, {})).status, 200);
    assert.equal(
      (await call(one, "POST", `/settings/versions/${vid}/approve`, {})).status,
      403,
      "the author cannot approve",
    );
    assert.equal(
      (await call(two, "POST", `/settings/versions/${vid}/approve`, { note: "agreed" })).body
        .version.status,
      "active",
    );
    const key = await call(root, "POST", "/platform/keys", {
      name: "Portal",
      roles: ["qa_officer"],
    });
    assert.equal(key.status, 201);
    const viaKey = await call(key.body.key, "GET", "/settings/sampling_rule:default");
    assert.equal(viaKey.status, 200);
    assert.equal(viaKey.body.setting.activeVersion, 1);
    assert.equal(
      (
        await call(key.body.key, "POST", "/platform/keys", {
          name: "Escalate",
          roles: ["registrar"],
        })
      ).status,
      403,
    );
    const metrics = await (await fetch(`${base}/metrics`)).text();
    assert.match(
      metrics,
      /poe_http_requests_total\{method="POST",route="\/v1\/settings\/versions\/:id\/approve",status="4xx"\} 1/,
    );
    assert.match(metrics, /poe_logins_total\{result="ok"\} 3/);
    const audit = app.store
      .list<any>("audit.chain")
      .map((x) => x.doc.payload?.action)
      .filter((a: string) => a?.startsWith("settings.") || a?.startsWith("apikey."));
    for (const a of [
      "settings.created",
      "settings.submitted",
      "settings.approved",
      "settings.activated",
      "apikey.created",
    ])
      assert.ok(audit.includes(a), `audit has ${a}`);
  } finally {
    await gracefulClose(server, 200);
    app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
