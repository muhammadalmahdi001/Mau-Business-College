// B5: an approved DPR-033 retention exception must make the retention run skip that record class.
// Run against a live server (BASE) with the same DATABASE_URL and PRISMA_PG_ADAPTER=1.
import { call, check, report } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { run } from "../src/lib/lawful-deletion-service.js";
const D = "/registry-b4-dpr";
const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
async function main() {
  await prisma.retentionRule.upsert({
    where: { recordClass: "chat_messages" },
    update: { enabled: true, action: "delete", retainDays: 30 },
    create: {
      recordClass: "chat_messages",
      retainDays: 30,
      action: "delete",
      basis: "B5 test",
      enabled: true,
      updatedById: "cmxe5nvqj00000j7d0dtxslwh",
    } as never,
  });
  const before = (await run(null, true)).results.find((r) => r.recordClass === "chat_messages");
  await check(
    "before: class is not held",
    "SUPER_ADMIN",
    "GET",
    "/health",
    undefined,
    () => before?.outcome === "would delete",
  );
  const ex = await call("ICT_ADMIN", "POST", `${D}/retention-exceptions`, {
    recordClass: "chat_messages",
    scopeNote: "Support chats cited in the fee dispute",
    reason: "Held for the pending fee dispute with a former applicant.",
    legalBasis: "legal_claim",
    reference: "HC-B5",
    proposedUntil: iso(120),
    reviewEveryDays: 60,
  });
  await check(
    "exception requested",
    "SUPER_ADMIN",
    "GET",
    "/health",
    undefined,
    () => ex.status === 201,
  );
  const pending = (await run(null, true)).results.find((r) => r.recordClass === "chat_messages");
  await check(
    "pending exception does not hold yet",
    "SUPER_ADMIN",
    "GET",
    "/health",
    undefined,
    () => pending?.outcome === "would delete",
  );
  await check(
    "principal approves",
    "PRINCIPAL",
    "POST",
    `${D}/retention-exceptions/${ex.body.id}/decide`,
    { approve: true, note: "Approved pending the dispute." },
    200,
  );
  const held = (await run(null, true)).results.find((r) => r.recordClass === "chat_messages");
  await check(
    "approved exception holds the class",
    "SUPER_ADMIN",
    "GET",
    "/health",
    undefined,
    () => held?.outcome === "held",
  );
  await check(
    "revoke",
    "PRINCIPAL",
    "POST",
    `${D}/retention-exceptions/${ex.body.id}/revoke`,
    { note: "Dispute settled, revoking." },
    200,
  );
  const after = (await run(null, true)).results.find((r) => r.recordClass === "chat_messages");
  await check(
    "revoked exception releases the class",
    "SUPER_ADMIN",
    "GET",
    "/health",
    undefined,
    () => after?.outcome === "would delete",
  );
  report();
  await prisma.$disconnect();
}
main();
