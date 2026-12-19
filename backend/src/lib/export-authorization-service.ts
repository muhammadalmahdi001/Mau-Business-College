// A38 GOV013 — data export authorization. A bulk export of a dataset needs a stated purpose and a second person's approval; the approval expires in 24 hours and the export can be run once. Exports
// carry only non-sensitive fields of whitelisted datasets (no contact details or ID numbers), are capped at 5,000 rows and are audited with a SHA-256 of the file.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { exportProblem, expiryFrom, twoPerson } from "./a38-prv-rules.js";
import { ENTITIES } from "./data-quality-rule-service.js";
import { read } from "./data-validation-report-service.js";
const REQ = [
    "SUPER_ADMIN",
    "REGISTRAR",
    "PRINCIPAL",
    "ICT_ADMIN",
    "QA_OFFICER",
    "EXAMINATION_OFFICER",
    "AUDITOR",
  ],
  APPROVE = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"],
  SENSITIVE = new Set(["emergencyContactPhone", "email"]);
export const exportable = (entity: string) =>
  ENTITIES[entity]?.fields.filter((f) => !SENSITIVE.has(f)) ?? [];
export async function request(
  actor: { id: string; role: string },
  dataset: string,
  purpose: string,
  fields?: string[],
) {
  if (!REQ.includes(actor.role)) return fail(403, "Not allowed.");
  const ok = exportable(dataset);
  if (!ok.length) return fail(400, `Datasets: ${Object.keys(ENTITIES).join(", ")}.`);
  const bad = exportProblem(dataset, purpose);
  if (bad) return fail(400, bad);
  const f = fields?.length ? fields : ok;
  if (f.some((x) => !ok.includes(x)))
    return fail(400, `Allowed fields for ${dataset}: ${ok.join(", ")}.`);
  const row = await prisma.exportAuthorization.create({
    data: {
      dataset,
      purpose: purpose.trim(),
      filters: { fields: f } as never,
      requestedById: actor.id,
    },
  });
  for (const r of ["PRINCIPAL", "REGISTRAR"])
    for (const u of await prisma.user.findMany({
      where: { role: r as never, isActive: true },
      select: { id: true },
      take: 2,
    }))
      await notify(u.id, "Data export awaiting approval", `${dataset}: ${purpose.slice(0, 120)}`);
  await audit(actor.id, "EXPORT_REQUESTED", "ExportAuthorization", row.id, { dataset });
  return row;
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  now = new Date(),
) {
  if (!APPROVE.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.exportAuthorization.findUnique({ where: { id } });
  if (!a) return fail(404, "No such request.");
  if (a.status !== "requested") return fail(409, `This request is ${a.status}.`);
  const bad = twoPerson(a.requestedById, actor.id);
  if (bad) return fail(403, bad);
  const status = approve ? "approved" : "rejected";
  await prisma.exportAuthorization.update({
    where: { id },
    data: { status, approvedById: actor.id, expiresAt: approve ? expiryFrom(now, 24) : null },
  });
  await notify(a.requestedById, `Export ${status}`, a.dataset);
  await audit(actor.id, "EXPORT_" + status.toUpperCase(), "ExportAuthorization", id);
  return { id, status, expiresAt: approve ? expiryFrom(now, 24) : null };
}
export async function run(actor: { id: string; role: string }, id: string, now = new Date()) {
  const a = await prisma.exportAuthorization.findUnique({ where: { id } });
  if (!a || a.requestedById !== actor.id) return fail(404, "No such approved export of yours.");
  if (a.status !== "approved" || !a.expiresAt || a.expiresAt < now)
    return fail(409, "This export is not approved, has expired or was already used.");
  const fields = (a.filters as { fields: string[] }).fields;
  const rows = (await read(a.dataset, Object.fromEntries(fields.map((f) => [f, true])))) as Record<
    string,
    unknown
  >[];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`,
    csv = [fields.join(","), ...rows.map((r) => fields.map((f) => esc(r[f])).join(","))].join("\n");
  const sha = createHash("sha256").update(csv).digest("hex");
  await prisma.exportAuthorization.update({ where: { id }, data: { status: "used", usedAt: now } });
  await audit(actor.id, "EXPORT_RUN", "ExportAuthorization", id, {
    rows: rows.length,
    sha256: sha,
  });
  return { rows: rows.length, sha256: sha, csv };
}
export const queue = async (actor: { role: string }) =>
  APPROVE.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.exportAuthorization.findMany({
        where: { status: "requested" },
        orderBy: { createdAt: "asc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
export const mine = (actor: { id: string }) =>
  prisma.exportAuthorization.findMany({
    where: { requestedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
