// B3 HR routes — /api/registry-b3-hr. Desks need an HR role; self-service (corrections, own access requests) is open to staff.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { staffDirectory } from "../lib/hr-common.js";
import * as access from "../lib/hr-doc-access-service.js";
import * as mini from "../lib/hr-minimisation-service.js";
import * as gates from "../lib/hr-gate-coverage-service.js";
import * as reporting from "../lib/hr-reporting-service.js";
import * as corr from "../lib/hr-correction-service.js";
import * as retention from "../lib/hr-retention-service.js";
import * as routing from "../lib/hr-grievance-routing-service.js";

export const registryB3HrRouter = Router();
const r = registryB3HrRouter;
const STAFF = [
  "HR_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "AUDITOR",
  "ICT_ADMIN",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "EXAMINATION_OFFICER",
  "LIBRARIAN",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "TRAINER",
  "BOARD_MEMBER",
] as const;
const HR = ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const TOP = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const AUDIT = [...HR, "AUDITOR", "ICT_ADMIN"] as const;
const text = (n: number) => z.string().trim().max(n);

ep(r, "get", "/people", STAFF, null, ({ q }) => staffDirectory(q("q") ?? ""));

// HRM-023 confidential document access
ep(r, "get", "/doc-access/categories/:id", STAFF, null, ({ id }) => access.categoriesFor(id));
ep(
  r,
  "post",
  "/doc-access/requests",
  STAFF,
  z.object({ ownerUserId: z.string(), category: z.string(), reason: text(600) }),
  ({ actor, body }) => access.requestAccess(actor, body),
);
ep(r, "get", "/doc-access/mine", STAFF, null, ({ actor }) => access.mine(actor));
ep(r, "get", "/doc-access/queue", HR, null, ({ actor, q }) =>
  access.approvalQueue(actor, q("status")),
);
ep(
  r,
  "post",
  "/doc-access/requests/:id/decide",
  HR,
  z.object({
    to: z.enum(["approved", "declined"]),
    note: text(500),
    days: z.number().int().min(1).max(30).optional(),
  }),
  ({ actor, id, body }) => access.decide(actor, id, body.to, body.note, body.days),
  200,
);
ep(
  r,
  "post",
  "/doc-access/requests/:id/revoke",
  HR,
  z.object({ reason: text(500) }),
  ({ actor, id, body }) => access.revoke(actor, id, body.reason),
  200,
);
ep(r, "get", "/doc-access/requests/:id/documents", STAFF, null, ({ actor, id }) =>
  access.documentsUnderGrant(actor, id),
);
ep(
  r,
  "post",
  "/doc-access/requests/:id/open/:docId",
  STAFF,
  null,
  ({ req, actor, id }) => access.openDocument(actor, id, String(req.params.docId)),
  200,
);
ep(r, "get", "/doc-access/log", HR, null, ({ actor, q }) => access.viewLog(actor, q("owner")));

// HRM-024 reports
ep(r, "get", "/reports", HR, null, () => reporting.catalogue());
ep(r, "get", "/reports/departments", HR, null, () => reporting.departments());
ep(r, "get", "/reports/runs", HR, null, ({ actor }) => reporting.runLog(actor));
ep(r, "get", "/reports/:id", HR, null, ({ actor, id, q }) =>
  reporting.run(actor, id, { department: q("department"), from: q("from"), to: q("to") }),
);
ep(r, "get", "/reports/:id/csv", HR, null, ({ actor, id, q }) =>
  reporting.exportCsv(actor, id, { department: q("department"), from: q("from"), to: q("to") }),
);

// HRM-025 corrections
ep(r, "get", "/corrections/options", STAFF, null, () => corr.options());
ep(r, "get", "/corrections/my-record", STAFF, null, ({ actor }) => corr.myRecord(actor));
ep(r, "get", "/corrections/mine", STAFF, null, ({ actor }) => corr.mine(actor));
ep(
  r,
  "post",
  "/corrections",
  STAFF,
  z.object({
    field: z.string(),
    newValue: text(300),
    evidenceNote: text(600),
    evidenceUrl: text(400).nullable().optional(),
  }),
  ({ actor, body }) => corr.request(actor, body),
);
ep(
  r,
  "post",
  "/corrections/:id/withdraw",
  STAFF,
  null,
  ({ actor, id }) => corr.withdraw(actor, id),
  200,
);
ep(r, "get", "/corrections/queue", HR, null, ({ actor, q }) =>
  corr.queue(actor, q("status") ?? "pending"),
);
ep(
  r,
  "post",
  "/corrections/:id/decide",
  HR,
  z.object({ decision: z.enum(["approve", "reject"]), note: text(500) }),
  ({ actor, id, body }) => corr.decide(actor, id, body.decision, body.note),
  200,
);

// HRM-026 retention and disposal
ep(r, "get", "/retention/schedule", HR, null, ({ actor }) => retention.schedule(actor));
ep(
  r,
  "post",
  "/retention/policy",
  HR,
  z.object({ recordClass: z.string(), months: z.number().int().min(1).max(600), basis: text(400) }),
  ({ actor, body }) => retention.setPolicy(actor, body.recordClass, body.months, body.basis),
  200,
);
ep(
  r,
  "post",
  "/retention/proposals",
  HR,
  z.object({ recordClass: z.string() }),
  ({ actor, body }) => retention.propose(actor, body.recordClass),
);
ep(r, "get", "/retention/proposals", HR, null, ({ actor }) => retention.proposals(actor));
ep(
  r,
  "post",
  "/retention/proposals/:id/decide",
  TOP,
  z.object({ decision: z.enum(["approve", "reject"]), note: text(500) }),
  ({ actor, id, body }) => retention.decide(actor, id, body.decision, body.note),
  200,
);
ep(
  r,
  "post",
  "/retention/proposals/:id/dispose",
  HR,
  null,
  ({ actor, id }) => retention.dispose(actor, id),
  200,
);
ep(r, "get", "/retention/certificates", HR, null, ({ actor }) => retention.certificates(actor));

// HRM-027 grievance routing
ep(r, "get", "/routing/rules", HR, null, ({ actor }) => routing.rules(actor));
ep(
  r,
  "post",
  "/routing/test",
  HR,
  z.object({
    raisedById: z.string(),
    againstUserId: z.string().nullable().optional(),
    category: z.string(),
  }),
  ({ actor, body }) => routing.testCase(actor, body),
  200,
);
ep(r, "get", "/routing/unrouted", HR, null, ({ actor }) => routing.unrouted(actor));
ep(
  r,
  "post",
  "/routing/cases/:id",
  HR,
  z.object({ assignNow: z.boolean() }),
  ({ actor, id, body }) => routing.routeCase(actor, id, body.assignNow),
  200,
);
ep(r, "get", "/routing/log", HR, null, ({ actor }) => routing.routingLog(actor));

// HRM-028 minimisation and ROOT-026 gate coverage
ep(r, "get", "/minimisation/policy", STAFF, null, ({ actor }) => mini.policyView(actor.role));
ep(r, "get", "/minimisation/summary", AUDIT, null, ({ actor }) => mini.minimisationSummary(actor));
ep(
  r,
  "post",
  "/minimisation/audit",
  HR,
  null,
  ({ actor }) => mini.runMinimisationAudit(actor),
  200,
);
ep(r, "get", "/minimisation/findings", AUDIT, null, ({ actor, q }) =>
  mini.findings(actor, q("status") ?? "open"),
);
ep(
  r,
  "post",
  "/minimisation/findings/:id/close",
  HR,
  z.object({ to: z.string(), note: text(500) }),
  ({ actor, id, body }) => mini.closeFinding(actor, id, body.to, body.note),
  200,
);
ep(r, "get", "/gates/coverage", AUDIT, null, ({ actor }) => gates.coverageReport(actor));
ep(r, "get", "/gates/refusals", AUDIT, null, ({ actor }) => gates.recentRefusals(actor));
