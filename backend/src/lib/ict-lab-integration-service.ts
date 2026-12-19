// A37 SIM023 — virtual ICT laboratory integration. Labs are registered by code (the existing business lab "vbl", a new "ict-lab", others later) with the NAMES of the environment variables holding
// each lab's address and shared SSO secret — never the values. A lab must be configured and healthy before it can be switched on; health() calls the lab's /health and records the result. Launches
// pick the lab by the lesson's lab code, so the ICT lab gets the same signed assertion, return navigation, deadlines, recovery and alerts as the business lab. A live lab is needed to exercise this
// end to end, so only the rules and wiring are verified here (black).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { labProblem, labReady, labUrlProblem } from "./a37-sim-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function register(
  actor: { id: string; role: string },
  l: { code: string; name: string; family: string; baseUrlEnv: string; ssoSecretEnv: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = labProblem(l);
  if (bad) return fail(400, bad);
  const row = await prisma.virtualLab
    .create({ data: { ...l, name: l.name.trim(), createdById: actor.id } })
    .catch(() => fail(409, "A lab with this code already exists."));
  await audit(actor.id, "VIRTUAL_LAB_REGISTERED", "VirtualLab", row.id, { code: l.code });
  return { ...row, enabled: false };
}
/** The runtime address and secret for a lab; the business lab falls back to the original VBL variables when it has no registry row. */
export async function resolve(
  code: string,
): Promise<{ url: string; secret: string; enabled: boolean; name: string } | null> {
  const lab = await prisma.virtualLab.findUnique({ where: { code } });
  if (!lab) {
    if (code !== "vbl") return null;
    const url = process.env.VBL_PUBLIC_URL,
      secret = process.env.PORTAL_SSO_SECRET;
    return url && secret ? { url, secret, enabled: true, name: "Virtual Business Lab" } : null;
  }
  const url = process.env[lab.baseUrlEnv],
    secret = process.env[lab.ssoSecretEnv];
  return url && secret ? { url, secret, enabled: lab.enabled, name: lab.name } : null;
}
export async function health(
  actor: { id: string; role: string },
  code: string,
  get: typeof fetch = fetch,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const lab =
    (await prisma.virtualLab.findUnique({ where: { code } })) ?? fail(404, "Lab not found.");
  const r = labReady(lab, process.env);
  if (!r.urlSet || !r.secretSet) {
    const d = !r.urlSet
      ? `${lab.baseUrlEnv} is not set to an http(s) address`
      : `${lab.ssoSecretEnv} must be at least 16 characters`;
    await prisma.virtualLab.update({
      where: { code },
      data: { lastHealthAt: now, lastHealthOk: false, lastHealthDetail: d },
    });
    return { ok: false, detail: d };
  }
  const url = process.env[lab.baseUrlEnv]!;
  const bad = labUrlProblem(url, process.env.NODE_ENV === "production");
  if (bad) {
    await prisma.virtualLab.update({
      where: { code },
      data: { lastHealthAt: now, lastHealthOk: false, lastHealthDetail: bad },
    });
    return { ok: false, detail: bad };
  }
  let ok = false,
    detail = "";
  try {
    const res = await get(`${url.replace(/\/$/, "")}/health`, {
      signal: AbortSignal.timeout(8000),
    });
    ok = res.ok;
    detail = `HTTP ${res.status}`;
  } catch (e) {
    detail = (e as Error).message.slice(0, 120);
  }
  await prisma.virtualLab.update({
    where: { code },
    data: { lastHealthAt: now, lastHealthOk: ok, lastHealthDetail: detail },
  });
  return { ok, detail };
}
export async function setEnabled(
  actor: { id: string; role: string },
  code: string,
  enabled: boolean,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const lab =
    (await prisma.virtualLab.findUnique({ where: { code } })) ?? fail(404, "Lab not found.");
  if (enabled && lab.lastHealthOk !== true)
    return fail(409, "Run a successful health check before switching this lab on.");
  await prisma.virtualLab.update({ where: { code }, data: { enabled } });
  await audit(
    actor.id,
    enabled ? "VIRTUAL_LAB_ENABLED" : "VIRTUAL_LAB_DISABLED",
    "VirtualLab",
    lab.id,
  );
  return { code, enabled };
}
export const list = async (actor: { role: string }) =>
  [...ADMINS, "QA_OFFICER", "AUDITOR"].includes(actor.role)
    ? (await prisma.virtualLab.findMany({ orderBy: { code: "asc" }, take: 50 })).map((l) => ({
        ...l,
        configured: labReady(l, process.env),
      }))
    : fail(403, "Not allowed.");
