import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/backend/runtime/app";
import { C } from "../../src/backend/runtime/collections";
import { hashPassword } from "../../src/backend/core/crypto";
import { seedDemo, seedDemoUsers } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2, seedDemoUsersF2 } from "../../src/backend/runtime/demo-seed-f2";
import { seedDemoF3, seedDemoUsersF3 } from "../../src/backend/runtime/demo-seed-f3";
import { seedDemoF4All } from "../../src/backend/runtime/demo-seed-f4";
import { planPurge, purgeDemo, DEMO_USERNAME } from "../../src/backend/runtime/demo-purge";
import { suspendedIds } from "../../src/backend/bff/admin";

const SECRET = "purge-test-secret-Xk9fQ2mZp7LwR4vT8nYb3JcHd6sGa1UeNq5";
async function seeded() {
  const dir = mkdtempSync(join(tmpdir(), "purge-"));
  const app = createApp({ secret: SECRET, dataDir: dir, allowDevActorHeader: false });
  await seedDemo(app);
  seedDemoUsers(app, "demo-pass-12345", hashPassword);
  await seedDemoF2(app);
  seedDemoUsersF2(app, "demo-pass-12345", hashPassword);
  await seedDemoF3(app);
  seedDemoUsersF3(app, "demo-pass-12345", hashPassword);
  await seedDemoF4All(app);
  return {
    app,
    dir,
    done: () => {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const users = (app: any) => app.store.list(C.users).map((u: any) => u.doc.username as string);

test("POE-F9-PURGE-001: a dry run lists what would go and changes nothing", async () => {
  const s = await seeded();
  try {
    const before = users(s.app);
    assert.ok(
      before.some((u: string) => DEMO_USERNAME.test(u)),
      "demo accounts exist",
    );
    const plan = await planPurge(s.app);
    assert.ok(plan.users.length > 0 && plan.records.length > 0);
    const r = await purgeDemo(s.app, { confirm: false });
    assert.equal(r.executed, false);
    assert.deepEqual(users(s.app), before);
  } finally {
    s.done();
  }
});

test("POE-F9-PURGE-002: confirmed purge removes demo accounts and records, keeps real ones, blocks old tokens, and takes a verified backup first", async () => {
  const s = await seeded();
  try {
    // a real account and a real record that must survive
    s.app.store.put(C.users, "real.admin", {
      username: "real.admin",
      passwordHash: hashPassword("a-real-password-1", "x" as never) ?? "",
      roles: ["system_admin"],
      actorId: "real-admin-1",
    });
    const r = await purgeDemo(s.app, { confirm: true });
    assert.equal(r.executed, true);
    assert.ok(r.backup, "a backup was taken");
    assert.deepEqual(
      users(s.app).filter((u: string) => DEMO_USERNAME.test(u)),
      [],
      "no demo account remains",
    );
    assert.ok(users(s.app).includes("real.admin"), "the real account is untouched");
    for (const rec of r.records)
      assert.ok(
        s.app.store.get(rec.collection, rec.id) == null,
        `${rec.collection}/${rec.id} was removed`,
      );
    const sus = suspendedIds(s.app.store);
    assert.ok(sus.length >= r.users.length, "issued demo tokens are cut off");
    const again = await planPurge(s.app);
    assert.equal(again.users.length, 0);
    assert.equal(again.records.length, 0, "nothing left to purge");
  } finally {
    s.done();
  }
});

test("POE-F9-PURGE-003: refuses when a real account acts as a person the demo created", async () => {
  const s = await seeded();
  try {
    const personId = (await planPurge(s.app)).records.find(
      (x) => x.collection === C.person || x.collection === C.staff,
    )!.id;
    s.app.store.put(C.users, "imposter", {
      username: "imposter",
      passwordHash: "x",
      roles: ["trainer"],
      actorId: personId,
    });
    const r = await purgeDemo(s.app, { confirm: true });
    assert.equal(r.executed, false);
    assert.match(r.blockers.join(), /imposter/);
    assert.ok(
      users(s.app).some((u: string) => DEMO_USERNAME.test(u)),
      "nothing was removed",
    );
  } finally {
    s.done();
  }
});
