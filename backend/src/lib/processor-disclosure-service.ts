// A38 PRV009 — third-party integration disclosures. The learner-facing view of the processor inventory: which outside organisations handle personal data, what they do, which categories, where,
// and whether a data-processing agreement is in force. Contact addresses and internal risk tiers are never shown. Retired processors are omitted; those without a valid agreement are flagged to staff.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
const STAFF = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR", "QA_OFFICER"];
const dpaOk = (p: { dpaSignedOn: Date | null; dpaExpiresOn: Date | null }, now: Date) =>
  !!p.dpaSignedOn && (!p.dpaExpiresOn || p.dpaExpiresOn > now);
export async function publicList(now = new Date()) {
  const rows = await prisma.processorRecord.findMany({
    where: { status: "active" },
    orderBy: { name: "asc" },
    take: 200,
  });
  return {
    updated: now.toISOString().slice(0, 10),
    organisations: rows.map((p) => ({
      name: p.name,
      whatTheyDo: p.service,
      dataCategories: p.dataCategories as string[],
      country: p.country,
      agreementInForce: dpaOk(p, now),
    })),
    yourRights:
      "You can ask us what each organisation holds about you and object to sharing that is not required by law.",
  };
}
export async function gaps(actor: { role: string }, now = new Date()) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.processorRecord.findMany({ where: { status: "active" }, take: 200 });
  return rows
    .filter((p) => !dpaOk(p, now))
    .map((p) => ({
      id: p.id,
      name: p.name,
      signed: !!p.dpaSignedOn,
      expired: !!p.dpaExpiresOn && p.dpaExpiresOn <= now,
    }));
}
