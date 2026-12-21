// A40 CAL — mounted at /api/registry-cal40. Thin wrappers over the calendar services (one service per feature). Learner routes work for the signed-in learner only; sync routes are for administrators.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as revision from "../lib/revision-session-service.js";
import * as filter from "../lib/calendar-filter-service.js";
import * as study from "../lib/personal-study-event-service.js";
import * as reminder from "../lib/calendar-reminder-service.js";
import * as deadlines from "../lib/deadline-conflict-service.js";
import * as sources from "../lib/event-source-label-service.js";
import * as syncMonitor from "../lib/calendar-sync-monitor-service.js";
import * as syncErrors from "../lib/event-sync-error-service.js";
export const registryCal40Router = Router();
const csv = (v: string | undefined) =>
  v
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
/* CAL007 */
ep(
  registryCal40Router,
  "post",
  "/revision/mine",
  [],
  z.object({ title: z.string(), startsAt: date, endsAt: date, courseId: z.string().optional() }),
  ({ actor, body }) => revision.bookMine(actor, body),
);
ep(
  registryCal40Router,
  "post",
  "/revision/course",
  [],
  z.object({ courseId: z.string(), title: z.string(), startsAt: date, endsAt: date }),
  ({ actor, body }) => revision.scheduleForCourse(actor, body),
  200,
);
ep(registryCal40Router, "get", "/revision/mine", [], null, ({ actor }) => revision.mine(actor.id));
/* CAL014 */
ep(registryCal40Router, "get", "/agenda", [], null, ({ actor, q }) =>
  filter.filtered(
    actor.id,
    {
      sources: csv(q("sources")),
      kinds: csv(q("kinds")),
      course: q("course"),
      hideDone: q("hideDone") === "true",
    },
    Math.min(Number(q("days") ?? 30) || 30, 120),
  ),
);
/* CAL017 */
ep(
  registryCal40Router,
  "post",
  "/study",
  [],
  z.object({
    title: z.string(),
    startsAt: date,
    endsAt: date,
    courseId: z.string().optional(),
    note: z.string().optional(),
    reminderMinutes: z.number().int().optional(),
  }),
  ({ actor, body }) => study.create(actor.id, body),
);
ep(registryCal40Router, "get", "/study", [], null, ({ actor }) => study.list(actor.id));
ep(
  registryCal40Router,
  "post",
  "/study/remove",
  [],
  z.object({ id: z.string() }),
  ({ actor, body }) => study.remove(actor.id, body.id),
  200,
);
/* CAL018 */
ep(
  registryCal40Router,
  "post",
  "/reminders",
  [],
  z.object({ id: z.string(), minutes: z.number().int().nullable() }),
  ({ actor, body }) => reminder.setReminder(actor.id, body.id, body.minutes),
  200,
);
ep(registryCal40Router, "get", "/reminders", [], null, ({ actor }) => reminder.upcoming(actor.id));
/* CAL019 */
ep(registryCal40Router, "get", "/deadline-conflicts", [], null, ({ actor }) =>
  deadlines.detect(actor.id),
);
ep(
  registryCal40Router,
  "post",
  "/deadline-conflicts/warn",
  [],
  null,
  ({ actor }) => deadlines.warn(actor.id),
  200,
);
/* CAL021 */
ep(registryCal40Router, "get", "/sources", [], null, ({ actor }) => sources.labelled(actor.id));
/* CAL022 */
ep(
  registryCal40Router,
  "post",
  "/sync/runs",
  [],
  z.object({ provider: z.string(), direction: z.string().optional() }),
  ({ actor, body }) => syncMonitor.open(actor, body),
);
ep(
  registryCal40Router,
  "post",
  "/sync/runs/:id/close",
  [],
  z.object({
    itemsSeen: z.number().int(),
    itemsFailed: z.number().int(),
    errorSummary: z.string().optional(),
  }),
  ({ actor, id, body }) => syncMonitor.close(actor, id, body),
  200,
);
ep(registryCal40Router, "get", "/sync/health", [], null, ({ actor }) => syncMonitor.health(actor));
/* CAL023 */
ep(
  registryCal40Router,
  "post",
  "/sync/runs/:id/errors",
  [],
  z.object({ itemRef: z.string(), code: z.string(), message: z.string() }),
  ({ actor, id, body }) => syncErrors.record(actor, id, body),
);
ep(registryCal40Router, "post", "/sync/runs/:id/retry", [], null, ({ actor, id }) =>
  syncErrors.startRetry(actor, id),
);
ep(registryCal40Router, "get", "/sync/errors", [], null, ({ actor }) => syncErrors.open(actor));
ep(
  registryCal40Router,
  "post",
  "/sync/errors/:id/resolve",
  [],
  null,
  ({ actor, id }) => syncErrors.resolve(actor, id),
  200,
);
