// A44 EXTN004 — extension version compatibility: each extension declares the platform range it works with; the service checks it against this platform, classifies an upgrade (major, minor, patch, downgrade) and refuses incompatible or backwards upgrades.
import { prisma } from "./prisma.js";
import {
  compatibility,
  upgradeKind,
  manifestProblems,
  PLATFORM_VERSION,
  type Manifest,
} from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustBeDev, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

export async function check(actor: Actor, key: string) {
  mustBeDev(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  return {
    key,
    version: e.version,
    platform: PLATFORM_VERSION,
    ...compatibility(e.manifest as unknown as Manifest),
  };
}
export async function matrix(actor: Actor) {
  mustBeDev(actor);
  const rows = await prisma.a44Extension.findMany({
    where: { status: { not: "removed" } },
    take: 200,
  });
  return rows.map((e) => ({
    key: e.key,
    version: e.version,
    status: e.status,
    ...compatibility(e.manifest as unknown as Manifest),
  }));
}
export async function upgrade(actor: Actor, key: string, next: Manifest) {
  mustBeAdmin(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (next.key !== key) fail(400, "The new manifest has a different key.");
  const p = manifestProblems(next);
  if (p.length) fail(400, p[0]);
  const kind = upgradeKind(e.version, next.version);
  if (kind === "none") fail(409, "That version is already registered.");
  if (kind === "downgrade")
    fail(409, "Downgrades are not allowed here; remove and register the older version.");
  const c = compatibility(next);
  if (!c.compatible) fail(409, c.reason);
  const oldPerms = (e.manifest as unknown as Manifest).permissions;
  const added = next.permissions.filter((x) => !oldPerms.includes(x));
  const needsReview = kind === "major" || added.length > 0;
  await prisma.a44Extension.update({
    where: { key },
    data: {
      version: next.version,
      name: next.name,
      manifest: j(next),
      ...(needsReview
        ? {
            status: "registered",
            reviewVerdict: null,
            permissions: j(
              (Array.isArray(e.permissions) ? (e.permissions as string[]) : []).filter((x) =>
                next.permissions.includes(x),
              ),
            ),
          }
        : {}),
    },
  });
  await record(key, "upgrade", actor.id, {
    from: e.version,
    to: next.version,
    kind,
    newPermissions: added,
    backToReview: needsReview,
  });
  await audit(actor.id, "extn.upgrade", "A44Extension", e.id, { kind });
  return {
    key,
    from: e.version,
    to: next.version,
    kind,
    newPermissions: added,
    backToReview: needsReview,
  };
}
