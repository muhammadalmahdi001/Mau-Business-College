// B10 — trainer desk. Routes: /qualification, /tasks, /students, /students/:id/open, /access-history, /placements, /placements/:id/visit
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as T from "../lib/b10-trainer-service.js";

export const registryB10TrainerRouter = Router();
const r = registryB10TrainerRouter;
const TR = ["TRAINER"];
ep(r, "get", "/qualification", TR, null, ({ actor }) => T.qualification(actor));
ep(r, "get", "/tasks", TR, null, ({ actor }) => T.tasks(actor));
ep(r, "get", "/students", TR, null, ({ actor }) => T.myStudents(actor));
ep(
  r,
  "post",
  "/students/:id/open",
  TR,
  z.object({ purpose: z.string() }),
  ({ actor, id, body }) => T.openRecord(actor, id, body.purpose),
  200,
);
ep(r, "get", "/access-history", TR, null, ({ actor }) => T.accessHistory(actor));
ep(r, "get", "/placements", TR, null, ({ actor }) => T.placements(actor));
ep(
  r,
  "post",
  "/placements/:id/visit",
  TR,
  z.object({
    visitedOn: z.string(),
    kind: z.string(),
    outcome: z.string(),
    note: z.string().optional(),
  }),
  ({ actor, id, body }) => T.logVisit(actor, id, body),
);
