import { test } from "node:test";
import assert from "node:assert/strict";
import { createGateway } from "../src/backend/http/gateway";
import { ALL_SERVICES } from "../src/backend/services";
import { ALL_ROLES } from "../src/backend/core/types";
const gw = createGateway({ now: () => new Date("2026-10-22T09:00:00Z") });
test("GATEWAY: rejects unauthenticated callers", async () => {
  assert.equal(
    (
      await gw({
        method: "POST",
        path: "/poe/services/POE-CORE-003",
        body: { op: "generate" },
        actor: null,
      })
    ).status,
    401,
  );
});
test("GATEWAY: every role-restricted service rejects a role outside its list (server-side enforcement)", async () => {
  let checked = 0;
  for (const s of ALL_SERVICES) {
    if (s.meta.roles === "any") continue;
    const outside = ALL_ROLES.find((r) => !(s.meta.roles as string[]).includes(r));
    if (!outside) continue;
    const r = await gw({
      method: "POST",
      path: `/poe/services/${s.meta.code}`,
      body: {},
      actor: { id: "x", roles: [outside] },
    });
    assert.equal(r.status, 403, s.meta.code);
    checked++;
  }
  assert.ok(checked > 60);
});
test("GATEWAY: malformed input yields a typed 422 without internals", async () => {
  const r = await gw({
    method: "POST",
    path: "/poe/services/POE-MAP-015",
    body: null,
    actor: { id: "x", roles: ["student"] },
  });
  assert.equal(r.status, 422);
  assert.equal((r.body as any).error, "VALIDATION");
  assert.ok(!/TypeError|destructure|undefined/.test(JSON.stringify(r.body)));
});
test("GATEWAY: lists only services visible to the actor and describes one", async () => {
  const l = await gw({
    method: "GET",
    path: "/poe/services",
    body: null,
    actor: { id: "x", roles: ["student"] },
  });
  assert.ok((l.body as any[]).length > 20);
  const d = await gw({
    method: "GET",
    path: "/poe/services/POE-CORE-012",
    body: null,
    actor: { id: "x", roles: ["student"] },
  });
  assert.equal((d.body as any).code, "POE-CORE-012");
  assert.equal(
    (
      await gw({
        method: "POST",
        path: "/poe/services/POE-NOPE-000",
        body: {},
        actor: { id: "x", roles: ["student"] },
      })
    ).status,
    404,
  );
});
test("GATEWAY: service happy path through the gateway returns data and audits", async () => {
  const log: any[] = [];
  const g = createGateway({ audit: (e) => log.push(e) });
  const r = await g({
    method: "POST",
    path: "/poe/services/POE-CORE-003",
    body: { op: "generate" },
    actor: { id: "u", roles: ["student"] },
  });
  assert.equal(r.status, 200);
  assert.equal(log[0].ok, true);
});
test("REGISTRY: services have unique feature codes", () => {
  const codes = ALL_SERVICES.map((s) => s.meta.code);
  assert.equal(new Set(codes).size, codes.length);
});
import { call, actor, throws } from "./helpers";
test("ACCESS-CHECK: learner cannot read another learner's portfolio via the access policy", () => {
  throws(
    () =>
      call(
        "POE-SEC-009",
        { portfolio: { id: "P1", learnerId: "L1", programmeId: "X" }, action: "view", grants: [] },
        actor("L2", "student"),
      ),
    /denied/,
  );
});
