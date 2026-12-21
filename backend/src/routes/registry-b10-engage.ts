// B10 — registration slips and event engagement (/api/registry-b10-engage).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as G from "../lib/b10-engage-service.js";

export const registryB10EngageRouter = Router();
const r = registryB10EngageRouter;
const STAFF = [
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ADMISSIONS_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "CAREER_OFFICER",
] as const;
ep(r, "get", "/slip", ["STUDENT"], null, ({ actor }) => G.slipMine(actor));
ep(r, "post", "/slip/issue", ["STUDENT"], null, ({ actor }) => G.slipIssue(actor), 200);
ep(r, "get", "/slip/verify", STAFF, null, ({ q }) => G.slipVerify(q("reference") ?? ""));
ep(r, "get", "/events", ["ALUMNUS", "STUDENT", ...STAFF], null, ({ actor }) => G.events(actor));
ep(
  r,
  "post",
  "/events/:id/rsvp",
  ["ALUMNUS", "STUDENT"],
  z.object({ status: z.string() }),
  ({ actor, id, body }) => G.rsvp(actor, id, body.status),
  200,
);
ep(r, "get", "/engagement", ["ALUMNUS", "STUDENT"], null, ({ actor }) => G.engagement(actor));
ep(r, "get", "/events/:id/attendees", STAFF, null, ({ id }) => G.attendees(id));
