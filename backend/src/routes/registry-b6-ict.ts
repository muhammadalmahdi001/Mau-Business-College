// B6 ICT routes: domain TLS checks (ICT-012), patch tracker (ICT-017), secret rotation (ICT-021), inactive accounts (IAM-030), compromised-account response (IAM-032).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as T from "../lib/b6-tls-service.js";
import * as P from "../lib/b6-pat-service.js";
import * as S from "../lib/b6-sec-service.js";
import * as I from "../lib/b6-ina-service.js";
import * as C from "../lib/b6-cmp-service.js";

export const registryB6IctRouter = Router();
const r = registryB6IctRouter;
const READ = [...T.ICT_READ];
const WORK = [...T.ICT_WORK];
// domains
ep(r, "get", "/domains", READ, null, ({ actor }) => T.board(actor));
ep(
  r,
  "post",
  "/domains",
  WORK,
  z.object({
    host: z.string().max(253),
    port: z.number().int().optional(),
    purpose: z.string().max(300),
    warnDays: z.number().int().optional(),
  }),
  ({ actor, body }) => T.addDomain(actor, body),
);
ep(r, "post", "/domains/check-all", WORK, z.object({}), ({ actor }) => T.checkAll(actor), 200);
ep(
  r,
  "post",
  "/domains/:id/check",
  WORK,
  z.object({}),
  ({ actor, id }) => T.checkOne(actor, id),
  200,
);
ep(
  r,
  "post",
  "/domains/:id/retire",
  WORK,
  z.object({ reason: z.string().max(500) }),
  ({ actor, id, body }) => T.removeDomain(actor, id, body.reason),
  200,
);
// patches
ep(r, "get", "/patches", READ, null, ({ actor, q }) => P.board(actor, q("status")));
ep(
  r,
  "post",
  "/patches",
  WORK,
  z.object({
    component: z.string().max(200),
    kind: z.string(),
    installed: z.string().max(80),
    fixedIn: z.string().max(80).nullish(),
    severity: z.string(),
    advisory: z.string().max(400).nullish(),
  }),
  ({ actor, body }) => P.add(actor, body),
);
ep(
  r,
  "post",
  "/patches/import-audit",
  WORK,
  z.object({ text: z.string().max(2_000_000) }),
  ({ actor, body }) => P.importAudit(actor, body.text),
  200,
);
ep(r, "post", "/patches/remind", WORK, z.object({}), ({ actor }) => P.remind(actor), 200);
ep(
  r,
  "post",
  "/patches/:id/decide",
  WORK,
  z.object({ status: z.string(), note: z.string().max(1500), until: z.coerce.date().nullish() }),
  ({ actor, id, body }) => P.decide(actor, id, body.status, body.note, body.until),
  200,
);
// secrets
ep(r, "get", "/secrets", READ, null, ({ actor }) => S.board(actor));
ep(
  r,
  "post",
  "/secrets",
  WORK,
  z.object({
    name: z.string().max(120),
    kind: z.string(),
    location: z.string().max(300),
    rotateEveryDays: z.number().int().optional(),
    lastRotatedAt: z.coerce.date(),
  }),
  ({ actor, body }) => S.add(actor, body),
);
ep(r, "post", "/secrets/remind", WORK, z.object({}), ({ actor }) => S.remind(actor), 200);
ep(
  r,
  "post",
  "/secrets/:id/rotated",
  WORK,
  z.object({ at: z.coerce.date(), note: z.string().max(500).default("") }),
  ({ actor, id, body }) => S.rotated(actor, id, body.at, body.note),
  200,
);
ep(
  r,
  "post",
  "/secrets/:id/interval",
  WORK,
  z.object({ days: z.number().int(), reason: z.string().max(500).default("") }),
  ({ actor, id, body }) => S.reschedule(actor, id, body.days, body.reason),
  200,
);
ep(
  r,
  "post",
  "/secrets/:id/retire",
  WORK,
  z.object({ reason: z.string().max(500) }),
  ({ actor, id, body }) => S.retire(actor, id, body.reason),
  200,
);
// inactive accounts
ep(r, "get", "/inactive", [...I.SWEEP_READ], null, ({ actor }) => I.list(actor));
ep(r, "get", "/inactive/preview", [...I.SWEEP_READ], null, ({ actor, q }) =>
  I.preview(actor, Number(q("days") ?? 90)),
);
ep(
  r,
  "post",
  "/inactive",
  [...I.SWEEP_WORK],
  z.object({ days: z.number().int() }),
  ({ actor, body }) => I.propose(actor, body.days),
);
ep(
  r,
  "post",
  "/inactive/:id/approve",
  [...I.SWEEP_APPROVE],
  z.object({}),
  ({ actor, id }) => I.decide(actor, id, true),
  200,
);
ep(
  r,
  "post",
  "/inactive/:id/refuse",
  [...I.SWEEP_APPROVE],
  z.object({}),
  ({ actor, id }) => I.decide(actor, id, false),
  200,
);
ep(
  r,
  "post",
  "/inactive/:id/cancel",
  [...I.SWEEP_WORK],
  z.object({}),
  ({ actor, id }) => I.cancel(actor, id),
  200,
);
ep(
  r,
  "post",
  "/inactive/:id/execute",
  [...I.SWEEP_WORK],
  z.object({}),
  ({ actor, id }) => I.execute(actor, id),
  200,
);
// compromised accounts
ep(r, "get", "/compromise", [...C.CMP_READ], null, ({ actor }) => C.board(actor));
ep(
  r,
  "post",
  "/compromise",
  [...C.CMP_WORK],
  z.object({ email: z.string().max(200), reason: z.string(), suspectedBy: z.string().max(200) }),
  ({ actor, body }) => C.open(actor, body),
);
ep(
  r,
  "post",
  "/compromise/:id/steps/:step",
  [...C.CMP_WORK],
  z.object({ note: z.string().max(1500).default("") }),
  ({ actor, id, body, req }) => C.doStep(actor, id, String(req.params.step), body.note),
  200,
);
ep(
  r,
  "post",
  "/compromise/:id/close",
  [...C.CMP_WORK],
  z.object({ lessons: z.string().max(3000) }),
  ({ actor, id, body }) => C.close(actor, id, body.lessons),
  200,
);
