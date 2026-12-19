// A44 EXTN002 — extension permission model: an extension asks for permissions in its manifest, an administrator grants a subset, the risk of the request is scored, and every hook is checked against what was actually granted.
import { prisma } from "./prisma.js";
import {
  permissionRisk,
  permissionGrant,
  mayUseHook,
  PERMISSIONS,
  HOOKS,
  type Manifest,
} from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustBeDev, asArray, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

export const catalogue = () =>
  PERMISSIONS.map((p) => ({
    permission: p,
    hooks: Object.entries(HOOKS)
      .filter(([, v]) => v.needs === p)
      .map(([h]) => h),
  }));
export async function view(actor: Actor, key: string) {
  mustBeDev(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  const m = e.manifest as unknown as Manifest;
  const granted = asArray<string>(e.permissions);
  return {
    key,
    requested: m.permissions,
    granted,
    risk: permissionRisk(m.permissions),
    ...permissionGrant(m.permissions, granted),
    hooks: m.hooks.map((h) => ({ hook: h, allowed: mayUseHook(h, granted) })),
  };
}
export async function grant(actor: Actor, key: string, permissions: string[]) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (e.status === "removed") fail(409, "This extension was removed.");
  const m = e.manifest as unknown as Manifest;
  const extra = permissions.filter((p) => !m.permissions.includes(p));
  if (extra.length) fail(400, `The manifest does not request: ${extra.join(", ")}.`);
  const unique = [...new Set(permissions)];
  await prisma.a44Extension.update({ where: { key }, data: { permissions: j(unique) } });
  await record(key, "permissions_set", actor.id, { granted: unique, risk: permissionRisk(unique) });
  await audit(actor.id, "extn.permissions", "A44Extension", e.id, { unique });
  return view(actor, key);
}
export async function can(key: string, hook: string) {
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  return !!e && e.status === "installed" && mayUseHook(hook, asArray<string>(e.permissions));
}
