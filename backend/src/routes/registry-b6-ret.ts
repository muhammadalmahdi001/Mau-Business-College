// B6 retention routes: ATT-015 attachment evidence, CNL-012 counselling case closure and retention.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-ret-service.js";

export const registryB6RetRouter = Router();
const r = registryB6RetRouter;
const ATT = [...S.ATT_VIEW];
const CNL = ["COUNSELLOR"];
const BOTH = [...new Set([...S.ATT_VIEW, "COUNSELLOR"])];
ep(r, "get", "/retention/policies", BOTH, null, ({ actor }) => S.policies(actor));
ep(
  r,
  "post",
  "/retention/policies",
  [...S.POLICY_SETTERS],
  z.object({ area: z.string(), months: z.number().int(), basis: z.string().max(1000) }),
  ({ actor, body }) => S.setPolicy(actor, body.area, body.months, body.basis),
  200,
);
ep(r, "get", "/retention/attachment/due", ATT, null, ({ actor }) => S.attachmentDue(actor));
ep(
  r,
  "post",
  "/retention/attachment/propose",
  [...S.ATT_ROLES],
  z.object({ placementIds: z.array(z.string()).max(200), note: z.string().max(2000) }),
  ({ actor, body }) => S.attachmentPropose(actor, body.placementIds, body.note),
);
ep(r, "get", "/retention/counselling/cases", CNL, null, ({ actor }) =>
  S.counsellingClosures(actor),
);
ep(
  r,
  "post",
  "/retention/counselling/cases/:id/close",
  CNL,
  z.object({ category: z.string(), followUpOffered: z.boolean() }),
  ({ actor, id, body }) => S.counsellingClose(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/retention/counselling/cases/:id/hold",
  ["COUNSELLOR", "PRINCIPAL"],
  z.object({ hold: z.boolean() }),
  ({ actor, id, body }) => S.counsellingHold(actor, id, body.hold),
  200,
);
ep(r, "get", "/retention/counselling/due", ["COUNSELLOR", "PRINCIPAL"], null, ({ actor }) =>
  S.counsellingDue(actor),
);
ep(
  r,
  "post",
  "/retention/counselling/propose",
  CNL,
  z.object({ caseIds: z.array(z.string()).max(200), note: z.string().max(2000) }),
  ({ actor, body }) => S.counsellingPropose(actor, body.caseIds, body.note),
);
ep(r, "get", "/retention/proposals", BOTH, null, ({ actor, q }) =>
  S.proposals(actor, q("area") ?? "attachment_evidence"),
);
ep(
  r,
  "post",
  "/retention/proposals/:id/approve",
  ["PRINCIPAL"],
  z.object({}),
  ({ actor, id }) => S.decide(actor, id, true, ""),
  200,
);
ep(
  r,
  "post",
  "/retention/proposals/:id/reject",
  ["PRINCIPAL"],
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => S.decide(actor, id, false, body.note),
  200,
);
ep(
  r,
  "post",
  "/retention/proposals/:id/execute",
  ["ATTACHMENT_OFFICER", "SUPER_ADMIN", "COUNSELLOR"],
  z.object({}),
  ({ actor, id }) => S.execute(actor, id),
  200,
);
