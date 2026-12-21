// B5 ICT desk: SCR-010 command injection review.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b5-scr-service.js";

export const registryB5ScrRouter = Router();
const r = registryB5ScrRouter;
ep(r, "get", "/command-injection/sinks", [...S.READERS], null, ({ actor, q }) =>
  S.list(actor, q("status")),
);
ep(
  r,
  "post",
  "/command-injection/scan",
  [...S.REVIEWERS],
  z.object({}),
  ({ actor }) => S.scan(actor),
  200,
);
ep(
  r,
  "post",
  "/command-injection/sinks/:id/triage",
  [...S.REVIEWERS],
  z.object({ to: z.string(), rationale: z.string().max(3000) }),
  ({ actor, id, body }) => S.triage(actor, id, body.to, body.rationale),
  200,
);
