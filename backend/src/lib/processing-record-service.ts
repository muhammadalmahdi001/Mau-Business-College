// A38 PRV018 — data processing records, Article-30 style. Each processing activity states its purpose, lawful basis, data categories, whose data, recipients, retention, any transfer abroad and an owner,
// and must be reviewed yearly. The register can be exported as CSV for the Data Protection Commissioner; overdue reviews are listed.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { processingProblem, reviewOverdue } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"],
  READ = [...WRITE, "AUDITOR"];
type P = {
  name: string;
  purpose: string;
  legalBasis: string;
  dataCategories: string[];
  dataSubjects: string[];
  recipients: string[];
  retention: string;
  transfers?: string;
};
export async function save(actor: { id: string; role: string }, p: P) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = processingProblem(p);
  if (bad) return fail(400, bad);
  const data = {
    purpose: p.purpose.trim(),
    legalBasis: p.legalBasis,
    dataCategories: p.dataCategories as never,
    dataSubjects: p.dataSubjects as never,
    recipients: p.recipients as never,
    retention: p.retention.trim(),
    transfers: p.transfers?.trim() || null,
    ownerId: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.processingActivity.upsert({
    where: { name: p.name.trim() },
    create: { name: p.name.trim(), ...data },
    update: data,
  });
  await audit(actor.id, "PRIVACY_PROCESSING_SAVED", "ProcessingActivity", row.id, { name: p.name });
  return row;
}
export async function review(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.processingActivity.updateMany({
    where: { id },
    data: { reviewedAt: now },
  });
  if (!r.count) return fail(404, "No such activity.");
  await audit(actor.id, "PRIVACY_PROCESSING_REVIEWED", "ProcessingActivity", id);
  return { id, reviewedAt: now };
}
export async function register(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.processingActivity.findMany({ orderBy: { name: "asc" }, take: 500 });
  return rows.map((r) => ({ ...r, reviewOverdue: reviewOverdue(r.reviewedAt, now) }));
}
export async function csv(actor: { role: string }) {
  const rows = await register(actor);
  const esc = (v: unknown) =>
    `"${(Array.isArray(v) ? v.join("; ") : String(v ?? "")).replace(/"/g, '""')}"`;
  return [
    "activity,purpose,lawful basis,data categories,data subjects,recipients,retention,transfers,last reviewed",
    ...rows.map((r) =>
      [
        r.name,
        r.purpose,
        r.legalBasis,
        r.dataCategories,
        r.dataSubjects,
        r.recipients,
        r.retention,
        r.transfers,
        r.reviewedAt?.toISOString().slice(0, 10),
      ]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}
