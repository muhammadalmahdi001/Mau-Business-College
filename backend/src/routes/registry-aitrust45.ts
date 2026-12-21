// A45 AI trust — mounted at /api/registry-aitrust45. AI057 AI059 AI060 AI061 AI062 AI063 AI064 AI065 AI066.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as injection from "../lib/ai-retrieved-content-injection-service.js";
import * as citations from "../lib/ai-citation-display-service.js";
import * as uncertainty from "../lib/ai-uncertainty-communication-service.js";
import * as reports from "../lib/ai-hallucination-reporting-service.js";
import * as history from "../lib/ai-conversation-history-controls-service.js";
import * as deletion from "../lib/ai-conversation-deletion-controls-service.js";
import * as retention from "../lib/ai-data-retention-policies-service.js";
import * as consent from "../lib/student-ai-consent-settings-service.js";
import * as accessible from "../lib/ai-accessibility-support-service.js";

export const registryAiTrust45Router = Router();
const R = registryAiTrust45Router;
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const,
  VIEW = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
  ] as const,
  REVIEW = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
  ] as const,
  ANY = ALL_ROLES;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const src = z.object({
  n: z.number().int().min(1).max(50),
  title: z.string().max(200),
  url: z.string().max(500),
  text: z.string().max(20_000).optional(),
});
const prefs = z.object({
  plainLanguage: z.boolean().optional(),
  screenReader: z.boolean().optional(),
  verbosity: z.string().max(12).optional(),
  readAloud: z.boolean().optional(),
  largeText: z.boolean().optional(),
});

/* AI057 prompt-injection resistance for retrieved content */
ep(
  R,
  "post",
  "/ai-injection/test",
  VIEW,
  z.object({ text: z.string().max(50_000) }),
  ({ actor, body }) => injection.test(actor, body.text),
  200,
);
ep(R, "get", "/ai-injection/events", VIEW, null, ({ actor, q }) =>
  injection.recent(actor, num(q("limit"))),
);
ep(R, "get", "/ai-injection/summary", VIEW, null, ({ actor, q }) =>
  injection.summary(actor, num(q("days"))),
);
/* AI059 citation display */
ep(
  R,
  "post",
  "/ai-citations/render",
  ANY,
  z.object({ answer: z.string().max(40_000), sources: z.array(src).max(20) }),
  ({ body }) => citations.render(body.answer, body.sources),
  200,
);
/* AI060 uncertainty communication */
ep(
  R,
  "post",
  "/ai-confidence/score",
  ANY,
  z.object({
    messageId: z.string().max(40).nullable().optional(),
    answer: z.string().max(40_000),
    sources: z
      .array(
        z.object({
          id: z.string().max(40),
          text: z.string().max(20_000),
          title: z.string().max(200).optional(),
        }),
      )
      .max(20),
    fallback: z.boolean().optional(),
  }),
  ({ actor, body }) => uncertainty.score(actor.id, body as never),
  200,
);
ep(R, "get", "/ai-confidence/message/:id", ANY, null, ({ actor, id }) =>
  uncertainty.forMessage(actor.id, id),
);
ep(R, "get", "/ai-confidence/calibration", VIEW, null, ({ actor, q }) =>
  uncertainty.calibrationReport(actor, num(q("days"))),
);
/* AI061 hallucination reporting */
ep(
  R,
  "post",
  "/ai-reports",
  ANY,
  z.object({
    messageId: z.string().max(40).nullable().optional(),
    conversationId: z.string().max(40).nullable().optional(),
    category: z.string().max(30),
    claim: z.string().max(1000),
    detail: z.string().max(3000).nullable().optional(),
  }),
  ({ actor, body }) => reports.report(actor, body),
  201,
);
ep(R, "get", "/ai-reports/mine", ANY, null, ({ actor }) => reports.mine(actor));
ep(R, "get", "/ai-reports/queue", REVIEW, null, ({ actor, q }) =>
  reports.queue(actor, q("status") || "open", num(q("limit"))),
);
ep(R, "get", "/ai-reports/stats", VIEW, null, ({ actor, q }) =>
  reports.stats(actor, num(q("days"))),
);
ep(
  R,
  "post",
  "/ai-reports/:id/resolve",
  REVIEW,
  z.object({ to: z.string().max(20), resolution: z.string().max(1000) }),
  ({ actor, id, body }) => reports.resolve(actor, id, body.to, body.resolution),
  200,
);
/* AI062 conversation history controls */
ep(R, "get", "/ai-history/settings", ANY, null, async ({ actor }) => history.get(actor.id));
ep(
  R,
  "put",
  "/ai-history/settings",
  ANY,
  z.object({ historyEnabled: z.boolean(), retainDays: z.number().int().nullable().optional() }),
  ({ actor, body }) => history.set(actor, body),
  200,
);
ep(R, "get", "/ai-history/conversations", ANY, null, ({ actor, q }) =>
  history.list(actor, num(q("limit"))),
);
ep(R, "get", "/ai-history/conversations/:id", ANY, null, ({ actor, id }) =>
  history.read(actor, id),
);
/* AI063 conversation deletion controls */
ep(
  R,
  "post",
  "/ai-history/delete",
  ANY,
  z.object({
    scope: z.string().max(12),
    conversationId: z.string().max(40).optional(),
    olderThanDays: z.number().int().optional(),
    confirm: z.string().max(20).optional(),
  }),
  ({ actor, body }) => deletion.deleteMine(actor, body),
  200,
);
ep(R, "get", "/ai-history/deletions", ANY, null, ({ actor }) => deletion.myLog(actor));
ep(R, "get", "/ai-history/deletions/report", VIEW, null, ({ actor, q }) =>
  deletion.report(actor, num(q("days"))),
);
/* AI064 data-retention policies */
ep(R, "get", "/ai-retention", VIEW, null, ({ actor }) => retention.list(actor));
ep(
  R,
  "put",
  "/ai-retention",
  ADMIN,
  z.object({
    scope: z.string().max(20).optional(),
    role: z.string().max(40).nullable().optional(),
    days: z.number().int(),
  }),
  ({ actor, body }) => retention.set(actor, body),
  200,
);
ep(R, "delete", "/ai-retention/:id", ADMIN, null, ({ actor, id }) => retention.remove(actor, id));
ep(
  R,
  "post",
  "/ai-retention/sweep",
  ADMIN,
  z.object({ dryRun: z.boolean().optional() }),
  ({ actor, body }) => retention.sweep(actor, body.dryRun ?? true),
  200,
);
/* AI065 consent and disclosure settings */
ep(
  R,
  "put",
  "/ai-consent/requirements",
  ADMIN,
  z.object({
    feature: z.string().max(40),
    required: z.boolean(),
    summary: z.string().max(1000).nullable().optional(),
    bumpVersion: z.boolean().optional(),
  }),
  ({ actor, body }) => consent.setRequirement(actor, body),
  200,
);
ep(R, "get", "/ai-consent/mine", ANY, null, ({ actor }) => consent.mine(actor));
ep(
  R,
  "post",
  "/ai-consent/respond",
  ANY,
  z.object({ feature: z.string().max(40), version: z.number().int(), granted: z.boolean() }),
  ({ actor, body }) => consent.respond(actor, body),
  200,
);
ep(R, "get", "/ai-consent/report", VIEW, null, ({ actor }) => consent.report(actor));
/* AI066 accessibility support */
ep(R, "get", "/ai-accessibility", ANY, null, async ({ actor }) => accessible.get(actor.id));
ep(
  R,
  "put",
  "/ai-accessibility",
  ANY,
  prefs,
  ({ actor, body }) => accessible.set(actor, body as never),
  200,
);
ep(
  R,
  "post",
  "/ai-accessibility/preview",
  ANY,
  z.object({ text: z.string().max(20_000), prefs: prefs.optional() }),
  ({ actor, body }) => accessible.preview(actor, body.text, body.prefs as never),
  200,
);
ep(R, "get", "/ai-accessibility/adoption", VIEW, null, ({ actor }) => accessible.adoption(actor));
