// B10 — registry change control. Routes: /catalogue, /students, /requests, /requests/:id/decide, /versions/:studentId, /reconciliation
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as G from "../lib/b10-registry-service.js";

export const registryB10RegRouter = Router();
const r = registryB10RegRouter;
ep(r, "get", "/catalogue", G.VIEWERS, null, () => G.catalogue());
ep(r, "get", "/students", G.VIEWERS, null, () => G.students());
ep(r, "get", "/requests", G.VIEWERS, null, ({ q }) => G.list(q("status")));
ep(
  r,
  "post",
  "/requests",
  G.MAKERS,
  z.object({
    studentId: z.string(),
    type: z.string(),
    reasonCode: z.string(),
    reasonNote: z.string().optional(),
    detail: z.string(),
    effectiveDate: z.string(),
    field: z.string().optional(),
    newValue: z.string().optional(),
  }),
  ({ actor, body }) => G.request(actor, body),
);
ep(
  r,
  "post",
  "/requests/:id/decide",
  G.CHECKERS,
  z.object({ approve: z.boolean(), note: z.string().default("") }),
  ({ actor, id, body }) => G.decide(actor, id, body.approve, body.note),
  200,
);
ep(r, "get", "/versions/:studentId", G.VIEWERS, null, ({ id, req }) =>
  G.versions(String(req.params.studentId)),
);
ep(r, "get", "/reconciliation", G.VIEWERS, null, () => G.reconcile());
ep(
  r,
  "post",
  "/reconciliation/resolve",
  G.CHECKERS,
  z.object({ key: z.string(), resolution: z.string(), note: z.string().default("") }),
  ({ actor, body }) => G.resolve(actor, body.key, body.resolution, body.note),
  200,
);
