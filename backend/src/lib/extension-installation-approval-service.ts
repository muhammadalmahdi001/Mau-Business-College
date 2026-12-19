// A44 EXTN006 — extension installation approval: a reviewed extension is approved by a second person, then installed only if its platform range fits and its settings validate; installed extensions can be disabled and enabled again.
import { prisma } from "./prisma.js";
import {
  approvalDecision,
  mayMove,
  compatibility,
  configCheck,
  type Manifest,
} from "./a44-extn-rules.js";
import { fail, audit, mustBeAdmin, asObj, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";
import { valuesFor } from "./extension-configuration-management-service.js";

export async function approve(actor: Actor, key: string, note?: string) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  const d = approvalDecision(
    { status: e.status, reviewVerdict: e.reviewVerdict, createdById: e.createdById },
    actor.id,
    actor.role,
  );
  if (!d.ok) fail(409, d.reason ?? "Can't approve.");
  await prisma.a44Extension.update({
    where: { key },
    data: { status: "approved", approvedById: actor.id },
  });
  await record(key, "approve", actor.id, { note: note ?? null });
  await audit(actor.id, "extn.approve", "A44Extension", e.id, {});
  return { key, status: "approved" };
}
export async function install(actor: Actor, key: string) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (!mayMove(e.status, "installed")) fail(409, `A ${e.status} extension can't be installed.`);
  const m = e.manifest as unknown as Manifest;
  const c = compatibility(m);
  if (!c.compatible) fail(409, c.reason);
  const cfg = configCheck(m.config ?? {}, await valuesFor(key));
  if (cfg.problems.length) fail(400, `Fix the settings first: ${cfg.problems[0]}`);
  await prisma.a44Extension.update({
    where: { key },
    data: { status: "installed", installedAt: new Date() },
  });
  await record(key, "install", actor.id, {});
  await audit(actor.id, "extn.install", "A44Extension", e.id, {});
  return { key, status: "installed" };
}
export async function disable(actor: Actor, key: string, reason: string) {
  mustBeAdmin(actor);
  if (reason.trim().length < 5) fail(400, "Give a reason.");
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (!mayMove(e.status, "disabled")) fail(409, `A ${e.status} extension can't be disabled.`);
  await prisma.a44Extension.update({ where: { key }, data: { status: "disabled" } });
  await record(key, "disable", actor.id, { reason });
  return { key, status: "disabled" };
}
export async function enable(actor: Actor, key: string) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e || e.status !== "disabled") return fail(409, "Only a disabled extension can be enabled.");
  const c = compatibility(e.manifest as unknown as Manifest);
  if (!c.compatible) fail(409, c.reason);
  await prisma.a44Extension.update({ where: { key }, data: { status: "installed" } });
  await record(key, "enable", actor.id, {});
  return { key, status: "installed" };
}
export const pendingApproval = async (actor: Actor) => {
  mustBeAdmin(actor);
  return (await prisma.a44Extension.findMany({ where: { status: "reviewed" }, take: 100 })).map(
    (e) => ({
      key: e.key,
      version: e.version,
      verdict: e.reviewVerdict,
      notes: e.reviewNotes,
      submittedBy: e.createdById,
    }),
  );
};
