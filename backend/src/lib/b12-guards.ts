// B12 — request guards mounted once on /api: context rules (IAM-007), RESOURCE.ACTION denials (IAM-016), step-up (IAM-022),
// response redaction (ICT-032) and export bounds (RPT-012).
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./prisma.js";
import { verifyAccessToken } from "./jwt-claims.js";
import { JWT_SECRET } from "../middleware/auth.js";
import {
  boundCsv,
  contextViolation,
  needsStepUp,
  permissionFor,
  redact,
  type ContextRule,
} from "./b12-rules.js";

const db = prisma as any;
export type ExportPolicy = { maxRows: number; dropColumns: string[] };
export const DEFAULT_EXPORT: ExportPolicy = { maxRows: 10000, dropColumns: [] };
export type StepUpPolicy = { requireForAll: boolean };
let cache: {
  at: number;
  rules: ContextRule[];
  denied: Set<string>;
  exp: ExportPolicy;
  step: StepUpPolicy;
} | null = null;
export const invalidateGuards = () => {
  cache = null;
};
export async function guardState() {
  if (cache && Date.now() - cache.at < 5000) return cache;
  const [rules, denies, settings] = await Promise.all([
    db.b12ContextRule.findMany({ where: { active: true } }),
    db.rolePermission.findMany({
      where: { isGranted: false },
      select: { roleName: true, resourceType: true, action: true },
    }),
    db.systemSetting.findMany({ where: { key: { in: ["b12.export", "b12.stepUp"] } } }),
  ]);
  const get = (k: string) => settings.find((s: any) => s.key === k)?.value ?? {};
  cache = {
    at: Date.now(),
    rules,
    denied: new Set(denies.map((d: any) => `${d.roleName}:${d.resourceType}.${d.action}`)),
    exp: { ...DEFAULT_EXPORT, ...get("b12.export") },
    step: { requireForAll: false, ...get("b12.stepUp") },
  };
  return cache;
}
const nairobiHour = () => (new Date().getUTCHours() + 3) % 24;

export function outputGuard(req: Request, res: Response, next: NextFunction) {
  const json = res.json.bind(res),
    send = res.send.bind(res);
  if (req.method === "GET") res.json = (body: unknown) => json(redact(body));
  res.send = (body?: any) => {
    const type = String(res.getHeader("Content-Type") ?? "");
    if (
      !type.startsWith("text/csv") ||
      res.statusCode >= 300 ||
      !(typeof body === "string" || Buffer.isBuffer(body))
    )
      return send(body);
    void guardState()
      .then((g) => {
        const out = boundCsv(body.toString(), g.exp.maxRows, g.exp.dropColumns);
        res.setHeader("X-Export-Rows", String(Math.min(out.total, g.exp.maxRows)));
        if (out.truncated) res.setHeader("X-Export-Truncated", String(out.total));
        send(out.csv);
      })
      .catch(() => {
        res.status(500);
        send("Export could not be checked.");
      });
    return res;
  };
  next();
}

export async function accessGuard(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return next();
  let p: { sub?: string; role?: string; sid?: string };
  try {
    p = verifyAccessToken(h.slice(7), JWT_SECRET) as never;
  } catch {
    return next();
  } // requireAuth answers 401
  if (!p.sub || !p.role || req.path.startsWith("/auth/")) return next();
  try {
    const g = await guardState();
    const own = req.path.startsWith("/registry-b12/"); // the rule screen must never be able to lock itself out for a super admin
    if (!(own && p.role === "SUPER_ADMIN")) {
      const bad = contextViolation(g.rules, {
        path: req.path,
        role: p.role,
        ip: req.ip ?? "",
        hour: nairobiHour(),
      });
      if (bad) {
        void record(p.sub, "b12.context-refused", { path: req.path, rule: bad.rule });
        return res
          .status(403)
          .json({
            message: `"${bad.rule}" does not allow this ${bad.why}.`,
            code: "CONTEXT_REFUSED",
          });
      }
      const perm = permissionFor(req.method, req.path);
      if (g.denied.has(`${p.role}:${perm.name}`)) {
        void record(p.sub, "b12.permission-refused", { permission: perm.name });
        return res
          .status(403)
          .json({ message: `Your role has been denied ${perm.name}.`, code: "PERMISSION_DENIED" });
      }
    }
    if (needsStepUp(req.method, req.path)) {
      const enrolled = !!(await db.userMfa.findUnique({ where: { userId: p.sub } }))?.confirmedAt;
      if (enrolled || g.step.requireForAll) {
        let ok = false;
        try {
          const s = jwt.verify(String(req.headers["x-step-up"] ?? ""), JWT_SECRET, {
            algorithms: ["HS256"],
            audience: "step-up",
          }) as { sub?: string; sid?: string };
          ok = s.sub === p.sub && s.sid === (p.sid ?? "");
        } catch {
          ok = false;
        }
        if (!ok)
          return res
            .status(403)
            .json({
              message: "Confirm it is you to carry on.",
              code: "STEP_UP_REQUIRED",
              method: enrolled ? "code" : "password",
            });
      }
    }
    next();
  } catch (e) {
    next(e);
  }
}
async function record(userId: string, action: string, metadata: object) {
  await prisma.auditLog
    .create({
      data: { userId, action, entityType: "b12", entityId: userId, metadata: metadata as never },
    })
    .catch(() => null);
}
/** Synchronous view of the current export policy for the spreadsheet and PDF builders (refreshed by every signed-in request). */
export const exportPolicyNow = (): ExportPolicy => cache?.exp ?? DEFAULT_EXPORT;
