// A40 UX — mounted at /api/registry-ux40. Usability services: feedback, guidance, contextual help, formats, cache policy, announcements, audits and usability tests.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as unsaved from "../lib/unsaved-change-warning-service.js";
import * as searchBar from "../lib/search-filter-usability-service.js";
import * as status from "../lib/accessible-status-indicator-service.js";
import * as keyboard from "../lib/keyboard-navigation-service.js";
import * as onboarding from "../lib/onboarding-prompt-service.js";
import * as help from "../lib/contextual-help-service.js";
import * as tips from "../lib/in-product-guidance-service.js";
import * as dateTime from "../lib/date-time-display-service.js";
import * as feedback from "../lib/user-feedback-service.js";
import * as cache from "../lib/api-request-cache-service.js";
import * as drafts from "../lib/form-draft-service.js";
import * as announce from "../lib/accessible-notification-service.js";
import * as terms from "../lib/terminology-enforcement-service.js";
import * as usability from "../lib/usability-test-registry-service.js";
import { fail } from "../lib/a35-kit.js";
export const registryUx40Router = Router();
const STAFF = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "AUDITOR",
  "PROGRAMME_COORDINATOR",
];
const staff = (r: string) => (STAFF.includes(r) ? true : fail(403, "Not allowed."));
/* UX009 */ ep(registryUx40Router, "get", "/unsaved-guard", [], null, async ({ actor }) => {
  staff(actor.role);
  return { registry: unsaved.registry(), coverage: unsaved.coverage() };
});
/* UX010 */ ep(registryUx40Router, "get", "/search/surfaces", [], null, async () =>
  searchBar.surfaces(),
);
ep(registryUx40Router, "get", "/search/parse", [], null, async ({ q }) =>
  searchBar.parse(q("surface") ?? "", q("q") ?? ""),
);
/* UX011 */ ep(registryUx40Router, "get", "/status-vocabulary", [], null, async () =>
  status.vocabulary(),
);
ep(registryUx40Router, "get", "/status-vocabulary/audit", [], null, async ({ actor }) => {
  staff(actor.role);
  return status.audit();
});
/* UX014 */ ep(registryUx40Router, "get", "/keyboard-map", [], null, async () => keyboard.keymap());
ep(registryUx40Router, "get", "/keyboard-map/audit", [], null, async ({ actor }) => {
  staff(actor.role);
  return keyboard.focusTrapAudit();
});
/* UX016 */ ep(registryUx40Router, "get", "/onboarding-prompt", [], null, ({ actor }) =>
  onboarding.prompt(actor),
);
ep(
  registryUx40Router,
  "post",
  "/onboarding-prompt/dismiss",
  [],
  null,
  ({ actor }) => onboarding.hide(actor),
  200,
);
/* UX017 */ ep(registryUx40Router, "get", "/help", [], null, ({ actor, q }) =>
  help.forRoute(actor, q("route") ?? "/"),
);
/* UX018 */ ep(registryUx40Router, "get", "/tips", [], null, ({ actor, q }) =>
  tips.next(actor, q("route") ?? "/"),
);
ep(
  registryUx40Router,
  "post",
  "/tips/seen",
  [],
  z.object({ tipKey: z.string(), dismissed: z.boolean().optional() }),
  ({ actor, body }) => tips.seen(actor, body.tipKey, body.dismissed),
  200,
);
/* UX019 */ ep(registryUx40Router, "get", "/date-time", [], null, ({ actor }) =>
  dateTime.config(actor.id),
);
ep(
  registryUx40Router,
  "post",
  "/date-time/format",
  [],
  z.object({ instants: z.array(z.string()), withTime: z.boolean().optional() }),
  ({ actor, body }) => dateTime.format(actor.id, body.instants, body.withTime),
  200,
);
/* UX020 */ ep(
  registryUx40Router,
  "post",
  "/feedback",
  [],
  z.object({
    route: z.string(),
    category: z.string(),
    message: z.string(),
    rating: z.number().int().optional(),
  }),
  ({ actor, body }) => feedback.submit(actor, body),
);
ep(registryUx40Router, "get", "/feedback/mine", [], null, ({ actor }) => feedback.mine(actor));
ep(registryUx40Router, "get", "/feedback/queue", [], null, ({ actor, q }) =>
  feedback.queue(actor, q("status") ?? "new"),
);
ep(
  registryUx40Router,
  "post",
  "/feedback/:id/triage",
  [],
  z.object({ status: z.string(), note: z.string().optional() }),
  ({ actor, id, body }) => feedback.triage(actor, id, body.status, body.note),
  200,
);
/* UX021 */ ep(registryUx40Router, "get", "/cache-policy", [], null, async () => ({
  policy: cache.policy(),
}));
/* UX022 */ ep(registryUx40Router, "get", "/draft-policy", [], null, async ({ actor, q }) =>
  drafts.policy(actor.id, q("form") ?? "form"),
);
ep(
  registryUx40Router,
  "post",
  "/draft-policy/check",
  [],
  z.object({ form: z.string(), fields: z.record(z.unknown()) }),
  async ({ body }) => drafts.check(body.form, body.fields),
  200,
);
/* UX023 */ ep(registryUx40Router, "get", "/announcements", [], null, ({ actor, q }) =>
  announce.announcements(actor.id, q("since") ? new Date(q("since") as string) : undefined),
);
/* UX024 */ ep(registryUx40Router, "get", "/terminology/rules", [], null, async () =>
  terms.rules(),
);
ep(registryUx40Router, "get", "/terminology/scan", [], null, async ({ actor }) => {
  staff(actor.role);
  return terms.scanSource();
});
/* UX025 */ ep(registryUx40Router, "get", "/usability", [], null, ({ actor }) =>
  usability.list(actor),
);
ep(
  registryUx40Router,
  "post",
  "/usability",
  [],
  z.object({
    title: z.string(),
    participantRole: z.string(),
    scheduledAt: date,
    tasks: z.array(z.string()),
  }),
  ({ actor, body }) => usability.plan(actor, body),
);
ep(
  registryUx40Router,
  "post",
  "/usability/:id/status",
  [],
  z.object({ status: z.string(), summary: z.string().optional() }),
  ({ actor, id, body }) => usability.setStatus(actor, id, body.status, body.summary),
  200,
);
ep(
  registryUx40Router,
  "post",
  "/usability/tasks/:id",
  [],
  z.object({
    completed: z.boolean(),
    seconds: z.number().int().optional(),
    errors: z.number().int().optional(),
    note: z.string().optional(),
  }),
  ({ actor, id, body }) => usability.recordTask(actor, id, body),
  200,
);
ep(registryUx40Router, "get", "/usability/:id/results", [], null, ({ actor, id }) =>
  usability.results(actor, id),
);
