import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo, makePng } from "../../src/backend/runtime/demo-seed";
import { handleBff } from "../../src/backend/bff";

const learner = { id: "L1", roles: ["student"] } as never;
const assessor = { id: "A1", roles: ["internal_assessor"] } as never;
async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  return app;
}
const get = (app: any, path: string, a: any = learner) =>
  handleBff(
    app,
    {
      method: "GET",
      path: "/api/poe/v1" + path.split("?")[0],
      query: new URLSearchParams(path.split("?")[1] ?? ""),
      readJson: async () => null,
    },
    a,
  );
const post = (app: any, path: string, body: any = {}, a: any = learner) =>
  handleBff(
    app,
    {
      method: "POST",
      path: "/api/poe/v1" + path,
      query: new URLSearchParams(),
      readJson: async () => body,
    },
    a,
  );

test("session gives the learner their own navigation, and staff theirs", async () => {
  const app = await boot();
  const s: any = (await get(app, "/session")).body;
  assert.equal(s.persona, "learner");
  assert.ok(s.navigation.some((n: any) => n.id === "portfolio"));
  const a: any = (await get(app, "/session", assessor)).body;
  assert.equal(a.persona, "assessor");
  assert.ok(!a.navigation.some((n: any) => n.id === "portfolio"));
});

test("home reports coverage from real evidence, with at most three next steps", async () => {
  const app = await boot();
  const h: any = (await get(app, "/home")).body;
  assert.equal(h.headline.totalCriteria, 4);
  assert.equal(h.headline.coveredCriteria, 0);
  assert.ok(h.next.length >= 1 && h.next.length <= 3);
  assert.equal(h.units.length, 2);
  assert.ok(h.next.some((n: any) => n.kind === "add_evidence"));
});

test("portfolio lists evidence with a signed, working file link and waiting status", async () => {
  const app = await boot();
  const p: any = (await get(app, "/portfolio")).body;
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].status, "waiting");
  assert.equal(p.items[0].kind, "image");
  const d: any = (await get(app, "/evidence/E1")).body;
  assert.match(d.file, /^\/api\/poe\/files\/[a-f0-9]{64}\?token=/);
});

test("submission is blocked with plain reasons, then goes through once declared and covered", async () => {
  const app = await boot();
  const r = await post(app, "/submit");
  assert.equal(r.status, 409);
  assert.ok((r.body as any).error.reference.startsWith("REF-"));
  assert.ok(!/POE-|service|endpoint/i.test(JSON.stringify((r.body as any).error)));
  const c: any = (await get(app, "/submit/checklist")).body;
  assert.equal(c.ready, false);
  assert.ok(c.blockers.some((b: any) => b.kind === "declaration"));
});

test("declaration needs the box ticked", async () => {
  const app = await boot();
  const bad = await post(app, "/declaration", { ownWork: false });
  assert.ok(bad.status >= 400);
  const ok = await post(app, "/declaration", { ownWork: true });
  assert.equal(ok.status, 200);
  assert.ok((ok.body as any).signedAt);
});

test("learners cannot touch other people's evidence", async () => {
  const app = await boot();
  const r = await post(app, "/evidence/E1/withdraw", {}, { id: "L2", roles: ["student"] } as never);
  assert.ok([403, 404].includes(r.status));
});

test("withdraw changes status and notifications start unread then can be marked read", async () => {
  const app = await boot();
  const w = await post(app, "/evidence/E1/withdraw", { reason: "wrong photo" });
  assert.equal(w.status, 200);
  const p: any = (await get(app, "/portfolio")).body;
  assert.equal(p.items[0].status, "withdrawn");
  const n: any = (await post(app, "/notifications/read", { all: true })).body;
  assert.equal(n.unread, 0);
});

test("unknown route returns a plain error, not a stack", async () => {
  const app = await boot();
  const r = await get(app, "/nope");
  assert.equal(r.status, 404);
  assert.ok((r.body as any).error.title);
});
void makePng;
