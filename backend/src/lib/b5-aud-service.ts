// B5 AUD-011 — financial-control testing: the auditor plans a test, draws or lists a sample, records pass/exception per item and concludes.
// A deficient or ineffective conclusion on a test linked to an internal audit raises an AuditFinding on that audit.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, people, type Actor } from "./gov-common.js";
import * as R from "./b5-aud-rules.js";

export const TESTERS = ["AUDITOR", "SUPER_ADMIN"] as const;
export const READERS = [...TESTERS, "PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayTest = (a: Actor) => {
  if (!isIn(TESTERS, a.role)) fail(403, "Only internal audit can change control tests.");
};
const mayRead = (a: Actor) => {
  if (!isIn(READERS, a.role)) fail(403, "Not available for your role.");
};

export async function options(actor: Actor) {
  mayRead(actor);
  const audits = await prisma.internalAudit.findMany({
    where: { status: { not: "completed" } },
    select: { id: true, title: true },
    orderBy: { scheduledAt: "desc" },
    take: 100,
  });
  return { areas: R.AREAS, drawable: R.DRAWABLE, audits, canTest: isIn(TESTERS, actor.role) };
}
/** How many items the system holds for an area and period, so the auditor can set the population honestly. */
export async function populationFor(actor: Actor, area: string, from: Date, to: Date) {
  mayRead(actor);
  if (!R.DRAWABLE.includes(area)) return { known: false, population: null, minSample: null };
  const n =
    area === "receipts"
      ? await prisma.payment.count({ where: { paidAt: { gte: from, lt: to } } })
      : await prisma.expense.count({ where: { incurredAt: { gte: from, lt: to } } });
  return { known: true, population: n, minSample: R.minSample(n) };
}
const shape = (t: any, who: Map<string, any>, ta: R.Tally) => ({
  id: t.id,
  code: t.code,
  controlName: t.controlName,
  area: t.area,
  objective: t.objective,
  procedure: t.procedure,
  auditId: t.auditId,
  population: t.population,
  sampleSize: t.sampleSize,
  tolerableExceptions: t.tolerableExceptions,
  periodFrom: t.periodFrom,
  periodTo: t.periodTo,
  status: t.status,
  conclusion: t.conclusion,
  conclusionNote: t.conclusionNote,
  findingId: t.findingId,
  tester: nameOf(who, t.testerId),
  concludedAt: t.concludedAt,
  tally: ta,
  suggested:
    ta.tested === ta.total && ta.total > 0 ? R.suggestConclusion(ta, t.tolerableExceptions) : null,
});
export async function list(actor: Actor) {
  mayRead(actor);
  const rows = await prisma.auditControlTest.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { samples: { select: { result: true } } },
  });
  const who = await people(rows.map((r) => r.testerId));
  const items = rows.map((r) => shape(r, who, R.tally(r.samples)));
  return {
    items,
    tally: {
      open: items.filter((i) => ["planned", "testing"].includes(i.status)).length,
      effective: items.filter((i) => i.conclusion === "effective").length,
      notEffective: items.filter(
        (i) => i.conclusion === "deficient" || i.conclusion === "ineffective",
      ).length,
    },
  };
}
export async function detail(actor: Actor, id: string) {
  mayRead(actor);
  const t = await prisma.auditControlTest.findUnique({
    where: { id },
    include: { samples: { orderBy: { reference: "asc" } } },
  });
  if (!t) fail(404, "That test does not exist.");
  const who = await people([t.testerId]);
  return {
    ...shape(t, who, R.tally(t.samples)),
    samples: t.samples.map((s) => ({
      id: s.id,
      reference: s.reference,
      amountKes: s.amountKes,
      result: s.result,
      note: s.note,
      testedAt: s.testedAt,
    })),
  };
}
export async function create(actor: Actor, i: R.TestInput & { auditId?: string | null }) {
  mayTest(actor);
  const bad = R.testProblem(i);
  if (bad) fail(400, bad);
  if (i.auditId) {
    const a = await prisma.internalAudit.findUnique({ where: { id: i.auditId } });
    if (!a) fail(400, "That internal audit does not exist.");
  }
  if (R.DRAWABLE.includes(i.area)) {
    const p = await populationFor(actor, i.area, i.periodFrom, i.periodTo);
    if (p.known && p.population !== i.population)
      fail(
        400,
        `The system holds ${p.population} items for that period; the population must match.`,
      );
  }
  const now = new Date();
  const n =
    (await prisma.auditControlTest.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const t = await prisma.auditControlTest.create({
    data: {
      code: R.testCode(n, now),
      controlName: i.controlName.trim(),
      area: i.area,
      objective: i.objective.trim(),
      procedure: i.procedure.trim(),
      auditId: i.auditId || null,
      population: i.population,
      sampleSize: i.sampleSize,
      tolerableExceptions: i.tolerableExceptions,
      periodFrom: i.periodFrom,
      periodTo: i.periodTo,
      testerId: actor.id,
    },
  });
  await audit(actor, "CONTROL_TEST_PLANNED", "AuditControlTest", t.id, {
    code: t.code,
    area: t.area,
  });
  return { id: t.id, code: t.code };
}
const loadOpen = async (id: string) => {
  const t = await prisma.auditControlTest.findUnique({ where: { id } });
  if (!t) fail(404, "That test does not exist.");
  if (["concluded", "cancelled"].includes(t.status))
    fail(409, `A ${t.status} test cannot be changed.`);
  return t;
};
/** Draws the sample from the system's own records with a seed that is stored in the audit trail, so it can be reproduced. Also notes what the records themselves show. */
export async function drawSample(actor: Actor, id: string, seed: number) {
  mayTest(actor);
  const t = await loadOpen(id);
  if (!R.DRAWABLE.includes(t.area))
    fail(
      400,
      "The system can only draw samples for fee receipts and payments. List the items by hand for this area.",
    );
  if (await prisma.auditControlSample.count({ where: { testId: id } }))
    fail(409, "A sample is already listed. Remove it before drawing again.");
  const range = { gte: t.periodFrom, lt: t.periodTo };
  let rows: { reference: string; amountKes: number; note: string | null }[];
  if (t.area === "receipts") {
    const pays = await prisma.payment.findMany({
      where: { paidAt: range },
      orderBy: { id: "asc" },
      select: {
        reference: true,
        amount: true,
        reversedAt: true,
        receipt: { select: { id: true } },
      },
    });
    rows = R.drawIndexes(pays.length, t.sampleSize, seed).map((i) => {
      const p = pays[i];
      const flags = [
        !p.receipt ? "no receipt issued" : "",
        p.reversedAt ? "payment was reversed" : "",
      ].filter(Boolean);
      return {
        reference: p.reference,
        amountKes: Math.round(Number(p.amount)),
        note: flags.length ? `System check: ${flags.join("; ")}.` : null,
      };
    });
  } else {
    const ex = await prisma.expense.findMany({
      where: { incurredAt: range },
      orderBy: { id: "asc" },
      select: { id: true, description: true, amount: true, approvedById: true },
    });
    rows = R.drawIndexes(ex.length, t.sampleSize, seed).map((i) => {
      const e = ex[i];
      return {
        reference: `${e.id.slice(-8)} ${e.description.slice(0, 60)}`,
        amountKes: Math.round(Number(e.amount)),
        note: e.approvedById ? null : "System check: no approver recorded.",
      };
    });
  }
  if (rows.length < t.sampleSize)
    fail(
      409,
      `Only ${rows.length} items exist in that period; the population recorded on the test is ${t.population}.`,
    );
  await prisma.$transaction([
    prisma.auditControlSample.createMany({ data: rows.map((r) => ({ testId: id, ...r })) }),
    prisma.auditControlTest.update({ where: { id }, data: { status: "testing" } }),
  ]);
  await audit(actor, "CONTROL_SAMPLE_DRAWN", "AuditControlTest", id, { seed, size: rows.length });
  return { drawn: rows.length, seed };
}
export async function addSamples(
  actor: Actor,
  id: string,
  items: { reference: string; amountKes?: number | null }[],
) {
  mayTest(actor);
  const t = await loadOpen(id);
  const have = await prisma.auditControlSample.findMany({
    where: { testId: id },
    select: { reference: true },
  });
  const refs = new Set(have.map((h) => h.reference.toLowerCase()));
  const clean = items
    .map((i) => ({ reference: i.reference.trim(), amountKes: i.amountKes ?? null }))
    .filter((i) => i.reference);
  if (!clean.length) fail(400, "List at least one item.");
  for (const c of clean) {
    if (refs.has(c.reference.toLowerCase())) fail(400, `"${c.reference}" is listed twice.`);
    refs.add(c.reference.toLowerCase());
  }
  if (have.length + clean.length > t.sampleSize)
    fail(400, `The sample size is ${t.sampleSize}; ${have.length} are already listed.`);
  await prisma.$transaction([
    prisma.auditControlSample.createMany({ data: clean.map((c) => ({ testId: id, ...c })) }),
    prisma.auditControlTest.update({ where: { id }, data: { status: "testing" } }),
  ]);
  await audit(actor, "CONTROL_SAMPLE_LISTED", "AuditControlTest", id, { added: clean.length });
  return { added: clean.length };
}
export async function recordResult(
  actor: Actor,
  id: string,
  sampleId: string,
  result: "pass" | "exception",
  note: string,
) {
  mayTest(actor);
  await loadOpen(id);
  const s = await prisma.auditControlSample.findUnique({ where: { id: sampleId } });
  if (!s || s.testId !== id) fail(404, "That sample item does not exist.");
  if (result === "exception" && note.trim().length < 10)
    fail(400, "Describe the exception in at least 10 characters.");
  await prisma.auditControlSample.update({
    where: { id: sampleId },
    data: { result, note: note.trim() || s.note, testedAt: new Date() },
  });
  await audit(actor, "CONTROL_SAMPLE_TESTED", "AuditControlSample", sampleId, { result });
  return { ok: true };
}
export async function conclude(actor: Actor, id: string, conclusion: string, note: string) {
  mayTest(actor);
  const t = await prisma.auditControlTest.findUnique({
    where: { id },
    include: { samples: { select: { result: true } } },
  });
  if (!t) fail(404, "That test does not exist.");
  const bad = R.concludeProblem({
    status: t.status,
    sampleSize: t.sampleSize,
    tally: R.tally(t.samples),
    tolerable: t.tolerableExceptions,
    conclusion,
    note,
  });
  if (bad) fail(409, bad);
  let findingId: string | null = null;
  if (conclusion !== "effective" && t.auditId) {
    const ta = R.tally(t.samples);
    const f = await prisma.auditFinding.create({
      data: {
        auditId: t.auditId,
        description: `${t.code} ${t.controlName}: ${ta.exceptions} exceptions in ${ta.tested} items tested (${t.tolerableExceptions} tolerable). ${note.trim()}`,
        severity: R.findingSeverity(conclusion),
      },
    });
    findingId = f.id;
  }
  await prisma.auditControlTest.update({
    where: { id },
    data: {
      status: "concluded",
      conclusion,
      conclusionNote: note.trim(),
      concludedAt: new Date(),
      findingId,
    },
  });
  await audit(actor, "CONTROL_TEST_CONCLUDED", "AuditControlTest", id, { conclusion, findingId });
  return { ok: true, conclusion, findingId };
}
export async function cancel(actor: Actor, id: string, note: string) {
  mayTest(actor);
  await loadOpen(id);
  if (note.trim().length < 10) fail(400, "Say why in at least 10 characters.");
  await prisma.auditControlTest.update({
    where: { id },
    data: { status: "cancelled", conclusionNote: note.trim() },
  });
  await audit(actor, "CONTROL_TEST_CANCELLED", "AuditControlTest", id, { note: note.trim() });
  return { ok: true };
}
