// A38 GOV010 — archival workflows. Archiving a batch of records is requested (class + criteria), approved by a second person, then run: each record goes through secure archival (PRV012: sealed, hashed),
// skipping anything under a hold. The run reports how many were archived and how many were skipped. Only classes secure archival supports can be requested.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { ARCHIVE_FLOW, twoPerson } from "./a38-prv-rules.js";
import { archivable, archive, isHeld } from "./secure-archival-service.js";
const ROLES = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
export async function request(
  actor: { id: string; role: string },
  recordClass: string,
  ids: string[],
  retainYears: number,
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  if (!archivable().includes(recordClass))
    return fail(400, `Archivable classes: ${archivable().join(", ")}.`);
  if (!ids.length || ids.length > 200) return fail(400, "Choose 1 to 200 records per request.");
  if (retainYears < 1 || retainYears > 50) return fail(400, "Keep it 1 to 50 years.");
  const row = await prisma.archivalWorkflow.create({
    data: { recordClass, criteria: { ids, retainYears } as never, requestedById: actor.id },
  });
  await audit(actor.id, "ARCHIVAL_REQUESTED", "ArchivalWorkflow", row.id, {
    recordClass,
    count: ids.length,
  });
  return row;
}
export async function decide(actor: { id: string; role: string }, id: string, approve: boolean) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const w = await prisma.archivalWorkflow.findUnique({ where: { id } });
  if (!w) return fail(404, "No such request.");
  const to = approve ? "approved" : "rejected";
  if (!(ARCHIVE_FLOW[w.status] ?? []).includes(to))
    return fail(409, `A ${w.status} request cannot be ${to}.`);
  const bad = twoPerson(w.requestedById, actor.id);
  if (bad) return fail(403, bad);
  await prisma.archivalWorkflow.update({
    where: { id },
    data: { status: to, approvedById: actor.id },
  });
  await notify(w.requestedById, `Archival request ${to}`, w.recordClass);
  await audit(actor.id, "ARCHIVAL_" + to.toUpperCase(), "ArchivalWorkflow", id);
  return { id, status: to };
}
export async function run(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const w = await prisma.archivalWorkflow.findUnique({ where: { id } });
  if (!w) return fail(404, "No such request.");
  if (w.status !== "approved") return fail(409, "Only an approved request can run.");
  const { ids, retainYears } = w.criteria as { ids: string[]; retainYears: number };
  let ok = 0;
  const skipped: { id: string; why: string }[] = [];
  for (const rid of ids) {
    if (await isHeld(w.recordClass, rid)) {
      skipped.push({ id: rid, why: "legal hold" });
      continue;
    }
    try {
      await archive(actor, w.recordClass, rid, retainYears, now);
      ok++;
    } catch (e) {
      skipped.push({ id: rid, why: (e as Error).message.slice(0, 80) });
    }
  }
  await prisma.archivalWorkflow.update({
    where: { id },
    data: { status: "done", archivedCount: ok, finishedAt: now },
  });
  await audit(actor.id, "ARCHIVAL_RUN", "ArchivalWorkflow", id, { ok, skipped: skipped.length });
  return { id, archived: ok, skipped };
}
export const list = async (actor: { role: string }) =>
  ROLES.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.archivalWorkflow.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : fail(403, "Not allowed.");
