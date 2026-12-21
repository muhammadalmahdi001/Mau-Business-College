// B10 — department and programme desks. Routes: /dept/*, /prog/*, /assignments.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b10-scope-service.js";

export const registryB10ScopeRouter = Router();
const r = registryB10ScopeRouter;
const HEAD = ["DEPARTMENT_HEAD", ...S.OFFICE_ROLES];
const COORD = ["PROGRAMME_COORDINATOR", ...S.OFFICE_ROLES];
const dept = (a: { id: string; role: string }, q: (k: string) => string | undefined) =>
  S.departmentScope(a, q("department"));
const prog = (a: { id: string; role: string }, q: (k: string) => string | undefined) =>
  S.programmeScope(a, q("programmeId"));

ep(r, "get", "/dept/departments", HEAD, null, ({ actor }) => S.departmentChoice(actor));
ep(r, "get", "/dept/delivery", HEAD, null, async ({ actor, q }) =>
  S.delivery(await dept(actor, q)),
);
ep(r, "get", "/dept/clashes", HEAD, null, async ({ actor, q }) => S.clashes(await dept(actor, q)));
ep(r, "get", "/dept/assessments", HEAD, null, async ({ actor, q }) =>
  S.completion(await dept(actor, q)),
);
ep(r, "get", "/dept/findings", HEAD, null, async ({ actor, q }) =>
  S.findings(await dept(actor, q)),
);
ep(r, "get", "/dept/corrective", HEAD, null, async ({ actor, q }) =>
  S.corrective(await dept(actor, q)),
);
ep(
  r,
  "post",
  "/dept/corrective/:id/followup",
  HEAD,
  z.object({ note: z.string() }),
  async ({ actor, q, id, body }) => S.addFollowup(actor, await dept(actor, q), id, body.note),
);
ep(r, "get", "/dept/export/:dataset", HEAD, null, async ({ actor, q, req }) =>
  S.exportCsv(actor, await dept(actor, q), String(req.params.dataset)),
);
ep(r, "get", "/dept/export-log", HEAD, null, async ({ actor, q }) =>
  S.exportLog(await dept(actor, q)),
);

ep(r, "get", "/prog/mine", COORD, null, ({ actor }) => S.myProgrammes(actor));
ep(r, "get", "/prog/attendance", COORD, null, async ({ actor, q }) =>
  S.attendance(await prog(actor, q)),
);
ep(r, "get", "/prog/referrals", COORD, null, async ({ actor, q }) =>
  S.referrals(await prog(actor, q)),
);
ep(r, "get", "/prog/assessments", COORD, null, async ({ actor, q }) =>
  S.completion(await prog(actor, q)),
);
ep(r, "get", "/prog/clashes", COORD, null, async ({ actor, q }) => S.clashes(await prog(actor, q)));
ep(r, "get", "/prog/attachments", COORD, null, async ({ actor, q }) =>
  S.attachments(await prog(actor, q)),
);
ep(
  r,
  "post",
  "/prog/attachments/:id/visit",
  COORD,
  z.object({
    visitedOn: z.string(),
    kind: z.string(),
    outcome: z.string(),
    note: z.string().optional(),
  }),
  async ({ actor, q, id, body }) => S.logVisit(actor, await prog(actor, q), id, body),
);

ep(r, "get", "/assignments", S.OFFICE_ROLES, null, () => S.assignments());
ep(r, "get", "/assignments/coordinators", S.OFFICE_ROLES, null, () => S.coordinatorPicker());
ep(
  r,
  "post",
  "/assignments",
  S.OFFICE_ROLES,
  z.object({ userId: z.string(), programmeId: z.string() }),
  ({ actor, body }) => S.assign(actor, body.userId, body.programmeId),
);
ep(
  r,
  "post",
  "/assignments/:id/remove",
  S.OFFICE_ROLES,
  null,
  ({ actor, id }) => S.unassign(actor, id),
  200,
);
