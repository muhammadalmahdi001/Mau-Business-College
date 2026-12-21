// A45 TST032 — real-Postgres: seal the audit log, verify it, tamper with an entry, verify again and see the break.
import assert from "node:assert/strict";
import { dbTest, useDb, resetDb } from "../helpers/db.js";
import { sealNow } from "../../src/lib/audit-log-seal-service.js";
import * as pack from "../../src/lib/tests-audit-log-integrity-service.js";
const prisma = await useDb();
const admin = { id: "tst-admin", role: "SUPER_ADMIN" } as never;
dbTest("a sealed audit log verifies, and an edited entry breaks the chain", async () => {
  await resetDb(prisma);
  await prisma.user.create({
    data: {
      id: "u1",
      email: "audit-log-integrity@test.local",
      passwordHash: "test",
      role: "SUPER_ADMIN",
    },
  });
  const old = new Date(Date.now() - 3_600_000);
  for (let i = 0; i < 4; i++)
    await prisma.auditLog.create({
      data: {
        userId: "u1",
        action: "LOGIN",
        entityType: "User",
        entityId: "u1",
        metadata: { i },
        createdAt: new Date(old.getTime() + i * 1000),
      } as never,
    });
  const s = await sealNow(new Date());
  assert.equal(s.sealed, 4);
  assert.equal(((await pack.verifyStored(admin)) as { ok: boolean }).ok, true);
  const row = await prisma.auditLog.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  await prisma.auditLog.update({ where: { id: row.id }, data: { action: "GRADE_CHANGED" } });
  const v = (await pack.verifyStored(admin)) as { ok: boolean; firstBroken: number | null };
  assert.equal(v.ok, false);
  assert.equal(v.firstBroken, 1);
  const st = await pack.selfCheck(admin);
  assert.equal(st.failed, 0);
});
