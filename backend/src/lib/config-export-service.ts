// A39 ADM040 — LMS configuration export. Produces one JSON document of the chosen sections (settings, feature flags, learning policies, locales, course categories) with secret-looking values redacted, a SHA-256 of the content and the generator's name, so a second installation can be set up from it or the configuration can be filed with an audit. Gated by the "config_export" delegation or an administrator role, and every export is audited with the sections taken.
import crypto from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { exportEnvelope, exportScopeProblem } from "./a39-adm-rules.js";
import { mayAct } from "./area-delegation-service.js";
const ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function exportConfig(
  actor: { id: string; role: string },
  sections: string[],
  now = new Date(),
) {
  if (!(await mayAct(actor, "config_export", ROLES))) return fail(403, "Not allowed.");
  const bad = exportScopeProblem(sections);
  if (bad) return fail(400, bad);
  const payload: Record<string, unknown> = {};
  if (sections.includes("settings"))
    for (const s of await prisma.systemSetting.findMany({ take: 3000 }))
      payload[`setting:${s.key}`] = s.value;
  if (sections.includes("flags"))
    for (const f of await prisma.featureFlag.findMany({ take: 500 }))
      payload[`flag:${f.key}`] = {
        description: f.description,
        enabled: f.enabled,
        percent: f.percent,
        roles: f.roles,
      };
  if (sections.includes("policies"))
    for (const p of await prisma.learningPolicy.findMany({ take: 200 }))
      payload[`policy:${p.key}`] = p.value;
  if (sections.includes("locales"))
    for (const l of await prisma.localeConfig.findMany({ take: 100 }))
      payload[`locale:${l.code}`] = l;
  if (sections.includes("categories"))
    for (const c of await prisma.courseCategory.findMany({ where: { active: true }, take: 2000 }))
      payload[`category:${c.code}`] = { name: c.name, parent: c.parentId, sortOrder: c.sortOrder };
  const env = exportEnvelope(payload, now, actor.id),
    checksum = crypto.createHash("sha256").update(env.checksumInput).digest("hex");
  await audit(actor.id, "CONFIG_EXPORTED", "SystemSetting", "export", {
    sections,
    entries: env.entries,
    checksum,
  });
  return {
    generatedAt: env.generatedAt,
    generatedBy: env.generatedBy,
    sections,
    entries: env.entries,
    checksum,
    config: env.config,
  };
}
