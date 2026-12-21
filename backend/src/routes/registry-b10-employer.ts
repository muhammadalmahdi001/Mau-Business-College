// B10 — employer desk. Routes: /org, /supervisors, /trainees, /logbook/:id/sign-off, /competencies/:id/verify, /placements/:id/verify
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as E from "../lib/b10-employer-service.js";

export const registryB10EmployerRouter = Router();
const r = registryB10EmployerRouter;
const EMP = ["EMPLOYER"];
const str = z.string().default("");

ep(r, "get", "/org", EMP, null, ({ actor }) => E.getOrg(actor));
ep(
  r,
  "post",
  "/org",
  EMP,
  z.object({
    name: z.string(),
    sector: str,
    location: str,
    contactEmail: z.string(),
    registrationNo: str,
    website: str,
    contactName: str,
    contactPhone: str,
    address: str,
    about: str,
  }),
  ({ actor, body }) => E.saveOrg(actor, body),
  200,
);
ep(r, "get", "/supervisors", EMP, null, ({ actor }) => E.supervisors(actor));
ep(
  r,
  "post",
  "/supervisors",
  EMP,
  z.object({ name: z.string(), email: z.string(), phone: str, jobTitle: str }),
  ({ actor, body }) => E.addSupervisor(actor, body),
);
ep(
  r,
  "post",
  "/supervisors/:id/retire",
  EMP,
  null,
  ({ actor, id }) => E.retireSupervisor(actor, id),
  200,
);
ep(
  r,
  "post",
  "/placements/:id/supervisor",
  EMP,
  z.object({ supervisorId: z.string() }),
  ({ actor, id, body }) => E.assignSupervisor(actor, id, body.supervisorId),
  200,
);
ep(r, "get", "/trainees", EMP, null, ({ actor }) => E.trainees(actor));
ep(r, "post", "/logbook/:id/sign-off", EMP, null, ({ actor, id }) => E.signOff(actor, id), 200);
ep(
  r,
  "post",
  "/competencies/:id/verify",
  EMP,
  null,
  ({ actor, id }) => E.verifyCompetency(actor, id),
  200,
);
ep(
  r,
  "post",
  "/placements/:id/verify",
  EMP,
  z.object({
    outcome: z.string(),
    startConfirmed: z.boolean(),
    endConfirmed: z.boolean(),
    comment: z.string().optional(),
  }),
  ({ actor, id, body }) => E.verifyAttachment(actor, id, body),
  200,
);
