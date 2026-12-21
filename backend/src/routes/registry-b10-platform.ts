// B10 — platform assurance routes (/api/registry-b10-platform).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as G from "../lib/b10-platform-service.js";

export const registryB10PlatformRouter = Router();
const r = registryB10PlatformRouter;
ep(r, "get", "/controls", G.VIEW, null, () => G.controls());
ep(r, "get", "/conflicts", G.VIEW, null, () => G.conflicts());
ep(r, "get", "/alert-rules", G.VIEW, null, () => G.rules());
ep(
  r,
  "post",
  "/alert-rules",
  G.MANAGE,
  z.object({ name: z.string(), actionPrefix: z.string(), notifyRoles: z.array(z.string()) }),
  ({ actor, body }) => G.addRule(actor, body),
);
ep(
  r,
  "post",
  "/alert-rules/:id/toggle",
  G.MANAGE,
  z.object({ active: z.boolean() }),
  ({ actor, id, body }) => G.toggleRule(actor, id, body.active),
  200,
);
ep(r, "post", "/alert-rules/sweep", G.MANAGE, null, ({ actor }) => G.sweep(actor), 200);
ep(r, "get", "/alert-events", G.VIEW, null, () => G.events());
ep(r, "get", "/drift", G.VIEW, null, () => G.drift());
ep(r, "post", "/drift/baseline", G.MANAGE, z.object({ note: z.string() }), ({ actor, body }) =>
  G.proposeBaseline(actor, body.note),
);
ep(
  r,
  "post",
  "/drift/baseline/:id/approve",
  G.MANAGE,
  null,
  ({ actor, id }) => G.approveBaseline(actor, id),
  200,
);
ep(
  r,
  "get",
  "/freshness",
  [...G.VIEW, "REGISTRAR", "FINANCE_OFFICER", "EXAMINATION_OFFICER"],
  null,
  () => G.freshness(),
);
