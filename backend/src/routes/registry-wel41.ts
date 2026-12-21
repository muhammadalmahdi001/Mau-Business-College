// A41 WEL — mounted at /api/registry-wel41. Student support: difficulty and barrier reports, study-skills / time-management / exam-preparation resources, self-help guides and the resource catalogue, private messages, confidentiality, outcome reviews, escalation, reminders, satisfaction, workload analytics and the audit trail.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as difficulty from "../lib/academic-difficulty-reporting-service.js";
import * as studySkills from "../lib/study-skills-resource-service.js";
import * as timeMgmt from "../lib/time-management-resource-service.js";
import * as examPrep from "../lib/examination-preparation-resource-service.js";
import * as messages from "../lib/private-support-communication-service.js";
import * as confidentiality from "../lib/support-confidentiality-control-service.js";
import * as barriers from "../lib/learning-barrier-reporting-service.js";
import * as outcomes from "../lib/intervention-outcome-review-service.js";
import * as catalogue from "../lib/student-support-resource-catalogue-service.js";
import * as guides from "../lib/student-self-help-guide-service.js";
import * as escalation from "../lib/support-escalation-service.js";
import * as reminders from "../lib/learning-support-reminder-service.js";
import * as satisfaction from "../lib/student-satisfaction-feedback-service.js";
import * as workload from "../lib/support-workload-analytics-service.js";
import * as trail from "../lib/student-support-audit-trail-service.js";
import { sendTable } from "../lib/a41-kit.js";
export const registryWel41Router = Router();
const d = (v?: string) => (v ? new Date(v) : undefined);
const resource = z.object({
  title: z.string(),
  summary: z.string(),
  body: z.string().optional(),
  url: z.string().optional(),
  tags: z.array(z.string()).optional(),
  audience: z.enum(["all", "students", "staff"]).optional(),
  sortOrder: z.number().int().optional(),
});
/* WEL002 */
ep(registryWel41Router, "get", "/difficulty/categories", [], null, async () =>
  difficulty.categories(),
);
ep(
  registryWel41Router,
  "post",
  "/difficulty",
  [],
  z.object({
    courseId: z.string().optional(),
    category: z.string(),
    severity: z.string(),
    description: z.string(),
  }),
  ({ actor, body }) => difficulty.submit(actor, body),
);
ep(registryWel41Router, "get", "/difficulty/mine", [], null, ({ actor }) => difficulty.mine(actor));
ep(registryWel41Router, "get", "/difficulty/queue", [], null, ({ actor, q }) =>
  difficulty.queue(actor, q("status") ?? "open"),
);
ep(
  registryWel41Router,
  "post",
  "/difficulty/:id/respond",
  [],
  z.object({ status: z.enum(["acknowledged", "resolved"]), response: z.string().optional() }),
  ({ actor, id, body }) => difficulty.respond(actor, id, body.status, body.response),
  200,
);
/* WEL003 / WEL004 / WEL005 */
ep(registryWel41Router, "get", "/study-skills", [], null, ({ actor }) => studySkills.forMe(actor));
ep(registryWel41Router, "post", "/study-skills", [], resource, ({ actor, body }) =>
  studySkills.publish(actor, body),
);
ep(
  registryWel41Router,
  "post",
  "/study-skills/:id/opened",
  [],
  z.object({ helpful: z.boolean().optional() }),
  ({ actor, id, body }) => studySkills.opened(actor, id, body.helpful),
  200,
);
ep(registryWel41Router, "get", "/time-management", [], null, ({ actor }) => timeMgmt.forMe(actor));
ep(registryWel41Router, "post", "/time-management", [], resource, ({ actor, body }) =>
  timeMgmt.publish(actor, body),
);
ep(registryWel41Router, "get", "/time-management/week-plan", [], null, ({ actor }) =>
  timeMgmt.weeklyPlan(actor),
);
ep(registryWel41Router, "get", "/exam-preparation", [], null, ({ actor }) => examPrep.forMe(actor));
ep(registryWel41Router, "post", "/exam-preparation", [], resource, ({ actor, body }) =>
  examPrep.publish(actor, body),
);
/* WEL008 */
ep(
  registryWel41Router,
  "post",
  "/messages",
  [],
  z.object({
    studentId: z.string().optional(),
    body: z.string(),
    subjectKind: z.string().optional(),
    subjectId: z.string().optional(),
  }),
  ({ actor, body }) =>
    messages.send(
      actor,
      body.studentId ?? null,
      body.body,
      body.subjectKind && body.subjectId
        ? { kind: body.subjectKind, id: body.subjectId }
        : undefined,
    ),
);
ep(registryWel41Router, "get", "/messages/thread", [], null, ({ actor, q }) =>
  messages.thread(actor, q("studentId")),
);
ep(registryWel41Router, "get", "/messages/unread", [], null, ({ actor }) =>
  messages.unreadCount(actor),
);
ep(registryWel41Router, "get", "/messages/inbox", [], null, ({ actor }) => messages.inbox(actor));
/* WEL009 */
ep(registryWel41Router, "get", "/confidentiality/levels", [], null, async () =>
  confidentiality.describe(),
);
ep(registryWel41Router, "get", "/confidentiality", [], null, ({ actor }) =>
  confidentiality.listLevels(actor),
);
ep(
  registryWel41Router,
  "post",
  "/confidentiality",
  [],
  z.object({ kind: z.string(), id: z.string(), level: z.string(), reason: z.string() }),
  ({ actor, body }) => confidentiality.setLevel(actor, body.kind, body.id, body.level, body.reason),
  200,
);
ep(
  registryWel41Router,
  "post",
  "/confidentiality/clear",
  [],
  z.object({ kind: z.string(), id: z.string() }),
  ({ actor, body }) => confidentiality.clear(actor, body.kind, body.id),
  200,
);
/* WEL010 */
ep(registryWel41Router, "get", "/barriers/kinds", [], null, async () => barriers.kinds());
ep(
  registryWel41Router,
  "post",
  "/barriers",
  [],
  z.object({ barrier: z.string(), description: z.string() }),
  ({ actor, body }) => barriers.report(actor, body),
);
ep(registryWel41Router, "get", "/barriers/mine", [], null, ({ actor }) => barriers.mine(actor));
ep(registryWel41Router, "get", "/barriers/queue", [], null, ({ actor, q }) =>
  barriers.queue(actor, q("status") ?? "open"),
);
ep(
  registryWel41Router,
  "post",
  "/barriers/:id/move",
  [],
  z.object({ status: z.enum(["acknowledged", "resolved"]) }),
  ({ actor, id, body }) => barriers.move(actor, id, body.status),
  200,
);
/* WEL013 */
ep(registryWel41Router, "get", "/outcomes/results", [], null, async () => outcomes.results());
ep(
  registryWel41Router,
  "post",
  "/outcomes/:id/review",
  [],
  z.object({ result: z.string(), evidence: z.string(), followUpAt: z.string().optional() }),
  ({ actor, id, body }) => outcomes.review(actor, id, body),
);
ep(registryWel41Router, "get", "/outcomes/:id", [], null, ({ actor, id }) =>
  outcomes.history(actor, id),
);
ep(registryWel41Router, "get", "/outcomes-due", [], null, ({ actor }) =>
  outcomes.dueFollowUps(actor),
);
/* WEL014 + WEL015 */
ep(registryWel41Router, "get", "/catalogue", [], null, ({ actor, q }) =>
  catalogue.catalogue(actor, { kind: q("kind"), tag: q("tag"), q: q("q") }),
);
ep(registryWel41Router, "get", "/catalogue/kinds", [], null, async () => catalogue.kinds());
ep(registryWel41Router, "get", "/catalogue/usage", [], null, ({ actor }) => catalogue.usage(actor));
ep(
  registryWel41Router,
  "get",
  "/catalogue/:id",
  [],
  null,
  async ({ actor, id }) =>
    (await catalogue.open(actor, id)) ??
    Promise.reject(Object.assign(new Error("Resource not found."), { status: 404 })),
);
ep(
  registryWel41Router,
  "post",
  "/catalogue/:id/rate",
  [],
  z.object({ helpful: z.boolean() }),
  ({ actor, id, body }) => catalogue.rate(actor, id, body.helpful),
  200,
);
ep(registryWel41Router, "get", "/guides", [], null, ({ actor }) => guides.list(actor));
ep(
  registryWel41Router,
  "post",
  "/guides",
  [],
  z.object({
    title: z.string(),
    summary: z.string(),
    steps: z.array(z.string()),
    tags: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => guides.publish(actor, body),
);
ep(registryWel41Router, "get", "/guides/:id", [], null, ({ actor, id }) => guides.open(actor, id));
ep(
  registryWel41Router,
  "post",
  "/guides/:id/step",
  [],
  z.object({ n: z.number().int(), done: z.boolean() }),
  ({ actor, id, body }) => guides.tick(actor, id, body.n, body.done),
  200,
);
/* WEL016 */
ep(registryWel41Router, "get", "/escalation/ladder", [], null, async () => escalation.ladder());
ep(
  registryWel41Router,
  "post",
  "/escalation",
  [],
  z.object({ kind: z.string(), id: z.string(), reason: z.string() }),
  ({ actor, body }) => escalation.escalate(actor, body.kind, body.id, body.reason),
);
ep(registryWel41Router, "get", "/escalation/mine", [], null, ({ actor }) => escalation.mine(actor));
ep(
  registryWel41Router,
  "post",
  "/escalation/:id/resolve",
  [],
  z.object({ resolution: z.string() }),
  ({ actor, id, body }) => escalation.resolve(actor, id, body.resolution),
  200,
);
ep(
  registryWel41Router,
  "post",
  "/escalation/auto",
  [],
  null,
  async ({ actor }) => {
    if (!["SUPER_ADMIN", "PRINCIPAL", "COUNSELLOR"].includes(actor.role))
      throw Object.assign(new Error("Not allowed."), { status: 403 });
    return escalation.autoEscalate();
  },
  200,
);
/* WEL017 */
ep(registryWel41Router, "get", "/reminders/kinds", [], null, async () => reminders.kinds());
ep(
  registryWel41Router,
  "post",
  "/reminders",
  [],
  z.object({
    studentUserId: z.string().optional(),
    kind: z.string(),
    title: z.string(),
    message: z.string(),
    dueAt: z.string(),
  }),
  ({ actor, body }) => reminders.schedule(actor, body),
);
ep(registryWel41Router, "get", "/reminders/mine", [], null, ({ actor }) => reminders.mine(actor));
ep(
  registryWel41Router,
  "post",
  "/reminders/:id/cancel",
  [],
  null,
  ({ actor, id }) => reminders.cancel(actor, id),
  200,
);
/* WEL018 */
ep(
  registryWel41Router,
  "post",
  "/satisfaction",
  [],
  z.object({
    kind: z.string(),
    subjectId: z.string(),
    rating: z.number().int(),
    comment: z.string().optional(),
  }),
  ({ actor, body }) => satisfaction.rate(actor, body),
);
ep(registryWel41Router, "get", "/satisfaction/mine", [], null, ({ actor }) =>
  satisfaction.mine(actor),
);
ep(registryWel41Router, "get", "/satisfaction/summary", [], null, ({ actor, q }) =>
  satisfaction.summary(actor, q("days") ? Number(q("days")) : 90),
);
/* WEL019 */
ep(registryWel41Router, "get", "/workload", [], null, async ({ actor, q, res }) => {
  const t = await workload.table(actor, q("days") ? Number(q("days")) : 90);
  await sendTable(res, t, q("format"));
});
/* WEL020 */
ep(registryWel41Router, "get", "/audit-trail", [], null, ({ actor, q }) =>
  trail.search(actor, {
    actorId: q("actorId"),
    action: q("action"),
    entityId: q("entityId"),
    from: d(q("from")),
    to: d(q("to")),
    page: q("page") ? Number(q("page")) : 1,
  }),
);
