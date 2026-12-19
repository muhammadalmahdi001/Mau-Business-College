// A19 — administrator overview and audit search. Rules: lib/admin-overview-rules.ts. Service: lib/admin-overview-service.ts.
// Mounted at /api/admin-overview. Service errors carry a status and message; the shared error handler returns them as JSON.
import { Router } from "express";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { sendCsv, csvFileName } from "../lib/csv-export.js";
import { toCsv } from "../lib/quiz-engine.js";
import { parseAuditFilters } from "../lib/admin-overview-rules.js";
import { auditFacets, exportAudit, overview, searchAudit } from "../lib/admin-overview-service.js";

export const adminOverviewRouter = Router();
const who = (req: AuthedRequest) => ({ id: req.user!.id, role: req.user!.role });
const filtersOf = (req: AuthedRequest) => {
  const p = parseAuditFilters(req.query as Record<string, unknown>);
  if ("problem" in p) throw Object.assign(new Error(p.problem), { status: 400 });
  return p.filters;
};

adminOverviewRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await overview(who(req)));
});
adminOverviewRouter.get("/audit/facets", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await auditFacets(who(req)));
});
adminOverviewRouter.get("/audit", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await searchAudit(who(req), filtersOf(req)));
});
adminOverviewRouter.get("/audit.csv", requireAuth, async (req: AuthedRequest, res) => {
  const out = await exportAudit(who(req), filtersOf(req));
  if (out.truncated) res.setHeader("X-Export-Truncated", "true");
  sendCsv(res, csvFileName("audit-log"), toCsv(out.csvRows));
});
// ADM037 — administrative action history: the same search limited to staff in administrative roles.
adminOverviewRouter.get("/admin-actions", requireAuth, async (req: AuthedRequest, res) => {
  res.json(await searchAudit(who(req), filtersOf(req), { adminOnly: true }));
});
adminOverviewRouter.get("/admin-actions.csv", requireAuth, async (req: AuthedRequest, res) => {
  const out = await exportAudit(who(req), filtersOf(req), { adminOnly: true });
  if (out.truncated) res.setHeader("X-Export-Truncated", "true");
  sendCsv(res, csvFileName("admin-actions"), toCsv(out.csvRows));
});
