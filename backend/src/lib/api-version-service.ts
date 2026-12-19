// A38 LMS013 — versioned internal and external APIs. `/api/v1/...` is an alias of `/api/...`; every API response says which version served it; a version marked deprecated or sunset
// gets Deprecation/Sunset headers (and a sunset version answers 410). Admins manage the lifecycle of each version. The existing `/api/...` paths keep working and count as the current version.
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { apiVersionOf, sunsetHeader } from "./a38-lms-rules.js";
type Policy = { status: string; sunsetAt: Date | null };
let policies = new Map<string, Policy>([["v1", { status: "current", sunsetAt: null }]]);
let loadedAt = 0;
async function refresh(now = Date.now()) {
  if (now - loadedAt < 30_000) return;
  loadedAt = now;
  const rows = await prisma.apiVersionPolicy.findMany({ take: 50 }).catch(() => []);
  if (rows.length)
    policies = new Map(rows.map((r) => [r.version, { status: r.status, sunsetAt: r.sunsetAt }]));
}
export async function apiVersionMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) return next();
  await refresh();
  const { version, rest } = apiVersionOf(req.path);
  const v = version ?? "v1";
  const p = policies.get(v);
  if (version && !p) return res.status(404).json({ message: `API ${version} does not exist.` });
  res.setHeader("X-API-Version", v);
  if (p && p.status !== "current") {
    res.setHeader("Deprecation", "true");
    const s = sunsetHeader(p.sunsetAt);
    if (s) res.setHeader("Sunset", s);
    if (p.status === "sunset")
      return res
        .status(410)
        .json({ message: `API ${v} has been retired. Use the current version.` });
  }
  if (version) req.url = rest + req.url.slice(req.path.length);
  next();
}
export const list = async () =>
  prisma.apiVersionPolicy.findMany({ orderBy: { version: "asc" }, take: 50 });
export async function setPolicy(
  actor: { id: string; role: string },
  o: { version: string; status: string; sunsetAt?: Date; note?: string },
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  if (!/^v\d{1,2}$/.test(o.version)) return fail(400, "Versions look like v1, v2.");
  if (!["current", "deprecated", "sunset"].includes(o.status))
    return fail(400, "Status is current, deprecated or sunset.");
  if (o.status === "deprecated" && !o.sunsetAt)
    return fail(400, "Give a sunset date so integrators can plan.");
  if (
    o.sunsetAt &&
    o.sunsetAt.getTime() < Date.now() + 30 * 86_400_000 &&
    o.status === "deprecated"
  )
    return fail(400, "Give integrators at least 30 days' notice.");
  const row = await prisma.apiVersionPolicy.upsert({
    where: { version: o.version },
    create: {
      version: o.version,
      status: o.status,
      sunsetAt: o.sunsetAt ?? null,
      note: o.note ?? null,
      updatedById: actor.id,
    },
    update: {
      status: o.status,
      sunsetAt: o.sunsetAt ?? null,
      note: o.note ?? null,
      updatedById: actor.id,
    },
  });
  loadedAt = 0;
  await audit(actor.id, "API_VERSION_POLICY", "ApiVersionPolicy", row.id, o);
  return row;
}
