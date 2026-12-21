// A46 INT — mounted at /api/registry-int46. INT024 authorised examination browser, INT026 privacy-aware proctoring, INT027 consent and disclosure, INT028 alternatives to proctoring.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as browser from "../lib/authorised-examination-browser-integration-service.js";
import * as policy from "../lib/privacy-aware-proctoring-integration-service.js";
import * as consent from "../lib/proctoring-consent-and-disclosure-service.js";
import * as alts from "../lib/accessibility-alternatives-to-proctoring-service.js";

export const registryInt46Router = Router();
const R = registryInt46Router;
const OFFICE = [
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
const AUD = ["SUPER_ADMIN", "AUDITOR", "QA_OFFICER", "EXAMINATION_OFFICER"] as const;
const ANY = ALL_ROLES;
/* INT026 policy and viewing */
ep(
  R,
  "get",
  "/proctoring-policy/:id",
  [...OFFICE, "QA_OFFICER", "AUDITOR", "TRAINER", "STUDENT"],
  null,
  async ({ id }) => policy.get(id),
);
ep(
  R,
  "put",
  "/proctoring-policy/:id",
  OFFICE,
  z.object({
    required: z.boolean().optional(),
    captureVideo: z.boolean().optional(),
    captureAudio: z.boolean().optional(),
    captureScreen: z.boolean().optional(),
    captureKeystrokes: z.boolean().optional(),
    retentionDays: z.number().int().optional(),
    viewerRoles: z.array(z.string().max(40)).max(10).optional(),
    allowedBrowsers: z.array(z.string().max(20)).max(5).optional(),
  }),
  ({ actor, id, body }) => policy.set(actor, id, body as never),
);
ep(R, "get", "/proctoring-results/:id", [...OFFICE, ...AUD], null, ({ actor, id }) =>
  policy.view(actor, id),
);
ep(R, "get", "/proctoring-results/:id/viewing-log", [...AUD], null, ({ actor, id }) =>
  policy.viewLog(actor, id),
);
/* INT027 consent */
ep(R, "post", "/proctoring-notice/:id/publish", OFFICE, null, ({ actor, id }) =>
  consent.publishNotice(actor, id),
);
ep(R, "get", "/proctoring-notice/:id", ANY, null, ({ actor, id }) => consent.notice(actor, id));
ep(
  R,
  "post",
  "/proctoring-notice/:id/accept",
  ["STUDENT"],
  z.object({ version: z.number().int() }),
  ({ req, actor, id, body }) => consent.accept(actor, id, body.version, req.ip ?? null),
  200,
);
ep(
  R,
  "post",
  "/proctoring-notice/:id/withdraw",
  ["STUDENT"],
  null,
  ({ actor, id }) => consent.withdraw(actor, id),
  200,
);
ep(R, "get", "/proctoring-notice/:id/report", [...OFFICE, ...AUD], null, ({ actor, id }) =>
  consent.report(actor, id),
);
/* INT024 exam browser */
ep(
  R,
  "post",
  "/proctoring-launch/:id",
  ["STUDENT"],
  null,
  ({ actor, id }) => browser.issue(actor, id),
  200,
);
ep(
  R,
  "post",
  "/proctoring-admit/:id",
  ["STUDENT"],
  z.object({
    userAgent: z.string().max(500),
    url: z.string().max(1000),
    headerHash: z.string().max(128).nullable().optional(),
  }),
  ({ actor, id, body }) => browser.admit(actor, id, body),
  200,
);
ep(R, "get", "/proctoring-sessions/:id", [...OFFICE, ...AUD], null, ({ actor, id }) =>
  browser.sessions(actor, id),
);
/* INT028 alternatives */
ep(R, "get", "/proctoring-alternative-kinds", ANY, null, async () => alts.kinds());
ep(
  R,
  "post",
  "/proctoring-alternatives/:id/request",
  ["STUDENT"],
  z.object({ reason: z.string().max(1000), kind: z.string().max(40).optional() }),
  ({ actor, id, body }) => alts.request(actor, id, body),
);
ep(R, "get", "/proctoring-alternatives/mine", ["STUDENT"], null, ({ actor, q }) =>
  alts.mine(actor, q("assessmentId")),
);
ep(R, "get", "/proctoring-alternatives", OFFICE, null, ({ actor, q }) =>
  alts.queue(actor, q("assessmentId"), q("status")),
);
ep(
  R,
  "put",
  "/proctoring-alternatives/:id/decision",
  OFFICE,
  z.object({
    decision: z.enum(["approved", "rejected"]),
    kind: z.string().max(40).optional(),
    note: z.string().max(1000).optional(),
    room: z.string().max(80).optional(),
    extraMinutes: z.number().int().optional(),
  }),
  ({ actor, id, body }) => alts.decide(actor, id, body),
);
ep(R, "put", "/proctoring-alternatives/:id/withdraw", ["STUDENT"], null, ({ actor, id }) =>
  alts.withdraw(actor, id),
);
