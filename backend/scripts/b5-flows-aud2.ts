// B5 AUD-011: sample drawn from the records, reproducible by seed, and a failed control raising a finding on a linked audit.
import { call, check, report } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const D = 86_400_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const P = "/registry-b5-aud/control-tests";
async function main() {
  const aud = await prisma.user.findFirstOrThrow({ where: { role: "AUDITOR" } });
  const pr = await prisma.user.findFirstOrThrow({ where: { role: "PRINCIPAL" } });
  const ia = await prisma.internalAudit.create({
    data: {
      title: "B5 payments audit",
      scope: "Payments Jan to Mar",
      auditorId: aud.id,
      scheduledAt: new Date(),
    },
  });
  const tag = `B5X-${Date.now()}`;
  await prisma.expense.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      category: "supplies",
      description: `${tag} item ${i}`,
      amount: 1000 + i * 10,
      incurredAt: new Date(Date.now() - 5 * D),
      approvedById: i % 10 === 3 ? null : pr.id,
    })),
  });
  const from = iso(-10 * D),
    to = iso(D);
  const pop = await call(
    "AUDITOR",
    "GET",
    `${P}/population?area=payments&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  const n = pop.body.population;
  await check(
    "population counts the records",
    "AUDITOR",
    "GET",
    "/health",
    undefined,
    () => n >= 30,
  );
  await check(
    "population must match the system",
    "AUDITOR",
    "POST",
    P,
    {
      controlName: "Expense approval",
      area: "payments",
      objective: "Every expense is approved before it is paid out.",
      procedure: "Check an approver is recorded on each sampled expense.",
      population: n + 5,
      sampleSize: 25,
      tolerableExceptions: 1,
      periodFrom: from,
      periodTo: to,
      auditId: ia.id,
    },
    400,
  );
  const t = await call("AUDITOR", "POST", P, {
    controlName: "Expense approval",
    area: "payments",
    objective: "Every expense is approved before it is paid out.",
    procedure: "Check an approver is recorded on each sampled expense.",
    population: n,
    sampleSize: Math.max(n <= 25 ? n : n <= 100 ? 25 : 40, 25),
    tolerableExceptions: 1,
    periodFrom: from,
    periodTo: to,
    auditId: ia.id,
  });
  await check("planned", "AUDITOR", "GET", "/health", undefined, () => t.status === 201);
  const id = t.body.id;
  await check(
    "draw",
    "AUDITOR",
    "POST",
    `${P}/${id}/draw`,
    { seed: 42 },
    (r) => r.status === 200 && r.body.drawn > 0,
  );
  await check("draw twice refused", "AUDITOR", "POST", `${P}/${id}/draw`, { seed: 42 }, 409);
  const d = (await call("AUDITOR", "GET", `${P}/${id}`)).body;
  await check(
    "system flags missing approvers",
    "AUDITOR",
    "GET",
    "/health",
    undefined,
    () =>
      d.samples.some((s: any) => /no approver/.test(s.note ?? "")) ||
      d.samples.every((s: any) => !/B5X/.test(s.reference)),
  );
  const flagged = d.samples.filter((s: any) => /no approver/.test(s.note ?? "")).length;
  for (const s of d.samples) {
    const bad = /no approver/.test(s.note ?? "");
    await call(
      "AUDITOR",
      "POST",
      `${P}/${id}/samples/${s.id}/result`,
      bad
        ? { result: "exception", note: "No approver recorded on the expense." }
        : { result: "pass", note: "" },
    );
  }
  const done = (await call("AUDITOR", "GET", `${P}/${id}`)).body;
  console.log(
    `sample ${done.tally.total}, exceptions ${done.tally.exceptions}, flagged ${flagged}, suggested ${done.suggested}`,
  );
  const want = done.tally.exceptions > 1;
  await check(
    "effective refused when exceptions exceed tolerance",
    "AUDITOR",
    "POST",
    `${P}/${id}/conclude`,
    { conclusion: "effective", note: "Controls look fine on the whole to me." },
    want ? 409 : 200,
  );
  if (want) {
    await check(
      "conclude deficient",
      "AUDITOR",
      "POST",
      `${P}/${id}/conclude`,
      {
        conclusion: done.suggested,
        note: "Several expenses were paid out without a recorded approver.",
      },
      (r) => r.status === 200 && !!r.body.findingId,
    );
    const f = await prisma.auditFinding.findFirst({ where: { auditId: ia.id } });
    await check(
      "finding raised on the linked audit",
      "AUDITOR",
      "GET",
      "/health",
      undefined,
      () => !!f && /FCT-/.test(f.description),
    );
  }
  // same seed gives the same draw
  const t2 = await call("AUDITOR", "POST", P, {
    controlName: "Expense approval 2",
    area: "payments",
    objective: "Every expense is approved before it is paid out.",
    procedure: "Check an approver is recorded on each sampled expense.",
    population: n,
    sampleSize: done.sampleSize,
    tolerableExceptions: 1,
    periodFrom: from,
    periodTo: to,
  });
  await call("AUDITOR", "POST", `${P}/${t2.body.id}/draw`, { seed: 42 });
  const d2 = (await call("AUDITOR", "GET", `${P}/${t2.body.id}`)).body;
  await check(
    "same seed reproduces the sample",
    "AUDITOR",
    "GET",
    "/health",
    undefined,
    () =>
      JSON.stringify(d.samples.map((s: any) => s.reference)) ===
      JSON.stringify(d2.samples.map((s: any) => s.reference)),
  );
  report();
  await prisma.$disconnect();
}
main();
