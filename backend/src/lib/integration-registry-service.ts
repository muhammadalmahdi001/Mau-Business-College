// A44 EXTN008 — integration registry: a list of external systems (student information, payments, video, identity, e-mail, SMS) with type, https endpoint, authentication mode and scopes; a health check calls the endpoint with a time limit and records the result.
import { prisma } from "./prisma.js";
import { integrationProblems, integrationHealth } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustBeDev, type Actor } from "./a44-kit.js";

export async function register(
  actor: Actor,
  i: {
    key: string;
    kind: string;
    name: string;
    endpoint?: string;
    authMode: string;
    scopes?: string[];
  },
) {
  mustBeAdmin(actor);
  const p = integrationProblems(i);
  if (p.length) fail(400, p[0]);
  if (await prisma.a44Integration.findUnique({ where: { key: i.key } }))
    fail(409, "That key is already used.");
  const row = await prisma.a44Integration.create({
    data: {
      key: i.key,
      kind: i.kind,
      name: i.name.trim(),
      endpoint: i.endpoint ?? null,
      authMode: i.authMode,
      scopes: j(i.scopes ?? []),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "extn.integration.register", "A44Integration", row.id, { key: i.key });
  return row;
}
export async function list(actor: Actor) {
  mustBeDev(actor);
  const rows = await prisma.a44Integration.findMany({ orderBy: { name: "asc" }, take: 200 });
  return rows.map((r) => ({
    key: r.key,
    name: r.name,
    kind: r.kind,
    status: r.status,
    endpoint: r.endpoint,
    authMode: r.authMode,
    health: integrationHealth(r),
  }));
}
export async function setStatus(actor: Actor, key: string, status: "draft" | "active" | "paused") {
  mustBeAdmin(actor);
  const r = await prisma.a44Integration.findUnique({ where: { key } });
  if (!r) return fail(404, "Integration not found.");
  if (status === "active" && r.endpoint && r.lastCheckOk !== true)
    fail(409, "Run a successful health check before activating.");
  await audit(actor.id, "extn.integration.status", "A44Integration", r.id, { status });
  return prisma.a44Integration.update({ where: { key }, data: { status } });
}
type Pinger = (url: string) => Promise<number>;
export async function check(actor: Actor, key: string, pinger?: Pinger) {
  mustBeAdmin(actor);
  const r = await prisma.a44Integration.findUnique({ where: { key } });
  if (!r) return fail(404, "Integration not found.");
  const endpoint = r.endpoint;
  if (!endpoint) return fail(400, "This integration has no endpoint.");
  const p = integrationProblems({
    key: r.key,
    kind: r.kind,
    name: r.name,
    endpoint,
    authMode: r.authMode,
  });
  if (p.length) fail(400, p[0]);
  let ok = false;
  let status = 0;
  const t = Date.now();
  try {
    status = await (
      pinger ??
      (async (u) => (await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(4000) })).status)
    )(endpoint);
    ok = status > 0 && status < 500;
  } catch {
    ok = false;
  }
  await prisma.a44Integration.update({
    where: { key },
    data: { lastCheckAt: new Date(), lastCheckOk: ok },
  });
  return { key, ok, status, ms: Date.now() - t };
}
export async function remove(actor: Actor, key: string) {
  mustBeAdmin(actor);
  const r = await prisma.a44Integration.findUnique({ where: { key } });
  if (!r) return fail(404, "Integration not found.");
  if (r.status === "active") fail(409, "Pause the integration before removing it.");
  await prisma.a44Integration.delete({ where: { key } });
  await audit(actor.id, "extn.integration.remove", "A44Integration", r.id, {});
  return { removed: true };
}
