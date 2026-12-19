// A44 MOB029 — supported-device compatibility testing: a real browser sends a feature probe, the service parses its user agent, compares it with the minimum versions and required features, stores the verdict, and reports a compatibility matrix across all devices seen.
import { prisma } from "./prisma.js";
import {
  parseUserAgent,
  compatibilityVerdict,
  matrixReport,
  featuresOk,
  MIN_BROWSERS,
  REQUIRED_FEATURES,
  OPTIONAL_FEATURES,
} from "./a44-mob-rules.js";
import { fail, j, mustBeDev, asArray, type Actor } from "./a44-kit.js";

export const requirements = () => ({
  minimumBrowsers: MIN_BROWSERS,
  requiredFeatures: REQUIRED_FEATURES,
  optionalFeatures: OPTIONAL_FEATURES,
});
export function evaluate(userAgent: string, features: Record<string, boolean>) {
  const p = parseUserAgent(userAgent);
  return { ...p, ...compatibilityVerdict(p.browser, p.major, features) };
}
/** Called by the app on first run. No account, no user id and no IP address is stored. */
export async function submitProbe(userAgent: string, features: unknown) {
  if (!userAgent || userAgent.length > 400) fail(400, "A user agent is required.");
  if (!featuresOk(features)) return fail(400, "Features must be a map of names to true or false.");
  const e = evaluate(userAgent, features);
  const row = await prisma.a44ClientProbe.create({
    data: {
      platform: e.platform,
      browser: e.browser,
      browserMajor: e.major,
      features: j(features),
      verdict: e.verdict,
      missing: j(e.missing),
    },
  });
  return { id: row.id, verdict: e.verdict, browser: e.browser, major: e.major, reasons: e.reasons };
}
export async function matrix(actor: Actor, days = 30) {
  mustBeDev(actor);
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.a44ClientProbe.findMany({
    where: { at: { gte: since } },
    take: 20_000,
  });
  const total = rows.length;
  return {
    days,
    devices: total,
    supported: rows.filter((r) => r.verdict === "supported").length,
    limited: rows.filter((r) => r.verdict === "limited").length,
    unsupported: rows.filter((r) => r.verdict === "unsupported").length,
    matrix: matrixReport(rows),
  };
}
export async function commonGaps(actor: Actor, days = 30) {
  mustBeDev(actor);
  const rows = await prisma.a44ClientProbe.findMany({
    where: { at: { gte: new Date(Date.now() - days * 86_400_000) }, verdict: { not: "supported" } },
    select: { missing: true },
    take: 20_000,
  });
  const c = new Map<string, number>();
  for (const r of rows) for (const m of asArray<string>(r.missing)) c.set(m, (c.get(m) ?? 0) + 1);
  return [...c.entries()]
    .map(([feature, devices]) => ({ feature, devices }))
    .sort((a, b) => b.devices - a.devices);
}
export async function prune(days = 180) {
  const r = await prisma.a44ClientProbe.deleteMany({
    where: { at: { lt: new Date(Date.now() - days * 86_400_000) } },
  });
  return { deleted: r.count };
}
