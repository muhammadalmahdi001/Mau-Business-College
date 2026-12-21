// B6 messaging routes: ALU-006 alumni broadcasts and inbox, EMP-009 employer conversations.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-msg-service.js";

export const registryB6MsgRouter = Router();
const r = registryB6MsgRouter;
const VIEW = [...S.VIEWERS];
const SEND = [...S.SENDERS];
const APPR = [...S.APPROVERS];
const DESK = [...S.COLLEGE_DESK];
const seg = z.object({
  graduationYears: z.array(z.number().int()).max(40).optional(),
  programmeIds: z.array(z.string()).max(100).optional(),
  sectors: z.array(z.string()).max(40).optional(),
});
ep(r, "get", "/comms/options", VIEW, null, ({ actor }) => S.options(actor));
ep(
  r,
  "post",
  "/comms/preview",
  VIEW,
  z.object({ audience: z.string(), purpose: z.string(), segment: seg }),
  ({ actor, body }) => S.preview(actor, body.audience, body.purpose, body.segment),
  200,
);
ep(r, "get", "/broadcasts", VIEW, null, ({ actor, q }) => S.list(actor, q("audience")));
ep(r, "get", "/broadcasts/:id", VIEW, null, ({ actor, id }) => S.detail(actor, id));
ep(
  r,
  "post",
  "/broadcasts",
  SEND,
  z.object({
    audience: z.string(),
    purpose: z.string(),
    subject: z.string().max(200),
    body: z.string().max(6000),
    segment: seg,
  }),
  ({ actor, body }) => S.create(actor, body),
);
ep(
  r,
  "put",
  "/broadcasts/:id",
  SEND,
  z.object({ subject: z.string().max(200), body: z.string().max(6000), segment: seg }),
  ({ actor, id, body }) => S.edit(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/broadcasts/:id/submit",
  SEND,
  z.object({}),
  ({ actor, id }) => S.submit(actor, id),
  200,
);
ep(
  r,
  "post",
  "/broadcasts/:id/approve",
  APPR,
  z.object({}),
  ({ actor, id }) => S.decide(actor, id, true, ""),
  200,
);
ep(
  r,
  "post",
  "/broadcasts/:id/return",
  APPR,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => S.decide(actor, id, false, body.note),
  200,
);
ep(
  r,
  "post",
  "/broadcasts/:id/cancel",
  SEND,
  z.object({}),
  ({ actor, id }) => S.cancel(actor, id),
  200,
);
ep(
  r,
  "post",
  "/broadcasts/:id/send",
  SEND,
  z.object({}),
  ({ actor, id }) => S.send(actor, id),
  200,
);
ep(r, "get", "/inbox", ["ALUMNUS", "EMPLOYER"], null, ({ actor }) => S.inbox(actor));
ep(
  r,
  "post",
  "/inbox/:id/read",
  ["ALUMNUS", "EMPLOYER"],
  z.object({}),
  ({ actor, id }) => S.markRead(actor, id),
  200,
);
ep(r, "get", "/college/threads", VIEW, null, ({ actor, q }) =>
  S.collegeThreads(actor, q("status")),
);
ep(r, "get", "/college/employer-choices", DESK, null, ({ actor }) => S.employerChoices(actor));
ep(r, "get", "/college/threads/:id", VIEW, null, ({ actor, id }) => S.collegeThread(actor, id));
ep(
  r,
  "post",
  "/college/threads",
  DESK,
  z.object({
    employerId: z.string(),
    placementId: z.string().nullish(),
    subject: z.string().max(200),
    body: z.string().max(4000),
  }),
  ({ actor, body }) => S.startCollegeThread(actor, body),
);
ep(
  r,
  "post",
  "/college/threads/:id/messages",
  DESK,
  z.object({ body: z.string().max(4500) }),
  ({ actor, id, body }) => S.collegePost(actor, id, body.body),
  200,
);
ep(
  r,
  "post",
  "/college/threads/:id/close",
  DESK,
  z.object({}),
  ({ actor, id }) => S.collegeClose(actor, id),
  200,
);
ep(r, "get", "/employer/threads", ["EMPLOYER"], null, ({ actor }) => S.employerThreads(actor));
ep(r, "get", "/employer/threads/:id", ["EMPLOYER"], null, ({ actor, id }) =>
  S.employerThread(actor, id),
);
ep(
  r,
  "post",
  "/employer/threads",
  ["EMPLOYER"],
  z.object({
    subject: z.string().max(200),
    body: z.string().max(4000),
    placementId: z.string().nullish(),
  }),
  ({ actor, body }) => S.employerStart(actor, body),
);
ep(
  r,
  "post",
  "/employer/threads/:id/messages",
  ["EMPLOYER"],
  z.object({ body: z.string().max(4500) }),
  ({ actor, id, body }) => S.employerPost(actor, id, body.body),
  200,
);
