import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
// prettier-ignore
// @ts-expect-error plain ESM module with a hand-written .d.ts next to it
import { PoeClient, PoeApiError, verifyWebhook, createWebhookHandler } from "../../sdk/poe-client.mjs";
import { signPayload } from "../../src/backend/platform/webhooks";
import { createHttpServer, gracefulClose } from "../../src/backend/runtime/server";
import { ADMIN, boot } from "./helpers";

const KEY = "poe_k000001_" + "A".repeat(43);
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

test("the client refuses a bad address or key before sending anything", () => {
  assert.throws(() => new PoeClient({ baseUrl: "ftp://x", apiKey: KEY }), /http/);
  assert.throws(() => new PoeClient({ baseUrl: "https://x.test", apiKey: "hello" }), /access key/);
});

test("GET retries on 429 and 5xx, honours Retry-After, and gives up with the server's error", async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    return n === 1
      ? reply(429, { error: "RATE_LIMITED" }, { "retry-after": "0" })
      : n === 2
        ? reply(503, {})
        : reply(200, { ok: true });
  };
  const c = new PoeClient({ baseUrl: "https://poe.test", apiKey: KEY, fetch: fetchImpl as any });
  assert.deepEqual(await c.get("/x"), { ok: true });
  assert.equal(n, 3);
  const always = new PoeClient({
    baseUrl: "https://poe.test",
    apiKey: KEY,
    retries: 1,
    fetch: (async () =>
      reply(
        500,
        { error: "INTERNAL", message: "unexpected error" },
        { "x-request-id": "req-1" },
      )) as any,
  });
  await assert.rejects(
    () => always.get("/x"),
    (e: any) =>
      e instanceof PoeApiError &&
      e.status === 500 &&
      e.code === "INTERNAL" &&
      e.requestId === "req-1",
  );
});

test("POST is never retried, 4xx is not retried, and field problems are available to the caller", async () => {
  let n = 0;
  const c = new PoeClient({
    baseUrl: "https://poe.test",
    apiKey: KEY,
    fetch: (async () => {
      n++;
      return reply(503, {});
    }) as any,
  });
  await assert.rejects(
    () => c.post("/x", { a: 1 }),
    (e: any) => e.status === 503,
  );
  assert.equal(n, 1);
  let m = 0;
  const d = new PoeClient({
    baseUrl: "https://poe.test",
    apiKey: KEY,
    fetch: (async () => {
      m++;
      return reply(422, {
        error: "INVALID",
        message: "fix these",
        details: { problems: ["a is wrong"] },
      });
    }) as any,
  });
  await assert.rejects(
    () => d.get("/x"),
    (e: any) => e.status === 422 && e.problems[0] === "a is wrong",
  );
  assert.equal(m, 1);
});

test("network failures and timeouts become clear errors, and the key is sent as a bearer token", async () => {
  const seen: any[] = [];
  const ok = new PoeClient({
    baseUrl: "https://poe.test/",
    apiKey: KEY,
    fetch: (async (u: any, init: any) => {
      seen.push([String(u), init.headers.authorization, init.method]);
      return reply(200, { data: [1] });
    }) as any,
  });
  assert.deepEqual(await ok.get("/a b"), [1]);
  assert.deepEqual(seen[0], ["https://poe.test/api/poe/v1/a b", `Bearer ${KEY}`, "GET"]);
  const down = new PoeClient({
    baseUrl: "https://poe.test",
    apiKey: KEY,
    retries: 0,
    fetch: (async () => {
      throw new Error("ECONNREFUSED");
    }) as any,
  });
  await assert.rejects(() => down.get("/x"), /could not reach PoE: ECONNREFUSED/);
  const slow = new PoeClient({
    baseUrl: "https://poe.test",
    apiKey: KEY,
    retries: 0,
    timeoutMs: 20,
    fetch: ((_u: any, init: any) =>
      new Promise((_r, rej) =>
        init.signal.addEventListener("abort", () =>
          rej(Object.assign(new Error("x"), { name: "AbortError" })),
        ),
      )) as any,
  });
  await assert.rejects(() => slow.get("/x"), /did not answer within 20 ms/);
});

test("the client talks to a real PoE server with a real key", async () => {
  const app = await boot();
  const { key } = app.apiKeys.create(ADMIN, { name: "Portal", roles: ["qa_officer"] });
  const server = createHttpServer(app, { log: () => undefined });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const c = new PoeClient({ baseUrl: base, apiKey: key });
    const o = await c.settingsOverview();
    assert.ok(Array.isArray(o.kinds) && o.kinds.length >= 1);
    await assert.rejects(
      () => c.post("/platform/keys", { name: "Escalate", roles: ["registrar"] }),
      (e: any) => e instanceof PoeApiError && e.status === 403,
    );
    const revoked = app.apiKeys.list()[0];
    app.apiKeys.revoke(ADMIN, revoked.id);
    await assert.rejects(
      () => c.settingsOverview(),
      (e: any) => e.status === 401,
    );
  } finally {
    await gracefulClose(server, 100);
    app.close();
  }
});

test("webhook verification accepts what PoE signs and rejects everything else", () => {
  const body = '{"type":"portfolio.submitted"}';
  const t = 1_800_000_000;
  const hdr = `t=${t},v1=${signPayload("whsec_a", body, t)}`;
  const now = () => t + 5;
  assert.deepEqual(verifyWebhook(body, hdr, "whsec_a", { now }), { ok: true });
  assert.deepEqual(verifyWebhook(Buffer.from(body), hdr, ["whsec_old", "whsec_a"], { now }), {
    ok: true,
  });
  for (const [b, h, s, why] of [
    [body + " ", hdr, ["whsec_a"], /does not match/],
    [body, hdr, ["whsec_b"], /does not match/],
    [body, undefined, ["whsec_a"], /missing/],
    [body, "t=abc,v1=00", ["whsec_a"], /timestamp/],
    [body, `t=${t}`, ["whsec_a"], /no signature/],
  ] as const)
    assert.match(verifyWebhook(b, h as any, [...s], { now }).reason!, why);
  assert.match(verifyWebhook(body, hdr, "whsec_a", { now: () => t + 1000 }).reason!, /window/);
});

test("the webhook handler verifies, answers after the work, ignores repeats, and asks for a retry when the work fails", async () => {
  const got: any[] = [];
  let fail = false;
  const handler = createWebhookHandler({
    secrets: ["whsec_a"],
    onEvent: (e: any) => {
      if (fail) throw new Error("db down");
      got.push(e.type);
    },
  });
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const send = (body: string, sig?: string, id = "D-1") =>
    new Promise<{ status: number; text: string }>((ok, bad) => {
      const r = httpRequest(
        { port, method: "POST", headers: { "x-poe-signature": sig ?? "", "x-poe-delivery": id } },
        (res) => {
          let t = "";
          res.on("data", (c) => (t += c));
          res.on("end", () => ok({ status: res.statusCode!, text: t }));
        },
      );
      r.on("error", bad);
      r.end(body);
    });
  const sign = (body: string) => {
    const t = Math.floor(Date.now() / 1000);
    return `t=${t},v1=${signPayload("whsec_a", body, t)}`;
  };
  const body = JSON.stringify({ type: "portfolio.submitted", deliveryId: "D-1" });
  try {
    assert.equal((await send(body, "t=1,v1=00")).status, 401);
    assert.equal((await send(body, sign(body))).status, 200);
    assert.deepEqual(got, ["portfolio.submitted"]);
    assert.equal((await send(body, sign(body))).text, "duplicate");
    assert.equal(got.length, 1);
    fail = true;
    const b2 = JSON.stringify({ type: "decision.recorded", deliveryId: "D-2" });
    assert.equal((await send(b2, sign(b2), "D-2")).status, 500);
    fail = false;
    assert.equal(
      (await send(b2, sign(b2), "D-2")).status,
      200,
      "the retry is processed because the first one was not marked as seen",
    );
    assert.deepEqual(got, ["portfolio.submitted", "decision.recorded"]);
  } finally {
    server.close();
  }
});
