// B7 attachment routes: ATT-003 employer verification, ATT-010 feedback chasing, ATT-011/012 follow-up tracker, ATT-014 assessment coordination.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as V from "../lib/b7-env-service.js";
import * as F from "../lib/b7-vfu-service.js";
import * as A from "../lib/b7-aac-service.js";
import * as B from "../lib/b7-efb-service.js";
import * as X from "../lib/b7-vxp-service.js";

export const registryB7AttRouter = Router();
const r = registryB7AttRouter;
const empty = z.object({});

// ---- ATT-003 employer verification
ep(r, "get", "/employer-verification", [...V.READ], null, ({ actor, q }) =>
  V.board(actor, q("q"), q("standing")),
);
ep(r, "get", "/employer-verification/readiness", [...V.READ], null, ({ actor }) =>
  V.readiness(actor),
);
ep(r, "get", "/employer-verification/employers/:id/contacts", [...V.READ], null, ({ actor, id }) =>
  V.contacts(actor, id),
);
ep(
  r,
  "post",
  "/employer-verification/employers/:id/contacts",
  [...V.WORK],
  z.object({
    channel: z.string(),
    spokeTo: z.string().max(120),
    spokeToRole: z.string().max(120),
    summary: z.string().max(1000),
    contactedAt: z.coerce.date(),
    independent: z.boolean(),
  }),
  ({ actor, id, body }) => V.logContact(actor, id, body),
);
ep(
  r,
  "post",
  "/employer-verification/employers/:id/checks/:check",
  [...V.WORK],
  z.object({
    ok: z.boolean(),
    note: z.string().max(800),
    insuranceUntil: z.coerce.date().nullish(),
  }),
  ({ actor, id, req, body }) =>
    V.recordCheck(actor, id, String(req.params.check), body, body.insuranceUntil),
  200,
);
ep(
  r,
  "post",
  "/employer-verification/employers/:id/decide",
  [...V.DECIDE],
  z.object({
    decision: z.enum(["verify", "reject"]),
    note: z.string().max(800).default(""),
    maxStudents: z.number().int().optional(),
  }),
  ({ actor, id, body }) => V.decide(actor, id, body.decision, body.note, body.maxStudents),
  200,
);
ep(
  r,
  "post",
  "/employer-verification/sweep",
  [...V.WORK],
  empty,
  ({ actor }) => V.sweep(actor),
  200,
);

// ---- ATT-011/012 follow-ups
const FU = [...F.READ];
ep(r, "get", "/follow-ups", FU, null, ({ actor, q }) =>
  F.board(actor, q("mine") === "1", q("status")),
);
ep(r, "get", "/follow-ups/staff", FU, null, ({ actor }) => F.staff(actor));
ep(r, "post", "/follow-ups/import", [...F.WORK], empty, ({ actor }) => F.importOpen(actor), 200);
ep(r, "post", "/follow-ups/escalate", [...F.WORK], empty, ({ actor }) => F.escalate(actor), 200);
ep(
  r,
  "post",
  "/follow-ups",
  [...F.WORK],
  z.object({
    placementId: z.string(),
    action: z.string().max(400),
    dueAt: z.coerce.date(),
    ownerId: z.string().optional(),
  }),
  ({ actor, body }) => F.add(actor, body),
);
ep(
  r,
  "post",
  "/follow-ups/:id/finish",
  FU,
  z.object({ kind: z.enum(["done", "waived"]), note: z.string().max(600) }),
  ({ actor, id, body }) => F.finish(actor, id, body.kind, body.note),
  200,
);
ep(
  r,
  "post",
  "/follow-ups/:id/reassign",
  [...F.WORK],
  z.object({ ownerId: z.string() }),
  ({ actor, id, body }) => F.reassign(actor, id, body.ownerId),
  200,
);

// ---- ATT-014 assessment coordination
ep(r, "get", "/assessments", [...A.WORK], null, ({ actor, q }) => A.board(actor, q("status")));
ep(r, "get", "/assessments/placements", [...A.WORK], null, ({ actor }) => A.placements(actor));
ep(
  r,
  "post",
  "/assessments",
  [...A.WORK],
  z.object({
    placementId: z.string(),
    kind: z.string(),
    at: z.coerce.date(),
    mode: z.string(),
    durationMin: z.number().int(),
    assessorUserId: z.string().optional(),
  }),
  ({ actor, body }) => A.schedule(actor, body),
);
ep(
  r,
  "post",
  "/assessments/sweep-missed",
  [...A.OFFICE],
  empty,
  ({ actor }) => A.markMissed(actor),
  200,
);
ep(
  r,
  "post",
  "/assessments/:id/reschedule",
  [...A.WORK],
  z.object({ at: z.coerce.date(), reason: z.string().max(400) }),
  ({ actor, id, body }) => A.reschedule(actor, id, body.at, body.reason),
  200,
);
ep(
  r,
  "post",
  "/assessments/:id/confirm",
  [...A.WORK],
  empty,
  ({ actor, id }) => A.confirm(actor, id),
  200,
);
ep(
  r,
  "post",
  "/assessments/:id/cancel",
  [...A.WORK],
  z.object({ reason: z.string().max(400) }),
  ({ actor, id, body }) => A.cancel(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/assessments/:id/record",
  [...A.WORK],
  z.object({ outcome: z.string(), score: z.number().nullable(), note: z.string().max(1500) }),
  ({ actor, id, body }) => A.record(actor, id, body),
  200,
);

// ---- ATT-010 feedback chasing
ep(r, "get", "/feedback-chase", [...B.WORK], null, ({ actor }) => B.board(actor));
ep(r, "get", "/feedback-chase/summary", [...B.WORK], null, ({ actor }) => B.summary(actor));
ep(
  r,
  "post",
  "/feedback-chase/remind-all",
  [...B.WORK],
  empty,
  ({ actor }) => B.remindAll(actor),
  200,
);
ep(
  r,
  "post",
  "/feedback-chase/remind",
  [...B.WORK],
  z.object({ placementId: z.string(), stage: z.enum(["mid", "final"]) }),
  ({ actor, body }) => B.remind(actor, body.placementId, body.stage),
  200,
);

// ---- ATT-003 expiry watch
ep(r, "get", "/expiry-watch", [...X.READ], null, ({ actor }) => X.watch(actor));
ep(
  r,
  "post",
  "/expiry-watch/notify",
  [...X.WORK],
  empty,
  ({ actor }) => X.notifyOfficers(actor),
  200,
);
