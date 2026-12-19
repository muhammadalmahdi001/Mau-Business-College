// A37 SEC009 — Content Security Policy. The API now sends a strict CSP built from configuration (no unsafe script sources, frame-ancestors, object-src none) with a report-uri; browsers post
// violations to /api/registry-sec37/csp-report, stored (capped, truncated) and summarised so a broken page or an injection attempt shows up. Report-only mode lets a new policy be trialled.
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma.js";
import { fail, audit } from "./a35-kit.js";
import {
  buildCsp,
  cspProblem,
  parseCspReport,
  topViolations,
  type CspConfig,
} from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
const defaults: CspConfig = {
  reportOnly: false,
  reportUri: "/api/registry-sec37/csp-report",
  extraConnect: [],
  extraImg: ["https:"],
};
export const config = () => peek<CspConfig>("csp", defaults);
export const policy = () => buildCsp(config());
export function cspMiddleware(_req: Request, res: Response, next: NextFunction) {
  const c = config();
  res.removeHeader("Content-Security-Policy");
  res.setHeader(
    c.reportOnly ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy",
    buildCsp(c),
  );
  next();
}
export async function setConfig(actor: { id: string; role: string }, c: Partial<CspConfig>) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const next = { ...config(), ...c };
  const bad = cspProblem(buildCsp(next));
  if (bad) return fail(400, bad);
  if (
    [...next.extraConnect, ...next.extraImg].some(
      (s) => !/^(https:\/\/[a-z0-9.*-]+(:\d+)?|https:|wss:\/\/[a-z0-9.-]+)$/i.test(s),
    )
  )
    return fail(400, "Extra sources must be https:// or wss:// hosts.");
  await set("csp", next, actor.id);
  await audit(actor.id, "SEC_CSP_CONFIG", "SystemSetting", "sec37.csp", {
    reportOnly: next.reportOnly,
  });
  return { ...next, policy: buildCsp(next) };
}
let recent = 0,
  windowStart = 0;
/** Public report endpoint handler: stores at most 300 reports an hour so it cannot be used to fill the database. */
export async function record(body: unknown, ua: string | undefined, now = Date.now()) {
  if (now - windowStart > 3_600_000) {
    windowStart = now;
    recent = 0;
  }
  if (++recent > 300) return { stored: false };
  const v = parseCspReport(body);
  if (!v) return { stored: false };
  await prisma.cspReport.create({
    data: {
      directive: v.directive.slice(0, 60),
      blocked: v.blocked,
      documentUri: v.document,
      userAgent: ua?.slice(0, 200) ?? null,
    },
  });
  return { stored: true };
}
export async function summary(actor: { role: string }, days = 7) {
  if (![...ADMIN_ROLES, "AUDITOR", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  const rows = await prisma.cspReport.findMany({
    where: { createdAt: { gt: new Date(Date.now() - days * 86_400_000) } },
    select: { directive: true, blocked: true, documentUri: true },
    take: 5000,
  });
  return {
    config: config(),
    policy: policy(),
    problem: cspProblem(policy()),
    total: rows.length,
    top: topViolations(
      rows.map((r) => ({ directive: r.directive, blocked: r.blocked, document: r.documentUri })),
    ),
  };
}
