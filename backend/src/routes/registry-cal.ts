// A34 CAL001,004,006,008,010,011,012,013,015,016,020,025 — mounted at /api/registry-cal; the public subscription feed is /api/calendar-feed/:token.ics.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, sendError, OFFICE, OVERSIGHT } from "./a33-route-kit.js";
import { calendarView } from "../lib/learning-calendar-service.js";
import { quizDeadlines } from "../lib/quiz-deadline-display-service.js";
import { liveClassEvents } from "../lib/live-class-event-display-service.js";
import { sweepAssessmentReminders } from "../lib/assessment-event-reminder-service.js";
import { createEvent, myEvents, updateSeries } from "../lib/recurring-event-service.js";
import { cancelEvent, cancellationHistory } from "../lib/event-cancellation-service.js";
import { rescheduleEvent } from "../lib/event-rescheduling-service.js";
import {
  createFeed,
  myFeeds,
  renderFeed,
  revokeFeed,
} from "../lib/calendar-subscription-service.js";
import { getCalendarPref, saveCalendarPref } from "../lib/timezone-display-service.js";
import { masterTimetable, trainerLoad } from "../lib/master-timetable-service.js";
import {
  mySharing,
  revokeShare,
  shareCalendar,
  viewCalendarOf,
} from "../lib/calendar-permission-service.js";

export const registryCalRouter = Router();
export const calendarFeedRouter = Router();
const ANY: readonly string[] = [];
const ev = z.object({
  title: z.string().max(120),
  startsAt: date,
  endsAt: date,
  allDay: z.boolean().nullish(),
  timezone: z.string().nullish(),
  recurrence: z.enum(["none", "daily", "weekly", "monthly"]).nullish(),
  interval: z.number().int().nullish(),
  until: date.nullish(),
  count: z.number().int().nullish(),
  attendeeUserIds: z.array(z.string()).max(20).nullish(),
  location: z.string().max(200).nullish(),
  notes: z.string().max(1000).nullish(),
});
// CAL001 / CAL016
ep(registryCalRouter, "get", "/calendar", ANY, null, ({ actor, q }) =>
  calendarView(
    actor.id,
    actor.role,
    q("from") ? new Date(q("from")!) : new Date(),
    Number(q("days") ?? 30),
  ),
);
ep(registryCalRouter, "get", "/preferences", ANY, null, ({ actor }) => getCalendarPref(actor.id));
ep(
  registryCalRouter,
  "put",
  "/preferences",
  ANY,
  z.object({ timezone: z.string().nullish(), weekStartsOn: z.number().int().nullish() }),
  ({ body, actor }) =>
    saveCalendarPref(actor.id, {
      timezone: body.timezone ?? undefined,
      weekStartsOn: body.weekStartsOn ?? undefined,
    }),
  200,
);
// CAL004 / CAL006 / CAL010
ep(registryCalRouter, "get", "/quiz-deadlines", ["STUDENT"], null, ({ actor }) =>
  quizDeadlines(actor.id),
);
ep(registryCalRouter, "get", "/live-classes", ANY, null, async ({ actor, q }) => {
  const from = q("from") ? new Date(q("from")!) : new Date();
  return liveClassEvents(
    actor.id,
    actor.role,
    from,
    new Date(from.getTime() + Number(q("days") ?? 14) * 86_400_000),
  );
});
ep(
  registryCalRouter,
  "post",
  "/assessment-reminders/sweep",
  [...OFFICE, "EXAMINATION_OFFICER"],
  null,
  () => sweepAssessmentReminders(),
  200,
);
// CAL011 / CAL012 / CAL013
ep(registryCalRouter, "post", "/events", ANY, ev, ({ body, actor }) =>
  createEvent(actor.id, {
    ...body,
    allDay: !!body.allDay,
    timezone: body.timezone ?? undefined,
    recurrence: body.recurrence ?? "none",
    interval: body.interval ?? 1,
    until: body.until ?? null,
    count: body.count ?? null,
    attendeeUserIds: body.attendeeUserIds ?? [],
    location: body.location ?? null,
    notes: body.notes ?? null,
  }),
);
ep(registryCalRouter, "get", "/events", ANY, null, ({ actor }) => myEvents(actor.id));
ep(
  registryCalRouter,
  "put",
  "/events/:id",
  ANY,
  z.object({
    title: z.string().max(120).nullish(),
    location: z.string().max(200).nullish(),
    notes: z.string().max(1000).nullish(),
    until: date.nullish(),
    count: z.number().int().nullish(),
    interval: z.number().int().nullish(),
  }),
  ({ id, body, actor }) =>
    updateSeries(actor.id, id, {
      title: body.title ?? undefined,
      location: body.location,
      notes: body.notes,
      until: body.until,
      count: body.count,
      interval: body.interval ?? undefined,
    }),
  200,
);
ep(
  registryCalRouter,
  "post",
  "/events/:id/cancel",
  ANY,
  z.object({ occurrenceStart: date.nullish(), reason: z.string().max(300).nullish() }),
  ({ id, body, actor }) =>
    cancelEvent(actor.id, id, {
      occurrenceStart: body.occurrenceStart ?? null,
      reason: body.reason ?? null,
    }),
  200,
);
ep(registryCalRouter, "get", "/events/cancellations", ANY, null, ({ actor }) =>
  cancellationHistory(actor.id),
);
ep(
  registryCalRouter,
  "post",
  "/events/:id/reschedule",
  ANY,
  z.object({ occurrenceStart: date.nullish(), newStartsAt: date, newEndsAt: date }),
  ({ id, body, actor }) =>
    rescheduleEvent(actor.id, id, {
      occurrenceStart: body.occurrenceStart ?? null,
      newStartsAt: body.newStartsAt,
      newEndsAt: body.newEndsAt,
    }),
  200,
);
// CAL015
ep(
  registryCalRouter,
  "post",
  "/feeds",
  ANY,
  z.object({
    label: z.string().max(60).nullish(),
    scope: z.enum(["all", "deadlines", "classes"]).nullish(),
  }),
  ({ body, actor }) =>
    createFeed(actor.id, { label: body.label ?? null, scope: body.scope ?? "all" }),
);
ep(registryCalRouter, "get", "/feeds", ANY, null, ({ actor }) => myFeeds(actor.id));
ep(
  registryCalRouter,
  "post",
  "/feeds/:id/revoke",
  ANY,
  null,
  ({ id, actor }) => revokeFeed(actor.id, id),
  200,
);
calendarFeedRouter.get("/:token.ics", async (req, res) => {
  try {
    const ics = await renderFeed(req.params.token);
    if (!ics) return res.status(404).type("text/plain").send("Not found");
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(ics);
  } catch (e) {
    sendError(res, e);
  }
});
// CAL020 / CAL025
ep(
  registryCalRouter,
  "get",
  "/master-timetable",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR"],
  null,
  ({ actor, q }) =>
    masterTimetable(actor, { programmeId: q("programmeId"), trainerUserId: q("trainerUserId") }),
);
ep(
  registryCalRouter,
  "get",
  "/master-timetable/trainer-load",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR"],
  null,
  ({ actor }) => trainerLoad(actor),
);
ep(
  registryCalRouter,
  "post",
  "/sharing",
  ANY,
  z.object({
    viewerUserId: z.string(),
    level: z.enum(["busy", "full"]),
    expiresAt: date.nullish(),
  }),
  ({ body, actor }) => shareCalendar(actor.id, { ...body, expiresAt: body.expiresAt ?? null }),
);
ep(registryCalRouter, "get", "/sharing", ANY, null, ({ actor }) => mySharing(actor.id));
ep(
  registryCalRouter,
  "post",
  "/sharing/:id/revoke",
  ANY,
  null,
  ({ id, actor }) => revokeShare(actor.id, id),
  200,
);
ep(registryCalRouter, "get", "/people/:id/calendar", ANY, null, ({ id, actor, q }) =>
  viewCalendarOf(
    actor.id,
    actor.role,
    id,
    q("from") ? new Date(q("from")!) : new Date(),
    Number(q("days") ?? 14),
  ),
);
