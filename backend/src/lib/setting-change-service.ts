// A38 LMS030 — system configuration change history. Every write to SystemSetting made through the shared setters records who, when, before and after (secret-looking keys are hidden).
// Administrators read the history and can revert a change (which is itself recorded). Called from a34-kit setSetting, the settings route, sec-config-core and the sign-in settings.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { changed, describeChange, redact } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
/** Write a setting and log the change. Nothing is logged when the value did not change. */
export async function record(by: string | null, key: string, after: unknown, reason?: string) {
  const prev = await prisma.systemSetting.findUnique({ where: { key } }).catch(() => null);
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value: after as never, updatedById: by },
    update: { value: after as never, updatedById: by },
  });
  if (changed(prev?.value, after)) await logChange(by, key, prev?.value ?? null, after, reason);
  return { key, value: after };
}
export async function logChange(
  by: string | null,
  key: string,
  before: unknown,
  after: unknown,
  reason?: string,
) {
  if (!changed(before, after)) return null;
  return prisma.settingChange
    .create({
      data: {
        key,
        before: (redact(key, before) ?? null) as never,
        after: (redact(key, after) ?? null) as never,
        changedById: by,
        reason: reason ?? null,
      },
    })
    .catch(() => null);
}
export async function history(
  actor: { role: string },
  o: { key?: string; days?: number; take?: number },
) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const since = new Date(Date.now() - (o.days ?? 90) * 86_400_000);
  const rows = await prisma.settingChange.findMany({
    where: { ...(o.key ? { key: o.key } : {}), createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: Math.min(o.take ?? 100, 500),
  });
  return rows.map((r) => ({ ...r, summary: describeChange(r.key, r.before, r.after) }));
}
export async function revert(
  actor: { id: string; role: string },
  changeId: string,
  reason: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (reason.trim().length < 5) return fail(400, "Say why you are reverting.");
  const ch = await prisma.settingChange.findUnique({ where: { id: changeId } });
  if (!ch) return fail(404, "No such change.");
  if (ch.before === "[hidden]" || ch.after === "[hidden]")
    return fail(400, "Secret values cannot be restored from history; set the value again.");
  await record(actor.id, ch.key, ch.before ?? null, `revert of ${changeId}: ${reason.trim()}`);
  await audit(actor.id, "SETTING_REVERTED", "SystemSetting", ch.key, { changeId });
  return { key: ch.key, restored: ch.before ?? null };
}
export async function keys(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.settingChange.groupBy({
    by: ["key"],
    _count: { key: true },
    orderBy: { _count: { key: "desc" } },
    take: 100,
  });
  return rows.map((r) => ({ key: r.key, changes: r._count.key }));
}
