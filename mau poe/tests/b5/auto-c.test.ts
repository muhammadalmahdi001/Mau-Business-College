import { test } from "node:test";
import { C, DAY, HOUR, assert, boot, putPortfolio, refused } from "./harness";

test("POE-AUTO-019: a breaker opens after repeated failures, refuses calls during the cooldown, trials once, and doubles the cooldown if the trial fails", async () => {
  const env = await boot({ demo: false });
  const f = () =>
    env.call<any>("POE-AUTO-019", {
      op: "record",
      integration: "gradebook",
      ok: false,
      errorKind: "5xx",
    });
  for (let k = 0; k < 4; k++) assert.equal((await f()).state, "closed");
  assert.equal((await f()).state, "open");
  const chk = await env.call<any>("POE-AUTO-019", { op: "check", integration: "gradebook" });
  assert.equal(chk.allow, false);
  assert.ok(chk.retryAfterSec! > 0);
  env.tick(31_000);
  const trial = await env.call<any>("POE-AUTO-019", { op: "check", integration: "gradebook" });
  assert.equal(trial.state, "half_open");
  assert.equal(trial.allow, true);
  const fail = await f();
  assert.equal(fail.state, "open");
  assert.ok(fail.retryAfterSec! > 31, `cooldown should have grown, got ${fail.retryAfterSec}`);
  env.tick(10 * 60_000);
  await env.call("POE-AUTO-019", { op: "check", integration: "gradebook" });
  assert.equal(
    (await env.call<any>("POE-AUTO-019", { op: "record", integration: "gradebook", ok: true }))
      .state,
    "closed",
  );
  assert.ok(
    env.app.rt.bus.since(0, 100).filter((e) => e.type === "integration.breaker_changed").length >=
      3,
  );
  assert.equal(
    (await refused(env.call("POE-AUTO-019", { op: "record", integration: "gradebook" }))).status,
    422,
  );
  env.close();
});

test("POE-AUTO-020: a verified portfolio gets a signed manifest of accepted evidence only; other states are refused", async () => {
  const env = await boot();
  assert.equal((await refused(env.call("POE-AUTO-020", { portfolioId: "P1" }))).status, 409);
  env.app.store.put(C.portfolio, "P1", {
    ...env.app.store.get<any>(C.portfolio, "P1"),
    state: "verified",
  });
  const e1 = env.app.store.get<any>(C.evidence, "E1")!;
  env.app.store.put(C.evidence, "E1", { ...e1, status: "accepted" });
  env.app.store.put(C.evidence, "E2", { ...e1, id: "E2", status: "rejected", title: "bad" });
  const r = await env.call<any>("POE-AUTO-020", { portfolioId: "P1" });
  assert.ok(r.manifest.merkleRoot);
  assert.ok(r.manifest.entries.some((x: any) => x.path.startsWith("evidence/E1/")));
  assert.ok(!r.manifest.entries.some((x: any) => x.path.includes("/E2/")));
  assert.deepEqual(
    r.excluded.map((x: any) => x.evidenceId),
    ["E2"],
  );
  const again = await env.call<any>("POE-AUTO-020", { portfolioId: "P1" });
  assert.equal(again.jobId, r.jobId, "same content, same job");
  env.close();
});

test("POE-AUTO-021: queued mail is delivered through the notifier, respecting quiet hours, per-recipient caps, missing addresses and retries", async () => {
  const sent: any[] = [];
  let failNext = 0;
  const env = await boot({
    notifier: {
      async send(m) {
        if (failNext-- > 0) throw new Error("smtp 451 try later");
        sent.push(m);
        return { ref: String(sent.length) };
      },
    },
  });
  const q = (id: string, to: string, extra: any = {}) =>
    env.app.store.put(C.outbox, id, {
      id,
      to,
      channel: "email",
      template: "portfolio.ready",
      vars: { portfolioId: "P1" },
      dedupeKey: id,
      createdAt: env.clock.now.toISOString(),
      sendAfter: env.clock.now.toISOString(),
      status: "pending",
      attempts: 0,
      priority: "normal",
      ...extra,
    });
  q("n1", "L1");
  q("n2", "GHOST");
  const a = await env.call<any>("POE-AUTO-021", {});
  assert.equal(a.sent, 1);
  assert.equal(a.suppressed, 1);
  assert.equal(sent[0].to, "amina@example.test");
  assert.match(sent[0].subject, /P1/);
  assert.match(env.app.store.get<any>(C.outbox, "n2")!.lastError, /no email address/);
  for (let k = 0; k < 7; k++) q(`c${k}`, "L1");
  const cap = await env.call<any>("POE-AUTO-021", { perRecipientPerHour: 3 });
  assert.equal(cap.sent, 2);
  assert.equal(cap.deferred, 5);
  env.clock.now = new Date("2026-10-22T19:30:00Z");
  q("night", "L2");
  q("urgent", "L2", { priority: "urgent" });
  const n = await env.call<any>("POE-AUTO-021", {});
  assert.equal(n.sent, 1, "only the urgent one goes at 22:30 local");
  assert.equal(sent.at(-1).dedupeKey, "urgent");
  assert.ok(
    Date.parse(env.app.store.get<any>(C.outbox, "night")!.sendAfter) > env.clock.now.getTime(),
  );
  env.clock.now = new Date("2026-10-23T09:00:00Z");
  failNext = 1;
  q("flaky", "L2");
  const f1 = await env.call<any>("POE-AUTO-021", {});
  assert.ok(f1.deferred >= 1);
  assert.equal(env.app.store.get<any>(C.outbox, "flaky")!.attempts, 1);
  env.tick(2 * HOUR);
  await env.call("POE-AUTO-021", {});
  assert.equal(env.app.store.get<any>(C.outbox, "flaky")!.status, "sent");
  env.close();
});

test('POE-AUTO-021: a template with a missing variable is failed permanently instead of sending "undefined"', async () => {
  const env = await boot();
  env.app.store.put(C.outbox, "bad", {
    id: "bad",
    to: "L1",
    channel: "email",
    template: "review.assigned",
    vars: {},
    dedupeKey: "bad",
    createdAt: env.clock.now.toISOString(),
    sendAfter: env.clock.now.toISOString(),
    status: "pending",
    attempts: 0,
    priority: "normal",
  });
  const r = await env.call<any>("POE-AUTO-021", {});
  assert.equal(r.failed, 1);
  assert.match(env.app.store.get<any>(C.outbox, "bad")!.lastError, /needs variable/);
  env.close();
});

test("POE-AUTO-022: the token bucket refills with time, refuses when empty with an exact wait, and never refills on a backwards clock", async () => {
  const env = await boot({ demo: false });
  const c = (bucket: any, nowMs: number, cost = 1) =>
    env.call<any>("POE-AUTO-022", { bucket, capacity: 5, refillPerSec: 1, cost, nowMs });
  let r = await c(null, 1000);
  assert.equal(r.allowed, true);
  assert.equal(r.tokens, 4);
  r = await c({ tokens: 0, at: 1000 }, 1000);
  assert.equal(r.allowed, false);
  assert.equal(r.retryAfterSec, 1);
  r = await c({ tokens: 0, at: 1000 }, 4000, 2);
  assert.equal(r.allowed, true);
  assert.equal(r.tokens, 1);
  r = await c({ tokens: 1, at: 5000 }, 1000);
  assert.equal(r.tokens, 0, "no refill on a backwards clock: the one token was consumed");
  assert.equal((await refused(c(null, 0, 9))).status, 422);
  env.close();
});

test("POE-AUTO-023: startup configuration is checked: weak secrets, dev header in production and missing data directory stop the boot", async () => {
  const env = await boot({ demo: false });
  const strong = "qZ8vR2mK9xT4wB7nY1cF6hJ3pL5sD0gA8eU2iO4kM7bV9";
  assert.equal(
    (
      await env.call<any>("POE-AUTO-023", {
        env: "production",
        secret: strong,
        dataDir: "/var/poe",
        publicBaseUrl: "https://poe.example.test",
      })
    ).ok,
    true,
  );
  const bad = await env.call<any>("POE-AUTO-023", {
    env: "production",
    secret: "a".repeat(40),
    allowDevActorHeader: true,
    publicBaseUrl: "http://x",
  });
  assert.equal(bad.ok, false);
  for (const field of ["secret", "allowDevActorHeader", "dataDir", "publicBaseUrl"])
    assert.ok(
      bad.findings.some((f: any) => f.field === field),
      field,
    );
  assert.ok(
    (await env.call<any>("POE-AUTO-023", { env: "development", secret: strong })).findings.some(
      (f: any) => f.level === "warning" && f.field === "dataDir",
    ),
  );
  assert.equal(
    (await env.call<any>("POE-AUTO-023", { env: "test", secret: strong + "password" })).ok,
    false,
  );
  env.close();
});

test("POE-AUTO-024: migrations are ordered, checksummed, drift is detected, and destructive statements are flagged", async () => {
  const env = await boot({ demo: false });
  const f = (name: string, sql: string) => ({ name, sql });
  const files = [
    f("001_init.up.sql", "create table a(id int);"),
    f("001_init.down.sql", "drop table if exists a;"),
    f("002_more.up.sql", "alter table a drop column id;"),
    f("002_more.down.sql", "select 1;"),
    f("003_idx.up.sql", "create index i on a(id);"),
    f("003_idx.down.sql", "drop index i;"),
  ];
  const first = await env.call<any>("POE-AUTO-024", { files, applied: [] });
  assert.deepEqual(first.toApply, ["001_init.up.sql", "002_more.up.sql", "003_idx.up.sql"]);
  assert.deepEqual(
    first.warnings.map((w: any) => w.name),
    ["002_more.up.sql", "003_idx.up.sql"],
  );
  const applied = [{ name: "001_init.up.sql", checksum: first.checksums["001_init.up.sql"] }];
  assert.deepEqual((await env.call<any>("POE-AUTO-024", { files, applied })).toApply, [
    "002_more.up.sql",
    "003_idx.up.sql",
  ]);
  const edited = files.map((x) =>
    x.name === "001_init.up.sql" ? f(x.name, "create table a(id bigint);") : x,
  );
  assert.equal(
    (await env.call<any>("POE-AUTO-024", { files: edited, applied })).drift[0].name,
    "001_init.up.sql",
  );
  const gap = await env.call<any>("POE-AUTO-024", {
    files: files.filter((x) => !x.name.startsWith("002")),
    applied: [],
  });
  assert.ok(gap.problems.some((p: string) => /gap/.test(p)));
  env.close();
});

test("POE-AUTO-025: a timeline stitches state changes, reviews and decisions; learners see only their own, without internal quality events", async () => {
  const env = await boot();
  putPortfolio(env, "P2", {
    state: "under_review",
    stateHistory: [
      { at: "2026-10-20T08:00:00Z", from: "active", to: "submitted", by: "L1" },
      { at: "2026-10-21T08:00:00Z", from: "submitted", to: "under_review", by: "system" },
    ],
  });
  env.app.store.put(C.review, "R9", {
    id: "R9",
    portfolioId: "P2",
    assessorId: "A1",
    assignedAt: "2026-10-21T08:00:01Z",
    dueAt: "2026-10-28T08:00:00Z",
    status: "open",
    escalationLevel: 0,
  });
  env.app.store.put(C.decision, "D9", {
    id: "D9",
    portfolioId: "P2",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: "2026-10-22T08:00:00Z",
    revision: 1,
    status: "recommended",
    hash: "h",
    prevHash: "p",
  });
  env.app.rt.bus.publish("verification.sample_selected", { portfolioId: "P2" });
  const staff = await env.call<any>("POE-AUTO-025", { portfolioId: "P2" });
  assert.ok(
    staff.items.some((i: any) => i.kind === "decision") &&
      staff.items.some((i: any) => i.title.includes("A1")),
  );
  const own = await env.call<any>(
    "POE-AUTO-025",
    { portfolioId: "P2" },
    { id: "L1", roles: ["student"] },
  );
  assert.ok(
    !own.items.some((i: any) => i.kind === "decision"),
    "recommended decisions are hidden from the learner",
  );
  assert.ok(own.hiddenInternal >= 1);
  assert.ok(!own.items.some((i: any) => i.title.includes("A1")));
  assert.equal(
    (
      await refused(
        env.call("POE-AUTO-025", { portfolioId: "P2" }, { id: "L2", roles: ["student"] }),
      )
    ).status,
    403,
  );
  env.close();
});
void DAY;
