import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack } from "../helpers/stack.mjs";
let S, st;
before(async () => {
  S = await startStack();
  st = (await S.login("student@demo.test")).json;
});
after(async () => {
  await S.stop();
});

test("E2E: one sign-in -> real VBL business work AND real VTL lab runs, through the single gateway origin", async () => {
  // VBL: the demo student's virtual company with its generated trading history and ledger (VBL's own services)
  const cos = await S.call("/api/v1/vbl/companies", { token: st.vbl.token });
  assert.equal(cos.status, 200, cos.text);
  const list = cos.json.items || cos.json;
  assert.ok(list.length >= 1, "student has a virtual company");
  const cid = list[0].id;
  const tb = await S.call(`/api/v1/companies/${cid}/trial-balance`, { token: st.vbl.token });
  assert.equal(tb.status, 200, tb.text);
  // VTL: pick a student-level lab service and RUN it with its default inputs (real computation, persisted attempt)
  const cat = await S.call("/api/v1/vtl/services", { token: st.vtl.token });
  assert.equal(cat.status, 200);
  const items = cat.json.services || cat.json.items || cat.json;
  assert.ok(items.length > 300, `VTL catalogue visible (${items.length})`);
  const svc = items.find(
    (x) =>
      x.actor === "student" &&
      !x.stateful &&
      (x.fields || []).every((f) => f.default !== undefined),
  );
  assert.ok(svc, "a runnable student service exists");
  const input = Object.fromEntries((svc.fields || []).map((f) => [f.name, f.default]));
  const run = await S.call(`/api/v1/vtl/services/${svc.id}/run`, {
    method: "POST",
    token: st.vtl.token,
    body: { input },
  });
  assert.equal(run.status, 200, `${svc.id}: ${run.text.slice(0, 300)}`);
  const ws = await S.call("/api/v1/vtl/workspace", { token: st.vtl.token });
  assert.ok(JSON.stringify(ws.json).includes(svc.id), "attempt persisted in the student workspace");
  // the same unified identity is what both subsystems know the student by
  assert.match(st.unified.unified_id, /^mp_/);
  assert.equal(
    S.gw.store.get("SELECT vtl_user_id FROM identities WHERE unified_id=?", st.unified.unified_id)
      .vtl_user_id,
    st.unified.unified_id,
  );
});
test("E2E: a student cannot reach trainer/admin surfaces of either lab with the unified session", async () => {
  assert.equal((await S.call("/api/v1/vtl/system/status", { token: st.vtl.token })).status, 403);
  assert.equal((await S.call("/api/v1/vbl/users", { token: st.vbl.token })).status, 403);
  assert.equal(
    (await S.call("/api/v1/integration/identities", { token: st.vbl.token })).status,
    403,
  );
});
test("E2E: a trainer session spans both labs with trainer rights only", async () => {
  const t = (await S.login("trainer@demo.test")).json;
  assert.equal(t.vtl.role, "trainer");
  assert.equal((await S.call("/api/v1/vtl/system/status", { token: t.vtl.token })).status, 200);
  assert.equal((await S.call("/api/v1/vtl/audit/verify", { token: t.vtl.token })).status, 200);
  assert.equal(
    (await S.call("/api/v1/integration/dead-letters", { token: t.vbl.token })).status,
    403,
  );
});
