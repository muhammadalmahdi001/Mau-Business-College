// A37 SEC — mounted at /api/registry-sec37. Thin wrappers over the SEC services. The CSP report and the service-account verify endpoints are public: the browser / the integration cannot send a user token.
import express, { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import { setConfig as setHttps, transportReport } from "../lib/https-enforcement-service.js";
import { setEnabled as setCsrf, report as csrfReport } from "../lib/csrf-protection-service.js";
import { selfTest as cookieSelfTest } from "../lib/secure-cookie-service.js";
import {
  record as recordCsp,
  setConfig as setCsp,
  summary as cspSummary,
} from "../lib/csp-policy-service.js";
import { configure as configureRate, status as rateStatus } from "../lib/rate-limit-service.js";
import {
  report as abuseReport,
  setEnabled as setAbuse,
  unblock,
} from "../lib/api-abuse-service.js";
import {
  current as timeoutCurrent,
  setConfig as setTimeouts,
} from "../lib/session-timeout-service.js";
import {
  acknowledge,
  list as listAlerts,
  sweep as monitorSweep,
} from "../lib/security-monitoring-service.js";
import { setConfig as setDos, status as dosStatus } from "../lib/dos-resilience-service.js";
import {
  markCompromised,
  reencryptAll,
  rotate as rotateKey,
  status as keyStatus,
} from "../lib/key-management-service.js";
import {
  exists as fieldExists,
  masked as fieldMasked,
  migrateStaffNationalIds,
  put as putField,
  reveal as revealField,
} from "../lib/field-encryption-service.js";
import {
  create as createSa,
  knownScopes,
  list as listSa,
  rotate as rotateSa,
  setStatus as setSaStatus,
  verify as verifySa,
} from "../lib/service-account-service.js";
import {
  purge as purgeAudit,
  setRetention as setAuditRetention,
  status as auditRetentionStatus,
} from "../lib/audit-retention-service.js";
import {
  inventory,
  record as recordInventory,
  report as minimisationReport,
} from "../lib/data-minimisation-service.js";
import {
  holds,
  placeHold,
  releaseHold,
  rules as retentionRules,
  run as runRetention,
  setRule,
} from "../lib/lawful-deletion-service.js";
import * as dataReview from "../lib/data-access-review-service.js";
import * as privReview from "../lib/privileged-access-review-service.js";
import { maskedExport, status as testDataStatus } from "../lib/test-data-protection-service.js";
import {
  history as acceptanceHistory,
  run as runAcceptance,
} from "../lib/security-acceptance-service.js";
export const registrySec37Router = Router();
const hits = new Map<string, { n: number; at: number }>();
const throttle = (key: string, max: number, windowMs = 600_000) => {
  const now = Date.now(),
    h = hits.get(key);
  if (!h || now - h.at > windowMs) {
    hits.set(key, { n: 1, at: now });
    return true;
  }
  return ++h.n <= max;
};
/* ---- public ---- */
registrySec37Router.post(
  "/csp-report",
  express.json({
    type: ["application/csp-report", "application/json", "application/reports+json"],
    limit: "20kb",
  }),
  async (req, res) => {
    try {
      await recordCsp(req.body, req.get("user-agent"));
    } catch {
      /* never fail a browser report */
    }
    res.status(204).end();
  },
);
registrySec37Router.post("/service-accounts/verify", async (req, res) => {
  try {
    if (!throttle(`sav|${req.ip}`, 120, 60_000))
      return res.status(429).json({ message: "Too many attempts." });
    const b = z
      .object({ token: z.string().min(20).max(120), scope: z.string().max(40) })
      .safeParse(req.body ?? {});
    if (!b.success) return res.status(400).json({ message: "Send a token and a scope." });
    const r = await verifySa(b.data.token, b.data.scope);
    res.status(r.ok ? 200 : 403).json(r.ok ? { ok: true, name: r.name } : { ok: false });
  } catch {
    res.status(500).json({ message: "Something went wrong on our side." });
  }
});
/* SEC001 / SEC006 / SEC008 / SEC009 */
ep(registrySec37Router, "get", "/transport", [], null, ({ req, actor }) =>
  Promise.resolve(transportReport(req, actor)),
);
ep(
  registrySec37Router,
  "post",
  "/https",
  [],
  z.object({
    enabled: z.boolean(),
    hstsDays: z.number(),
    subdomains: z.boolean(),
    preload: z.boolean(),
  }),
  ({ actor, body }) => setHttps(actor, body),
  200,
);
ep(registrySec37Router, "get", "/csrf", [], null, ({ actor }) =>
  Promise.resolve(csrfReport(actor)),
);
ep(
  registrySec37Router,
  "post",
  "/csrf",
  [],
  z.object({ on: z.boolean() }),
  ({ actor, body }) => setCsrf(actor, body.on),
  200,
);
ep(registrySec37Router, "get", "/cookies", [], null, ({ actor }) =>
  Promise.resolve(cookieSelfTest(actor)),
);
ep(registrySec37Router, "get", "/csp", [], null, ({ actor, q }) =>
  cspSummary(actor, Number(q("days") ?? 7)),
);
ep(
  registrySec37Router,
  "post",
  "/csp",
  [],
  z.object({
    reportOnly: z.boolean().optional(),
    extraConnect: z.array(z.string()).optional(),
    extraImg: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => setCsp(actor, body),
  200,
);
/* SEC015 / SEC017 / SEC055 / SEC058 */
ep(registrySec37Router, "get", "/rate-limit", [], null, ({ actor }) =>
  Promise.resolve(rateStatus(actor)),
);
const lim = z.object({ limit: z.number().int(), windowMs: z.number().int() });
ep(
  registrySec37Router,
  "post",
  "/rate-limit",
  [],
  z.object({
    enabled: z.boolean().optional(),
    limits: z
      .object({
        auth: lim.optional(),
        write: lim.optional(),
        read: lim.optional(),
        export: lim.optional(),
        public: lim.optional(),
      })
      .optional(),
  }),
  ({ actor, body }) => configureRate(actor, body),
  200,
);
ep(registrySec37Router, "get", "/abuse", [], null, ({ actor }) => abuseReport(actor));
ep(
  registrySec37Router,
  "post",
  "/abuse/switch",
  [],
  z.object({ on: z.boolean() }),
  ({ actor, body }) => setAbuse(actor, body.on),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/abuse/unblock",
  [],
  z.object({ key: z.string().min(3).max(80) }),
  ({ actor, body }) => unblock(actor, body.key),
  200,
);
ep(registrySec37Router, "get", "/session-timeouts", [], null, ({ actor }) =>
  Promise.resolve(timeoutCurrent(actor)),
);
ep(
  registrySec37Router,
  "post",
  "/session-timeouts",
  [],
  z.object({
    absoluteMinutes: z.number().int(),
    idleMinutes: z.number().int(),
    privilegedAbsoluteMinutes: z.number().int(),
  }),
  ({ actor, body }) => setTimeouts(actor, body),
  200,
);
ep(registrySec37Router, "get", "/dos", [], null, ({ actor }) => Promise.resolve(dosStatus(actor)));
ep(
  registrySec37Router,
  "post",
  "/dos",
  [],
  z.object({
    maxInFlight: z.number().int(),
    headersTimeoutMs: z.number().int(),
    requestTimeoutMs: z.number().int(),
    keepAliveTimeoutMs: z.number().int(),
    authBodyKb: z.number().int().min(1).max(256),
    defaultBodyMb: z.number().int().min(1).max(25),
  }),
  ({ actor, body }) => setDos(actor, body),
  200,
);
/* SEC057 */
ep(registrySec37Router, "get", "/alerts", [], null, ({ actor, q }) =>
  listAlerts(actor, q("status") ?? "open"),
);
ep(
  registrySec37Router,
  "post",
  "/alerts/:id/ack",
  [],
  z.object({ close: z.boolean().default(false) }),
  ({ actor, id, body }) => acknowledge(actor, id, body.close),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/alerts/sweep",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  () => monitorSweep(),
  200,
);
/* SEC019 / SEC020 */
ep(registrySec37Router, "get", "/encryption", [], null, ({ actor }) => keyStatus(actor));
ep(
  registrySec37Router,
  "post",
  "/encryption/rotate",
  [],
  z.object({ envName: z.string() }),
  ({ actor, body }) => rotateKey(actor, body.envName),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/encryption/reencrypt",
  [],
  null,
  ({ actor }) => reencryptAll(actor),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/encryption/compromised",
  [],
  z.object({ version: z.number().int().min(0) }),
  ({ actor, body }) => markCompromised(actor, body.version),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/fields",
  [],
  z.object({
    entityType: z.string().max(40),
    entityId: z.string().max(60),
    kind: z.string().max(30),
    value: z.string().max(60),
  }),
  ({ actor, body }) => putField(actor, body.entityType, body.entityId, body.kind, body.value),
);
ep(
  registrySec37Router,
  "post",
  "/fields/reveal",
  [],
  z.object({
    entityType: z.string().max(40),
    entityId: z.string().max(60),
    kind: z.string().max(30),
    reason: z.string().max(200),
  }),
  ({ actor, body }) => revealField(actor, body.entityType, body.entityId, body.kind, body.reason),
  200,
);
ep(registrySec37Router, "get", "/fields/:id/masked", [], null, ({ actor, id, q }) =>
  fieldMasked(actor, q("entityType") ?? "StaffProfile", id),
);
ep(
  registrySec37Router,
  "post",
  "/fields/exists",
  [],
  z.object({ kind: z.string().max(30), value: z.string().max(60) }),
  ({ actor, body }) => fieldExists(actor, body.kind, body.value),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/fields/migrate-staff",
  [],
  null,
  ({ actor }) => migrateStaffNationalIds(actor),
  200,
);
/* SEC022 */
ep(registrySec37Router, "get", "/service-accounts", [], null, ({ actor }) => listSa(actor));
ep(registrySec37Router, "get", "/service-accounts/scopes", [], null, () =>
  Promise.resolve(knownScopes()),
);
ep(
  registrySec37Router,
  "post",
  "/service-accounts",
  [],
  z.object({
    name: z.string(),
    purpose: z.string(),
    scopes: z.array(z.string()),
    expiresAt: date,
    ownerId: z.string().optional(),
  }),
  ({ actor, body }) => createSa(actor, body),
);
ep(
  registrySec37Router,
  "post",
  "/service-accounts/:id/status",
  [],
  z.object({ status: z.enum(["active", "disabled"]) }),
  ({ actor, id, body }) => setSaStatus(actor, id, body.status),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/service-accounts/:id/rotate",
  [],
  null,
  ({ actor, id }) => rotateSa(actor, id),
  200,
);
/* SEC027 / SEC038 / SEC044 */
ep(registrySec37Router, "get", "/audit-retention", [], null, ({ actor }) =>
  auditRetentionStatus(actor),
);
ep(
  registrySec37Router,
  "post",
  "/audit-retention",
  [],
  z.object({ days: z.number().int() }),
  ({ actor, body }) => setAuditRetention(actor, body.days),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/audit-retention/purge",
  [],
  z.object({ confirm: z.string() }),
  ({ actor, body }) => purgeAudit(actor, body.confirm),
  200,
);
ep(registrySec37Router, "get", "/minimisation", [], null, ({ actor }) => minimisationReport(actor));
ep(registrySec37Router, "get", "/minimisation/inventory", [], null, ({ actor }) =>
  inventory(actor),
);
ep(
  registrySec37Router,
  "post",
  "/minimisation/inventory",
  [],
  z.object({
    model: z.string(),
    field: z.string(),
    purpose: z.string(),
    legalBasis: z.string(),
    required: z.boolean().default(false),
  }),
  ({ actor, body }) => recordInventory(actor, body),
);
ep(registrySec37Router, "get", "/retention/rules", [], null, ({ actor }) => retentionRules(actor));
ep(
  registrySec37Router,
  "post",
  "/retention/rules",
  [],
  z.object({
    recordClass: z.string(),
    retainDays: z.number().int(),
    action: z.string(),
    basis: z.string(),
    enabled: z.boolean(),
  }),
  ({ actor, body }) => setRule(actor, body),
  200,
);
ep(registrySec37Router, "get", "/retention/holds", [], null, ({ actor }) => holds(actor));
ep(
  registrySec37Router,
  "post",
  "/retention/holds",
  [],
  z.object({ recordClass: z.string(), reference: z.string(), reason: z.string() }),
  ({ actor, body }) => placeHold(actor, body),
);
ep(
  registrySec37Router,
  "post",
  "/retention/holds/:id/release",
  [],
  null,
  ({ actor, id }) => releaseHold(actor, id),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/retention/run",
  [],
  z.object({ dryRun: z.boolean().default(true) }),
  ({ actor, body }) => runRetention(actor, body.dryRun),
  200,
);
/* SEC049 / SEC053 */
ep(
  registrySec37Router,
  "post",
  "/reviews/data/open",
  [],
  z.object({ title: z.string(), dueAt: date }),
  ({ actor, body }) => dataReview.openReview(actor, body.title, body.dueAt),
);
ep(registrySec37Router, "get", "/reviews/data", [], null, ({ actor, q }) =>
  dataReview.board(actor, q("campaignId")),
);
ep(
  registrySec37Router,
  "post",
  "/reviews/privileged/open",
  [],
  z.object({ title: z.string(), dueAt: date }),
  ({ actor, body }) => privReview.openReview(actor, body.title, body.dueAt),
);
ep(registrySec37Router, "get", "/reviews/privileged", [], null, ({ actor, q }) =>
  privReview.board(actor, q("campaignId")),
);
ep(
  registrySec37Router,
  "post",
  "/reviews/items/:id/decide",
  [],
  z.object({ decision: z.enum(["keep", "reduce", "remove"]), note: z.string().default("") }),
  ({ actor, id, body }) => dataReview.decide(actor, id, body.decision, body.note),
  200,
);
ep(
  registrySec37Router,
  "post",
  "/reviews/:id/sign-off",
  [],
  null,
  ({ actor, id }) => dataReview.signOff(actor, id),
  200,
);
/* SEC051 / SEC060 */
ep(registrySec37Router, "get", "/test-data", [], null, ({ actor }) => testDataStatus(actor));
ep(
  registrySec37Router,
  "post",
  "/test-data/masked-export",
  [],
  z.object({ entity: z.string(), take: z.number().int().min(1).max(5000).default(1000) }),
  ({ actor, body }) => maskedExport(actor, body.entity, body.take),
  200,
);
ep(registrySec37Router, "get", "/acceptance", [], null, ({ actor }) => acceptanceHistory(actor));
ep(
  registrySec37Router,
  "post",
  "/acceptance/run",
  [],
  z.object({ manualSignedOff: z.array(z.string()).default([]) }),
  ({ actor, body }) => runAcceptance(actor, body.manualSignedOff),
  200,
);
