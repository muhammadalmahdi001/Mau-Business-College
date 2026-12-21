// B12 — routes (/api/registry-b12).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b12-service.js";
import { stepUp } from "../lib/b12-identity.js";
import { sidOf } from "../lib/iam-signin-core.js";

export const registryB12Router = Router();
const r = registryB12Router;
ep(r, "get", "/people", S.DOCS, null, () => S.staffPeople());
ep(r, "get", "/documents", S.DOCS, null, () => S.documents());
ep(
  r,
  "post",
  "/documents",
  S.DOCS,
  z.object({
    title: z.string().max(200),
    kind: z.string().max(100),
    ownerUserId: z.string(),
    expiresOn: z.string(),
  }),
  ({ actor, body }) => S.addDocument(actor, body),
);
ep(
  r,
  "post",
  "/documents/:id/renew",
  S.DOCS,
  z.object({ expiresOn: z.string() }),
  ({ actor, id, body }) => S.renewDocument(actor, id, body.expiresOn),
);
ep(r, "post", "/documents/sweep", S.DOCS, null, () => S.expirySweep(), 200);
ep(r, "get", "/alerts", S.ASSURE, null, () => S.alerts());
ep(
  r,
  "post",
  "/alerts/:id/acknowledge",
  S.ADMIN,
  null,
  ({ actor, id }) => S.acknowledge(actor, id),
  200,
);
ep(r, "post", "/alerts/escalate", S.ADMIN, null, () => S.escalateAlerts(), 200);
ep(r, "get", "/email", S.ASSURE, null, () => S.emailStatus());
ep(r, "post", "/email/test", S.ADMIN, null, ({ actor }) => S.emailTest(actor), 200);
ep(r, "get", "/scanner", S.ASSURE, null, () => S.scannerStatus());
ep(r, "post", "/scanner/test", S.ADMIN, null, ({ actor }) => S.scannerTest(actor), 200);
ep(r, "get", "/career/slots", [], null, ({ actor }) => S.slots(actor));
ep(
  r,
  "post",
  "/career/slots",
  S.ADVISERS,
  z.object({ startsAt: z.string(), minutes: z.number().int(), location: z.string().max(200) }),
  ({ actor, body }) => S.addSlot(actor, body),
);
ep(
  r,
  "post",
  "/career/slots/:id/book",
  ["STUDENT"],
  z.object({ topic: z.string().max(500) }),
  ({ actor, id, body }) => S.book(actor, id, body.topic),
);
ep(
  r,
  "post",
  "/career/bookings/:id/cancel",
  ["STUDENT", ...S.ADVISERS],
  null,
  ({ actor, id }) => S.cancelBooking(actor, id),
  200,
);
ep(
  r,
  "post",
  "/career/bookings/:id/outcome",
  S.ADVISERS,
  z.object({ status: z.enum(["attended", "no_show"]), outcome: z.string().max(2000) }),
  ({ actor, id, body }) => S.recordOutcome(actor, id, body.status, body.outcome),
  200,
);
ep(r, "get", "/ticket-report", [], null, ({ actor, q }) =>
  S.ticketReport(actor, Number(q("days") ?? 90)),
);
ep(r, "get", "/assessment-evidence", [], null, ({ actor }) => S.assessmentEvidence(actor));
ep(r, "get", "/database-access", S.ASSURE, null, () => S.databaseAccess());
ep(r, "get", "/lms-link", ["TRAINER", ...S.ADMIN], null, () => S.lmsLink());
ep(r, "put", "/lms-link", S.ADMIN, z.object({ url: z.string().max(500) }), ({ actor, body }) =>
  S.setLmsLink(actor, body.url),
);
ep(r, "post", "/lms-handoff", ["TRAINER"], null, ({ actor }) => S.handoff(actor), 200);
// no session: the single-use signed ticket is the credential
r.post("/lms-handoff/redeem", async (req, res) => {
  try {
    res.json(await S.redeemHandoff(String(req.body?.ticket ?? "")));
  } catch (e) {
    res.status((e as { status?: number }).status ?? 500).json({ message: (e as Error).message });
  }
});
ep(r, "get", "/context-rules", S.ASSURE, null, () => S.contextRules());
ep(
  r,
  "post",
  "/context-rules",
  ["SUPER_ADMIN", "PRINCIPAL"],
  z.object({
    name: z.string(),
    pathPrefix: z.string(),
    roles: z.array(z.string()),
    allowCidr: z.string(),
    fromHour: z.number().int().min(0).max(23),
    toHour: z.number().int().min(1).max(24),
  }),
  ({ actor, body, req }) => S.addContextRule(actor, body, req.ip ?? ""),
);
ep(
  r,
  "post",
  "/context-rules/:id/toggle",
  ["SUPER_ADMIN", "PRINCIPAL"],
  z.object({ active: z.boolean() }),
  ({ actor, id, body }) => S.toggleContextRule(actor, id, body.active),
  200,
);
ep(r, "get", "/permissions", S.ASSURE, null, () => S.denials());
ep(
  r,
  "post",
  "/permissions",
  ["SUPER_ADMIN", "PRINCIPAL"],
  z.object({ roleName: z.string(), permission: z.string(), denied: z.boolean() }),
  ({ actor, body }) => S.setDenial(actor, body.roleName, body.permission, body.denied),
  200,
);
ep(r, "get", "/policy", S.ASSURE, null, () => S.policy());
ep(
  r,
  "put",
  "/policy",
  ["SUPER_ADMIN", "PRINCIPAL"],
  z.object({ maxRows: z.number(), dropColumns: z.array(z.string()), requireForAll: z.boolean() }),
  ({ actor, body }) => S.setPolicy(actor, body),
);
ep(
  r,
  "post",
  "/step-up",
  [],
  z.object({ secret: z.string().max(100) }),
  ({ actor, body, req }) => stepUp(actor, sidOf(req.headers.authorization) ?? "", body.secret),
  200,
);
