// B9 — internal audit desk and regulator inspection desk.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as A from "../lib/b9-audit-service.js";
import * as I from "../lib/b9-inspection-service.js";
import { staffPicker, personMap } from "../lib/b9-common.js";
import { prisma } from "../lib/prisma.js";

export const registryB9AuditRouter = Router();
const r = registryB9AuditRouter;
const note = z.object({ note: z.string().default("") });

// audit
ep(r, "get", "/controls", [], null, ({ actor, q }) => A.listControls(actor, q("q") ?? ""));
ep(
  r,
  "post",
  "/controls",
  [],
  z.object({
    code: z.string(),
    title: z.string(),
    area: z.string().default("General"),
    objective: z.string(),
    procedure: z.string(),
    frequency: z.string().optional(),
  }),
  ({ actor, body }) => A.createControl(actor, body).then((id) => ({ id })),
);
ep(
  r,
  "post",
  "/controls/:id/active",
  [],
  z.object({ active: z.boolean() }),
  ({ actor, id, body }) => A.setControlActive(actor, id, body.active),
  200,
);
ep(r, "get", "/audits", [], null, ({ actor }) => A.listAudits(actor));
ep(
  r,
  "post",
  "/audits",
  [],
  z.object({ title: z.string(), scope: z.string() }),
  ({ actor, body }) => A.createAudit(actor, body).then((id) => ({ id })),
);
ep(r, "get", "/audits/:id", [], null, ({ actor, id }) => A.auditDetail(actor, id));
ep(r, "post", "/audits/:id/advance", [], null, ({ actor, id }) => A.advance(actor, id), 200);
ep(
  r,
  "post",
  "/audits/:id/evidence",
  [],
  z.object({
    ownerId: z.string(),
    controlId: z.string().nullable().optional(),
    description: z.string(),
    dueDate: z.string(),
  }),
  ({ actor, id, body }) => A.requestEvidence(actor, id, body).then((rid) => ({ id: rid })),
);
ep(
  r,
  "post",
  "/audits/:id/findings",
  [],
  z.object({
    title: z.string(),
    detail: z.string(),
    severity: z.string(),
    ownerId: z.string(),
    controlId: z.string().nullable().optional(),
  }),
  ({ actor, id, body }) => A.addFinding(actor, id, body).then((fid) => ({ id: fid })),
);
ep(r, "post", "/audits/:id/report", [], null, ({ actor, id }) => A.generateReport(actor, id));
ep(r, "get", "/audits/:id/report/:version", [], null, ({ actor, id, req }) =>
  A.getReport(actor, id, Number(req.params.version)),
);
ep(
  r,
  "post",
  "/audits/:id/close",
  [],
  note,
  ({ actor, id, body }) => A.closeAudit(actor, id, body.note),
  200,
);
ep(r, "get", "/my/evidence", [], null, ({ actor }) => A.myEvidence(actor));
ep(
  r,
  "post",
  "/evidence/:id/provide",
  [],
  z.object({ url: z.string(), response: z.string().optional() }),
  ({ actor, id, body }) => A.provideEvidence(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/evidence/:id/review",
  [],
  z.object({ accept: z.boolean(), note: z.string().default("") }),
  ({ actor, id, body }) => A.reviewEvidence(actor, id, body.accept, body.note),
  200,
);
ep(r, "get", "/my/findings", [], null, ({ actor }) => A.myFindings(actor));
ep(
  r,
  "post",
  "/findings/:id/address",
  [],
  note,
  ({ actor, id, body }) => A.addressFinding(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/findings/:id/verify",
  [],
  z.object({ accept: z.boolean(), note: z.string().default("") }),
  ({ actor, id, body }) => A.verifyFinding(actor, id, body.accept, body.note),
  200,
);
ep(r, "get", "/people", [], null, ({ q }) => staffPicker(q("q") ?? ""));

// inspection
ep(r, "get", "/inspection/areas", [], null, () => I.areaCatalogue());
ep(r, "get", "/inspection/inspectors", [], null, async () => {
  const us = await prisma.user.findMany({
    where: { role: "REGULATORY_INSPECTOR", isActive: true },
    select: { id: true },
  });
  const m = await personMap(us.map((u) => u.id));
  return us.map((u) => ({ id: u.id, name: m.get(u.id)?.name ?? "Unknown user" }));
});
ep(r, "get", "/inspection/scopes", [], null, ({ actor }) => I.listScopes(actor));
ep(
  r,
  "post",
  "/inspection/scopes",
  [],
  z.object({
    inspectorId: z.string(),
    title: z.string(),
    purpose: z.string(),
    areas: z.array(z.string()),
    startsOn: z.string(),
    endsOn: z.string(),
  }),
  ({ actor, body }) => I.grantScope(actor, body).then((id) => ({ id })),
);
ep(
  r,
  "post",
  "/inspection/scopes/:id/revoke",
  [],
  null,
  ({ actor, id }) => I.revokeScope(actor, id),
  200,
);
ep(r, "get", "/inspection/scopes/:id/evidence", [], null, ({ actor, id }) =>
  I.evidenceIndex(actor, id),
);
ep(
  r,
  "post",
  "/inspection/scopes/:id/evidence",
  [],
  z.object({
    title: z.string(),
    area: z.string(),
    url: z.string(),
    description: z.string().optional(),
  }),
  ({ actor, id, body }) => I.addEvidence(actor, id, body).then((eid) => ({ id: eid })),
);
ep(r, "get", "/inspection/scopes/:id/evidence/:eid/open", [], null, ({ actor, id, req }) =>
  I.openEvidence(actor, id, String(req.params.eid)),
);
ep(r, "get", "/inspection/scopes/:id/policies", [], null, ({ actor, id }) =>
  I.approvedPolicies(actor, id),
);
ep(r, "get", "/inspection/scopes/:id/policies/:pid/open", [], null, ({ actor, id, req }) =>
  I.openPolicy(actor, id, String(req.params.pid)),
);
ep(r, "get", "/inspection/scopes/:id/log", [], null, ({ actor, id }) => I.accessLog(actor, id));
ep(r, "get", "/inspection/refused", [], null, ({ actor }) => I.refusedLog(actor));
