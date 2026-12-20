import { test } from "node:test";
import {
  ADMIN,
  ADMIN2,
  C,
  ASSESSOR,
  DAY,
  LEARNER,
  LEARNER2,
  actor,
  assert,
  boot,
  putPortfolio,
  refused,
} from "./harness";

const bytes = (s: string) => new TextEncoder().encode(s);

test("POE-SEC-002: role checks follow the configured matrix and unknown permissions are denied", async () => {
  const env = await boot({ demo: false });
  env.app.store.put(C.config, "permissions", {
    matrix: { "portfolio.review": ["internal_assessor"] },
  });
  const ok = await env.call<any>(
    "POE-SEC-002",
    { op: "check", permission: "portfolio.review" },
    ASSESSOR,
  );
  assert.equal(ok.allowed, true);
  assert.equal(ok.known, true);
  const no = await env.call<any>(
    "POE-SEC-002",
    { op: "check", permission: "portfolio.review" },
    LEARNER,
  );
  assert.equal(no.allowed, false);
  const unk = await env.call<any>("POE-SEC-002", { op: "check", permission: "made.up" }, ASSESSOR);
  assert.equal(unk.allowed, false);
  assert.equal(unk.known, false);
  assert.equal(
    (
      await refused(
        env.call("POE-SEC-002", { op: "require", permission: "portfolio.review" }, LEARNER),
      )
    ).status,
    403,
  );
  env.close();
});

test("POE-SEC-007: external reviewer access is scoped, bounded, self-grant is refused and revocation ends it", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  const ev = actor("EV1", "external_verifier");
  const base = {
    actorId: "EV1",
    role: "external_verifier",
    portfolioIds: ["P1"],
    days: 5,
    reason: "regulator verification visit",
  };
  assert.equal(
    (await refused(env.call("POE-SEC-007", { op: "grant", ...base, days: 120 }))).status,
    422,
  );
  assert.equal(
    (await refused(env.call("POE-SEC-007", { op: "grant", ...base, portfolioIds: ["NOPE"] })))
      .status,
    404,
  );
  assert.ok(await refused(env.call("POE-SEC-007", { op: "grant", ...base, actorId: ADMIN.id })));
  const g = (await env.call<any>("POE-SEC-007", { op: "grant", ...base })).grant;
  assert.equal((await env.call<any>("POE-SEC-007", { op: "my" }, ev)).grants.length, 1);
  assert.equal(
    (await env.call<any>("POE-SEC-010", { portfolioId: "P1", action: "view" }, ev)).allowed,
    true,
  );
  await env.call("POE-SEC-007", { op: "revoke", grantId: g.id, reason: "visit cancelled" });
  assert.equal(
    (await refused(env.call("POE-SEC-010", { portfolioId: "P1", action: "view" }, ev))).status,
    403,
  );
  const g2 = (await env.call<any>("POE-SEC-007", { op: "grant", ...base, days: 1 })).grant;
  env.tick(2 * DAY);
  assert.equal(
    (await refused(env.call("POE-SEC-010", { portfolioId: "P1", action: "view" }, ev))).status,
    403,
  );
  assert.ok(g2.id);
  env.close();
});

test("POE-SEC-010: the gate derives access from stored data, not client claims, and audits denials", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1", { assessorId: "A1" });
  assert.equal(
    (await env.call<any>("POE-SEC-010", { portfolioId: "P1", action: "review" }, ASSESSOR)).allowed,
    true,
  );
  assert.equal(
    (
      await refused(
        env.call(
          "POE-SEC-010",
          { portfolioId: "P1", action: "review" },
          actor("A9", "internal_assessor"),
        ),
      )
    ).status,
    403,
  );
  assert.equal(
    (await refused(env.call("POE-SEC-010", { portfolioId: "NOPE", action: "view" }, ASSESSOR)))
      .status,
    404,
  );
  const chain = env.app.store.list<any>("audit.chain").map((x) => x.doc);
  assert.ok(chain.some((l) => l.payload?.action === "authz.denied"));
  env.close();
});

test("POE-SEC-012/033: confidential files need an approved, unexpired break-glass grant held by the caller; use is logged and the learner is told", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1", { learnerId: "L1" });
  const stored = await env.call<any>(
    "POE-SEC-012",
    {
      op: "store",
      portfolioId: "P1",
      filename: "note.txt",
      mime: "text/plain",
      bytes: bytes("private note"),
      confidential: true,
    },
    LEARNER,
  );
  const fileId = stored.fileId ?? stored.file?.id;
  assert.ok(fileId);
  const reg = actor("REG1", "registrar");
  const secret = "x".repeat(32);
  assert.ok(
    await refused(env.call("POE-SEC-012", { op: "link", fileId, downloadSecret: secret }, reg)),
  );
  const req = (
    await env.call<any>(
      "POE-SEC-033",
      {
        op: "request",
        fileId,
        reason: "complaint investigation needs the document",
        ticketRef: "CASE-77",
      },
      reg,
    )
  ).request;
  assert.ok(
    await refused(env.call("POE-SEC-033", { op: "decide", id: req.id, approve: true }, reg)),
    "cannot approve own request",
  );
  assert.ok(
    await refused(env.call("POE-SEC-012", { op: "link", fileId, downloadSecret: secret }, reg)),
    "pending is not enough",
  );
  await env.call("POE-SEC-033", { op: "decide", id: req.id, approve: true, minutes: 10 }, ADMIN);
  const link = await env.call<any>(
    "POE-SEC-012",
    { op: "link", fileId, downloadSecret: secret },
    reg,
  );
  assert.ok(link.url ?? link.token);
  assert.ok(
    await refused(
      env.call(
        "POE-SEC-012",
        { op: "link", fileId, downloadSecret: secret },
        actor("REG2", "registrar"),
      ),
    ),
    "grant is personal",
  );
  env.tick(11 * 60000);
  assert.ok(
    await refused(env.call("POE-SEC-012", { op: "link", fileId, downloadSecret: secret }, reg)),
    "expired grants stop working, including used ones",
  );
  const list = (await env.call<any>("POE-SEC-033", { op: "list", fileId })).requests;
  assert.equal(list[0].status, "expired");
  env.close();
});

test("POE-SEC-015: an EICAR-style test signature is detected and clean text passes", async () => {
  const env = await boot({ demo: false });
  const clean = await env.call<any>(
    "POE-SEC-015",
    { filename: "a.txt", mime: "text/plain", bytes: bytes("hello world") },
    LEARNER,
  );
  assert.ok(clean.scanId);
  assert.notEqual(clean.verdict, "infected");
  const bad = await env.call<any>(
    "POE-SEC-015",
    {
      filename: "e.txt",
      mime: "text/plain",
      bytes: bytes("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
    },
    LEARNER,
  );
  assert.ok(JSON.stringify(bad).toLowerCase().includes("infect") || bad.verdict !== clean.verdict);
  env.close();
});

test("POE-SEC-016: at-rest verification samples real blobs and flags files wrapped by an old key", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  await env.call(
    "POE-SEC-012",
    { op: "store", portfolioId: "P1", filename: "a.txt", mime: "text/plain", bytes: bytes("one") },
    LEARNER,
  );
  const r = await env.call<any>("POE-SEC-016", { sample: 10, currentKeyId: "some-other-key" });
  assert.ok(r.atRest.checked >= 1);
  assert.equal(r.atRest.failures.length, 0);
  assert.ok(Object.keys(r.atRest.oldKeyIds).length >= 1);
  assert.ok(r.recommendations.some((x: string) => /rewrap/.test(x)));
  env.close();
});

test("POE-SEC-018: transfers are recorded append-only; learners only see their own; anomalies flag heavy pullers", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  for (let k = 0; k < 4; k++)
    await env.call(
      "POE-SEC-018",
      { op: "record", kind: "download", portfolioId: "P1", bytes: 100 },
      LEARNER,
    );
  assert.equal(
    (await env.call<any>("POE-SEC-018", { op: "list", actorId: "L1" }, LEARNER)).transfers.length,
    4,
  );
  assert.ok(await refused(env.call("POE-SEC-018", { op: "list", actorId: "L2" }, LEARNER)));
  const an = await env.call<any>("POE-SEC-018", { op: "anomalies", maxPerActor: 3 });
  assert.ok(JSON.stringify(an).includes("L1"));
  env.close();
});

test("POE-SEC-019: privileged actions are pulled from the chain and out-of-hours use is flagged", async () => {
  const env = await boot({ demo: false });
  env.clock.now = new Date("2026-10-22T22:30:00Z"); // 01:30 in Nairobi
  putPortfolio(env, "P1");
  await env.call("POE-SEC-007", {
    op: "grant",
    actorId: "EV1",
    role: "external_verifier",
    portfolioIds: ["P1"],
    days: 3,
    reason: "night time verification",
  });
  const out = await env.call<any>("POE-SEC-019", {});
  const a = out.actions.find((x: any) => x.action === "access.granted");
  assert.ok(a);
  assert.ok(a.flags.includes("outside working hours"));
  assert.ok(a.flags.some((f: string) => /first time/.test(f)));
  env.close();
});
