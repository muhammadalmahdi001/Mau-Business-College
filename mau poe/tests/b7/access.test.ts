import test from "node:test";
import assert from "node:assert/strict";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import { createApp } from "../../src/backend/runtime/app";
import { PoeError } from "../../src/backend/core/service";
import { ALL_ROLES } from "../../src/backend/core/types";
import { C } from "../../src/backend/runtime/collections";

// Access control per feature, in the running runtime: every role the service does NOT list is refused with 403 before any input is read, and a refused call changes nothing
// (no record is written to the store, the audit chain head does not move). Services open to every role are skipped.
const app = createApp({ secret: "access-test-secret-0123456789abcdefghij" });
const snapshot = () =>
  JSON.stringify([
    app.store.collections().map((c) => [c, app.store.count(c)]),
    app.store.get(C.audit, "head"),
  ]);
for (const [code, s] of Object.entries(SERVICES_BY_CODE).sort()) {
  const allowed = s.meta.roles;
  if (allowed === "any") continue;
  const denied = ALL_ROLES.filter((r) => !allowed.includes(r));
  if (!denied.length) continue;
  test(`${code}: every role outside the permitted list is refused with 403 and nothing is written`, async () => {
    const before = snapshot();
    for (const r of denied)
      await assert.rejects(
        async () => app.rt.call(code, { op: "list" }, { id: `u-${r}`, roles: [r] }),
        (e: unknown) => e instanceof PoeError && e.status === 403,
        `${code}: ${r} was not refused`,
      );
    await assert.rejects(
      async () => app.rt.call(code, {}, { id: "nobody", roles: [] }),
      (e: unknown) => e instanceof PoeError && e.status === 403,
    );
    assert.equal(snapshot(), before);
  });
}
test("ACCESS: the permitted roles do reach the service (the 403 is not a blanket refusal)", async () => {
  let reached = 0;
  for (const [code, s] of Object.entries(SERVICES_BY_CODE)) {
    if (s.meta.roles === "any") continue;
    try {
      await app.rt.call(code, {}, { id: "ok", roles: [s.meta.roles[0]] });
      reached++;
    } catch (e) {
      assert.ok(
        e instanceof PoeError && !/role not permitted/.test(e.message),
        `${code}: its own first role was refused by the role gate`,
      );
      reached++;
    }
  }
  assert.ok(reached > 500);
});
