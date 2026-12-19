// A36 SEC047 — third-party processor inventory. Every outside company that handles personal data for the college is listed with what it does, which data, where it processes it, risk tier and its data-processing agreement (signed / expiry); the inventory flags missing or expiring agreements and reviews that are overdue, and a person records each review.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { dpaProblem, dpaState, processorProblem, reviewDue } from "./a36-sec-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"];
const READ = [...WRITE, "AUDITOR", "REGISTRAR"];
const need = (a: { role: string }) => {
  if (!WRITE.includes(a.role))
    fail(403, "Only ICT or the principal can manage the processor inventory.");
};
const view = (p: any, now: Date) => ({
  ...p,
  dpa: dpaState(p.dpaSignedOn, p.dpaExpiresOn, now),
  reviewOverdue: reviewDue(p.lastReviewedAt, p.reviewEveryDays, p.createdAt, now),
});
export async function add(
  actor: { id: string; role: string },
  p: {
    name: string;
    service: string;
    dataCategories: string[];
    country: string;
    riskTier?: string;
    contactEmail?: string | null;
    reviewEveryDays?: number;
  },
  now = new Date(),
) {
  need(actor);
  const x = { ...p, riskTier: p.riskTier ?? "medium" };
  const bad = processorProblem(x);
  if (bad) return fail(400, bad);
  if (await prisma.processorRecord.findUnique({ where: { name: p.name.trim() } }))
    return fail(409, "That processor is already listed.");
  const row = await prisma.processorRecord.create({
    data: {
      name: p.name.trim(),
      service: p.service.trim(),
      dataCategories: p.dataCategories,
      country: p.country.trim(),
      contactEmail: p.contactEmail ?? null,
      riskTier: x.riskTier,
      reviewEveryDays: Math.min(730, Math.max(30, p.reviewEveryDays ?? 365)),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "PROCESSOR_ADDED", "ProcessorRecord", row.id);
  return view(row, now);
}
export async function recordAgreement(
  actor: { id: string; role: string },
  id: string,
  signedOn: Date,
  expiresOn: Date | null,
  now = new Date(),
) {
  need(actor);
  const bad = dpaProblem(signedOn, expiresOn, now);
  if (bad) return fail(400, bad);
  const p = await prisma.processorRecord.findUnique({ where: { id } });
  if (!p) return fail(404, "Processor not found.");
  const row = await prisma.processorRecord.update({
    where: { id },
    data: { dpaSignedOn: signedOn, dpaExpiresOn: expiresOn },
  });
  await audit(actor.id, "PROCESSOR_DPA_RECORDED", "ProcessorRecord", id);
  return view(row, now);
}
export async function recordReview(
  actor: { id: string; role: string },
  id: string,
  now = new Date(),
) {
  need(actor);
  const p = await prisma.processorRecord.findUnique({ where: { id } });
  if (!p) return fail(404, "Processor not found.");
  const row = await prisma.processorRecord.update({ where: { id }, data: { lastReviewedAt: now } });
  await audit(actor.id, "PROCESSOR_REVIEWED", "ProcessorRecord", id);
  return view(row, now);
}
export async function retire(actor: { id: string; role: string }, id: string) {
  need(actor);
  const p = await prisma.processorRecord.findUnique({ where: { id } });
  if (!p) return fail(404, "Processor not found.");
  await prisma.processorRecord.update({ where: { id }, data: { status: "retired" } });
  await audit(actor.id, "PROCESSOR_RETIRED", "ProcessorRecord", id);
  return { retired: true };
}
export async function inventory(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = (
    await prisma.processorRecord.findMany({
      where: { status: "active" },
      orderBy: { name: "asc" },
      take: 300,
    })
  ).map((p) => view(p, now));
  return {
    processors: rows,
    summary: {
      total: rows.length,
      noAgreement: rows.filter((r) => r.dpa === "missing").length,
      expired: rows.filter((r) => r.dpa === "expired").length,
      expiring: rows.filter((r) => r.dpa === "expiring").length,
      reviewOverdue: rows.filter((r) => r.reviewOverdue).length,
      abroad: rows.filter((r) => !/^(ke|kenya)$/i.test(r.country.trim())).length,
    },
  };
}
export const dpaOf = async (id: string, now = new Date()) => {
  const p = await prisma.processorRecord.findUnique({ where: { id } });
  return p ? dpaState(p.dpaSignedOn, p.dpaExpiresOn, now) : null;
};
