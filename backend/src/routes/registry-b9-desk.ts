// B9 — service requests, staff notices, development needs, career desk.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as R from "../lib/b9-request-service.js";
import * as S from "../lib/b9-staff-service.js";
import * as C from "../lib/b9-career-service.js";
import { staffPicker } from "../lib/b9-common.js";

export const registryB9DeskRouter = Router();
const r = registryB9DeskRouter;
const note = z.object({ note: z.string().default("") });

// requests
ep(r, "get", "/requests/catalogue", [], null, ({ actor }) => R.catalogue(actor));
ep(r, "get", "/requests/mine", [], null, ({ actor }) => R.myRequests(actor));
ep(r, "get", "/requests/queue", [], null, ({ actor, q }) =>
  R.queue(actor, { status: q("status"), kind: q("kind") }),
);
ep(r, "get", "/requests/summary", [], null, ({ actor }) => R.summary(actor));
ep(
  r,
  "post",
  "/requests",
  [],
  z.object({ kind: z.string(), details: z.record(z.unknown()) }),
  ({ actor, body }) => R.createRequest(actor, body),
);
ep(r, "get", "/requests/:id", [], null, ({ actor, id }) => R.requestDetail(actor, id));
ep(r, "post", "/requests/:id/take", [], null, ({ actor, id }) => R.take(actor, id), 200);
ep(
  r,
  "post",
  "/requests/:id/ask",
  [],
  note,
  ({ actor, id, body }) => R.ask(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/requests/:id/respond",
  [],
  note,
  ({ actor, id, body }) => R.respond(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/requests/:id/cancel",
  [],
  note,
  ({ actor, id, body }) => R.cancel(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/requests/:id/decide",
  [],
  z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().default("") }),
  ({ actor, id, body }) => R.decide(actor, id, body.decision, body.note),
  200,
);
ep(
  r,
  "post",
  "/requests/:id/complete",
  [],
  note,
  ({ actor, id, body }) => R.complete(actor, id, body.note),
  200,
);

// staff picker
ep(r, "get", "/people", [], null, ({ actor, q }) =>
  actor.role === "STUDENT" ? [] : staffPicker(q("q") ?? ""),
);

// notices
ep(r, "get", "/notices", [], null, ({ actor }) => S.myNotices(actor));
ep(
  r,
  "post",
  "/notices",
  [],
  z.object({
    title: z.string(),
    body: z.string(),
    audience: z.string(),
    department: z.string().optional(),
    role: z.string().optional(),
    pinned: z.boolean().optional(),
    expiresAt: z.string().nullable().optional(),
  }),
  ({ actor, body }) => S.postNotice(actor, body).then((id) => ({ id })),
);
ep(r, "post", "/notices/:id/read", [], null, ({ actor, id }) => S.markRead(actor, id), 200);
ep(r, "get", "/notices/:id/reach", [], null, ({ actor, id }) => S.noticeReach(actor, id));

// needs
ep(r, "get", "/needs", [], null, ({ actor, q }) => S.listNeeds(actor, { status: q("status") }));
ep(r, "get", "/needs/summary", [], null, ({ actor }) => S.needSummary(actor));
ep(
  r,
  "post",
  "/needs",
  [],
  z.object({
    staffUserId: z.string(),
    theme: z.string(),
    detail: z.string(),
    priority: z.string().optional(),
    dueDate: z.string().nullable().optional(),
  }),
  ({ actor, body }) => S.raiseNeed(actor, body).then((id) => ({ id })),
);
ep(
  r,
  "post",
  "/needs/:id/move",
  [],
  z.object({ to: z.string(), note: z.string().default("") }),
  ({ actor, id, body }) => S.moveNeed(actor, id, body.to, body.note),
  200,
);

// career
ep(r, "get", "/career/events", [], null, ({ actor }) => C.listEvents(actor));
ep(
  r,
  "post",
  "/career/events",
  [],
  z.object({
    title: z.string(),
    kind: z.string(),
    venue: z.string(),
    startsAt: z.string(),
    capacity: z.number().nullable().optional(),
    description: z.string().optional(),
  }),
  ({ actor, body }) => C.createEvent(actor, body).then((id) => ({ id })),
);
ep(r, "post", "/career/events/:id/rsvp", [], null, ({ actor, id }) => C.rsvp(actor, id));
ep(
  r,
  "post",
  "/career/events/:id/unrsvp",
  [],
  null,
  ({ actor, id }) => C.cancelRsvp(actor, id),
  200,
);
ep(r, "get", "/career/events/:id/roster", [], null, ({ actor, id }) => C.roster(actor, id));
ep(
  r,
  "post",
  "/career/events/:id/attendance",
  [],
  z.object({ attendedIds: z.array(z.string()) }),
  ({ actor, id, body }) => C.markAttendance(actor, id, body.attendedIds),
  200,
);
ep(
  r,
  "post",
  "/career/events/:id/cancel",
  [],
  null,
  ({ actor, id }) => C.cancelEvent(actor, id),
  200,
);
ep(r, "get", "/career/outcomes", [], null, ({ actor, q }) =>
  C.listOutcomes(actor, { verified: q("verified") }),
);
ep(
  r,
  "post",
  "/career/outcomes",
  [],
  z.object({
    personId: z.string().optional(),
    outcome: z.string(),
    employer: z.string().optional(),
    jobTitle: z.string().optional(),
    startedOn: z.string().nullable().optional(),
  }),
  ({ actor, body }) =>
    C.recordOutcome(actor, { ...body, personId: body.personId ?? actor.id }).then((id) => ({ id })),
);
ep(
  r,
  "post",
  "/career/outcomes/:id/verify",
  [],
  null,
  ({ actor, id }) => C.verifyOutcome(actor, id),
  200,
);
ep(r, "get", "/career/statistics", [], null, ({ actor }) => C.statistics(actor));
