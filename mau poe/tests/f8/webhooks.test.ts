import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, SYSADMIN, boot, bff, makeClock, who } from "./helpers";
import { signPayload, verifySignature, DELIVERIES_COL } from "../../src/backend/platform/webhooks";

interface Hit {
  url: string;
  headers: Record<string, string>;
  body: string;
}
function receiver(script: Array<number | "throw" | "hang"> = []) {
  const hits: Hit[] = [];
  let i = 0;
  const fetchImpl = (async (url: any, init: any) => {
    hits.push({ url: String(url), headers: init.headers, body: init.body });
    const step = script[Math.min(i++, script.length - 1)] ?? 200;
    if (step === "throw") throw new Error("ECONNREFUSED");
    if (step === "hang") {
      await new Promise((_, rej) =>
        init.signal.addEventListener("abort", () =>
          rej(Object.assign(new Error("aborted"), { name: "AbortError" })),
        ),
      );
    }
    return new Response("ok", { status: step as number });
  }) as unknown as typeof fetch;
  return { hits, fetchImpl };
}
const sub = {
  url: "http://hooks.example.test/poe",
  events: ["portfolio.*"],
  allowPrivateNetwork: true,
};
const emit = (
  app: any,
  type = "portfolio.submitted",
  data: any = { portfolioId: "P1", learnerId: "L1" },
) => app.rt.bus.publish(type, data, { actor: "x" });

test("signatures verify with the secret, reject tampering, stale timestamps and the wrong secret", () => {
  const body = '{"a":1}';
  const t = 1_800_000_000;
  const h = `t=${t},v1=${signPayload("whsec_a", body, t)}`;
  assert.deepEqual(verifySignature(h, body, ["whsec_a"], t + 10), { ok: true });
  assert.equal(verifySignature(h, body + " ", ["whsec_a"], t).ok, false);
  assert.equal(verifySignature(h, body, ["whsec_b"], t).ok, false);
  assert.match(verifySignature(h, body, ["whsec_a"], t + 301).reason!, /tolerance/);
  assert.equal(verifySignature("garbage", body, ["whsec_a"], t).ok, false);
  assert.equal(verifySignature(`t=${t}`, body, ["whsec_a"], t).reason, "no signature");
  assert.equal(
    verifySignature(
      `t=${t},v1=${signPayload("whsec_old", body, t)},v1=${signPayload("whsec_a", body, t)}`,
      body,
      ["whsec_a"],
      t,
    ).ok,
    true,
    "any listed signature may match (rotation)",
  );
});

test("a matching event becomes one signed delivery; a non-matching event and identity events are not sent", async () => {
  const r = receiver([200]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const { sub: s, secret } = app.webhooks.create(ADMIN, sub);
  emit(app);
  emit(app, "decision.recorded");
  emit(app, "identity.login", { userId: "U" });
  await app.settle();
  assert.equal(r.hits.length, 1);
  const h = r.hits[0];
  assert.equal(h.headers["X-Poe-Event"], "portfolio.submitted");
  assert.match(h.headers["User-Agent"], /MeasurPoE/);
  assert.deepEqual(
    verifySignature(
      h.headers["X-Poe-Signature"],
      h.body,
      [secret],
      Math.floor(app.rt.clock().getTime() / 1000),
    ),
    { ok: true },
  );
  const body = JSON.parse(h.body);
  assert.equal(body.type, "portfolio.submitted");
  assert.equal(body.data.portfolioId, "P1");
  assert.equal(body.deliveryId, h.headers["X-Poe-Delivery"]);
  const d = app.webhooks.deliveries(s.id);
  assert.equal(d.length, 1);
  assert.equal(d[0].status, "delivered");
  assert.equal(d[0].attempts.length, 1);
  assert.throws(
    () => app.webhooks.create(ADMIN, { ...sub, events: ["identity.*"] }),
    /not an event that can be sent/,
  );
});

test('"*" subscriptions get every event except identity events, and never a second copy of the same event', async () => {
  const r = receiver([200]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  app.webhooks.create(ADMIN, { ...sub, events: ["*"] });
  const e = emit(app, "decision.recorded");
  emit(app, "identity.password_changed", { userId: "U" });
  await app.settle();
  await app.settle();
  app.webhooks.fanOut(e);
  await app.settle();
  assert.equal(r.hits.filter((h) => h.headers["X-Poe-Event"] === "decision.recorded").length, 1);
  assert.ok(!r.hits.some((h) => /identity/.test(h.headers["X-Poe-Event"])));
});

test("server errors and timeouts are retried with growing delays and eventually succeed", async () => {
  const clk = makeClock();
  const r = receiver([503, "throw", 200]);
  const app = await boot({ clock: clk.clock, fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  emit(app);
  await app.settle();
  assert.equal(r.hits.length, 1, "first try");
  const job = app.rt.queue.get(app.webhooks.deliveries(s.id)[0].jobId!)!;
  assert.equal(job.status, "queued");
  const wait1 = Date.parse(job.runAt) - clk.clock().getTime();
  assert.ok(wait1 >= 15_000);
  clk.advance(wait1 + 1);
  await app.settle();
  assert.equal(r.hits.length, 2);
  const job2 = app.rt.queue.get(job.id)!;
  const wait2 = Date.parse(job2.runAt) - clk.clock().getTime();
  assert.ok(wait2 > wait1 * 0.9, `delay grows: ${wait1} then ${wait2}`);
  clk.advance(wait2 + 1);
  await app.settle();
  assert.equal(r.hits.length, 3);
  const d = app.webhooks.deliveries(s.id)[0];
  assert.equal(d.status, "delivered");
  assert.deepEqual(
    d.attempts.map((a) => a.status),
    [503, 0, 200],
  );
  assert.equal(app.webhooks.get(s.id).failureStreak, 0);
});

test("a slow receiver is cut off at the timeout and counted as a failed attempt", async () => {
  const r = receiver(["hang"]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  emit(app);
  const real = global.setTimeout;
  (global as any).setTimeout = (fn: any, ms: number, ...a: any[]) =>
    real(fn, ms === 10_000 ? 5 : ms, ...a);
  try {
    await app.settle();
  } finally {
    global.setTimeout = real;
  }
  assert.equal(app.webhooks.deliveries(s.id)[0].attempts[0].error, "timeout");
});

test("a receiver that refuses the request (4xx) is not retried; the delivery is marked dead and counted", async () => {
  const r = receiver([400]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  emit(app);
  await app.settle();
  await app.settle();
  assert.equal(r.hits.length, 1);
  assert.equal(app.webhooks.deliveries(s.id)[0].status, "dead");
  assert.equal(app.webhooks.get(s.id).failureStreak, 1);
  assert.equal(app.webhooks.get(s.id).active, true);
});

test("429 is retried like a server error, 410 pauses the subscription at once", async () => {
  const clk = makeClock();
  const r = receiver([429, 200]);
  const app = await boot({ clock: clk.clock, fetchImpl: r.fetchImpl });
  app.webhooks.create(ADMIN, sub);
  emit(app);
  await app.settle();
  clk.advance(3_600_000);
  await app.settle();
  assert.equal(r.hits.length, 2);
  const g = receiver([410]);
  const app2 = await boot({ fetchImpl: g.fetchImpl });
  const { sub: s2 } = app2.webhooks.create(ADMIN, sub);
  emit(app2);
  await app2.settle();
  const after = app2.webhooks.get(s2.id);
  assert.equal(after.active, false);
  assert.match(after.disabledReason!, /410 Gone/);
  assert.ok(app2.rt.bus.since(0, 1000).some((e) => e.type === "webhook.disabled"));
});

test("twenty failed deliveries in a row pause the subscription, a success resets the count, resuming clears the reason", async () => {
  const r = receiver([400]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  for (let i = 0; i < 19; i++) emit(app, "portfolio.submitted", { n: i });
  await app.settle();
  assert.equal(app.webhooks.get(s.id).failureStreak, 19);
  assert.equal(app.webhooks.get(s.id).active, true);
  emit(app, "portfolio.submitted", { n: 99 });
  await app.settle();
  const p = app.webhooks.get(s.id);
  assert.equal(p.active, false);
  assert.match(p.disabledReason!, /20 deliveries in a row/);
  emit(app);
  await app.settle();
  assert.equal(r.hits.length, 20, "nothing is sent while paused");
  const back = app.webhooks.update(ADMIN, s.id, { active: true });
  assert.equal(back.active, true);
  assert.equal(back.failureStreak, 0);
  assert.equal(back.disabledReason, undefined);
});

test("rotating the secret signs with both secrets during the grace period, then only the new one", async () => {
  const clk = makeClock();
  const r = receiver([200]);
  const app = await boot({ clock: clk.clock, fetchImpl: r.fetchImpl });
  const { sub: s, secret: s1 } = app.webhooks.create(ADMIN, sub);
  const { secret: s2 } = app.webhooks.rotateSecret(ADMIN, s.id, 24);
  assert.notEqual(s1, s2);
  emit(app);
  await app.settle();
  const now = () => Math.floor(clk.clock().getTime() / 1000);
  const h1 = r.hits[0];
  assert.equal(verifySignature(h1.headers["X-Poe-Signature"], h1.body, [s2], now()).ok, true);
  assert.equal(verifySignature(h1.headers["X-Poe-Signature"], h1.body, [s1], now()).ok, true);
  clk.advance(25 * 3_600_000);
  emit(app, "portfolio.returned");
  await app.settle();
  const h2 = r.hits[1];
  assert.equal(verifySignature(h2.headers["X-Poe-Signature"], h2.body, [s2], now()).ok, true);
  assert.equal(verifySignature(h2.headers["X-Poe-Signature"], h2.body, [s1], now()).ok, false);
  assert.throws(() => app.webhooks.rotateSecret(ADMIN, s.id, 500), /0 to 168/);
});

test("ping sends a test event through the same path; replay re-sends a delivery as a new one that points back", async () => {
  const r = receiver([200]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  app.webhooks.ping(ADMIN, s.id);
  await app.settle();
  assert.equal(r.hits[0].headers["X-Poe-Event"], "webhook.ping");
  emit(app);
  await app.settle();
  const orig = app.webhooks.deliveries(s.id).find((d) => d.eventType === "portfolio.submitted")!;
  const copy = app.webhooks.replay(ADMIN, orig.id);
  await app.settle();
  assert.equal(copy.replayOf, orig.id);
  assert.equal(JSON.parse(r.hits[r.hits.length - 1].body).data.portfolioId, "P1");
  assert.equal(app.store.get<any>(DELIVERIES_COL, copy.id).status, "delivered");
  assert.equal(app.webhooks.replay(ADMIN, orig.id).id.endsWith("-r2"), true);
});

test("addresses are checked: https in production, no credentials, no private networks unless allowed, no redirects followed", async () => {
  const prev = process.env.NODE_ENV;
  const app = await boot();
  (app.rt.config as any).nodeEnv = "production";
  assert.throws(
    () => app.webhooks.create(ADMIN, { url: "http://x.example.test/h", events: ["*"] }),
    /https/,
  );
  assert.throws(
    () => app.webhooks.create(ADMIN, { url: "https://user:pw@x.example.test/h", events: ["*"] }),
    /user name/,
  );
  assert.throws(() => app.webhooks.create(ADMIN, { url: "not a url", events: ["*"] }), /valid URL/);
  const r = receiver([200]);
  const app2 = await boot({ fetchImpl: r.fetchImpl });
  (app2.rt.config as any).nodeEnv = "production";
  const { sub: s } = app2.webhooks.create(ADMIN, { url: "https://127.0.0.1/h", events: ["*"] });
  emit(app2);
  await app2.settle();
  assert.equal(r.hits.length, 0, "the call never left");
  assert.match(app2.webhooks.deliveries(s.id)[0].attempts[0].error ?? "", /private address/);
  void prev;
  const red = (async (_u: any, init: any) => {
    assert.equal(init.redirect, "manual");
    return new Response("", { status: 302 });
  }) as unknown as typeof fetch;
  const app3 = await boot({ fetchImpl: red });
  const { sub: s3 } = app3.webhooks.create(ADMIN, sub);
  emit(app3);
  await app3.settle();
  assert.equal(app3.webhooks.deliveries(s3.id)[0].status, "dead");
});

test("subscriptions: limits, validation, update, delete cleans up deliveries", async () => {
  const r = receiver([200]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  assert.throws(() => app.webhooks.create(ADMIN, { ...sub, events: [] }), /at least one event/);
  assert.throws(() => app.webhooks.create(ADMIN, { ...sub, events: ["Bad Name"] }), /not an event/);
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  app.webhooks.update(ADMIN, s.id, { description: " for the portal ", events: ["decision.*"] });
  assert.equal(app.webhooks.get(s.id).description, "for the portal");
  emit(app);
  emit(app, "decision.recorded");
  await app.settle();
  assert.equal(r.hits.length, 1);
  app.webhooks.remove(ADMIN, s.id);
  assert.equal(app.store.count(DELIVERIES_COL), 0);
  assert.throws(() => app.webhooks.get(s.id), /does not exist/);
  for (let i = 0; i < 25; i++) app.webhooks.create(ADMIN, sub);
  assert.throws(() => app.webhooks.create(ADMIN, sub), /at most 25/);
});

test("pending deliveries survive a restart of the worker and finished ones are pruned by age", async () => {
  const clk = makeClock();
  const r = receiver([200]);
  const app = await boot({ clock: clk.clock, fetchImpl: r.fetchImpl });
  const { sub: s } = app.webhooks.create(ADMIN, sub);
  emit(app);
  await app.rt.bus.drain();
  assert.equal(app.webhooks.deliveries(s.id)[0].status, "pending");
  await app.settle();
  assert.equal(app.webhooks.prune(30), 0);
  clk.advance(31 * 86_400_000);
  emit(app, "portfolio.returned");
  await app.settle();
  app.rt.bus.drain();
  assert.equal(app.webhooks.prune(30), 1);
  assert.equal(app.webhooks.deliveries(s.id).length, 1);
});

test("through the API: only administrators manage subscriptions, the secret is shown once, machine keys cannot manage them", async () => {
  const r = receiver([200]);
  const app = await boot({ fetchImpl: r.fetchImpl });
  const make = await bff(app, ADMIN, "POST", "/platform/webhooks", sub);
  assert.equal(make.status, 201);
  assert.match(make.body.secret, /^whsec_/);
  const list = await bff(app, SYSADMIN, "GET", "/platform/overview");
  assert.equal(list.body.webhooks.length, 1);
  assert.ok(!JSON.stringify(list.body).includes(make.body.secret));
  assert.ok(!list.body.roles.includes("system_admin"));
  assert.equal(
    (await bff(app, who("c1", "programme_coordinator"), "GET", "/platform/overview")).status,
    403,
  );
  assert.equal(
    (await bff(app, who("svc:x", "institution_admin"), "POST", "/platform/webhooks", sub)).status,
    403,
  );
  assert.equal(
    (await bff(app, ADMIN, "POST", `/platform/webhooks/${make.body.sub.id}/ping`)).status,
    200,
  );
  await app.settle();
  assert.equal(
    (await bff(app, ADMIN, "GET", `/platform/webhooks/${make.body.sub.id}/deliveries`)).body
      .deliveries[0].status,
    "delivered",
  );
  assert.equal(
    (await bff(app, ADMIN, "POST", `/platform/webhooks/${make.body.sub.id}/delete`)).status,
    200,
  );
});
