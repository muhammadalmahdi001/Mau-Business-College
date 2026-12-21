// B7 compliance routes: TVC-017 candidate and assessor records, TVC-028 ODeL monitoring, TVC-030 TVETS mapping, TVC-033 finance-based access policy, TVC-034 official timetable and feed.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, sendError } from "./a33-route-kit.js";
import * as C from "../lib/b7-car-service.js";
import * as O from "../lib/b7-odm-service.js";
import * as T from "../lib/b7-tev-service.js";
import * as F from "../lib/b7-fap-service.js";
import * as M from "../lib/b7-tta-service.js";
import * as TL from "../lib/b7-ttl-service.js";
import * as AW from "../lib/b7-alw-service.js";

export const registryB7TvcRouter = Router();
const r = registryB7TvcRouter;
const empty = z.object({});

// ---- TVC-017 candidates and assessors
ep(r, "get", "/assessment-bodies", [...C.READ], null, ({ actor, q }) => C.board(actor, q("body")));
ep(r, "get", "/assessment-bodies/students", [...C.WORK], null, ({ actor, q }) =>
  C.pickStudents(actor, q("q") ?? ""),
);
ep(r, "get", "/assessment-bodies/people", [...C.WORK], null, ({ actor }) => C.pickAssessors(actor));
ep(r, "get", "/assessment-bodies/export", [...C.WORK], null, ({ actor, q }) =>
  C.exportFile(actor, q("body") ?? ""),
);
ep(
  r,
  "post",
  "/assessment-bodies/candidates",
  [...C.WORK],
  z.object({
    studentId: z.string(),
    bodyCode: z.string(),
    regNo: z.string().max(40),
    qualification: z.string().max(200),
    level: z.number().int(),
    registeredOn: z.coerce.date(),
  }),
  ({ actor, body }) => C.addCandidate(actor, body),
);
ep(
  r,
  "post",
  "/assessment-bodies/candidates/:id/status",
  [...C.WORK],
  z.object({ status: z.string() }),
  ({ actor, id, body }) => C.setCandidateStatus(actor, id, body.status),
  200,
);
ep(
  r,
  "post",
  "/assessment-bodies/assessors",
  [...C.WORK],
  z.object({
    userId: z.string(),
    bodyCode: z.string(),
    licenceNo: z.string().max(40),
    expiresAt: z.coerce.date(),
    units: z.array(z.string().max(30)).max(40),
  }),
  ({ actor, body }) => C.addAssessor(actor, body),
);
ep(
  r,
  "post",
  "/assessment-bodies/assessors/:id/suspend",
  [...C.WORK],
  z.object({ reinstate: z.boolean() }),
  ({ actor, id, body }) => C.suspendAssessor(actor, id, body.reinstate),
  200,
);
ep(
  r,
  "post",
  "/assessment-bodies/assignments",
  [...C.WORK],
  z.object({
    candidateId: z.string(),
    assessorId: z.string(),
    sessionDate: z.coerce.date(),
    venue: z.string().max(200),
    unitCode: z.string().max(30),
  }),
  ({ actor, body }) => C.assign(actor, body),
);
ep(
  r,
  "post",
  "/assessment-bodies/assignments/:id/held",
  [...C.WORK],
  z.object({ held: z.boolean() }),
  ({ actor, id, body }) => C.markHeld(actor, id, body.held),
  200,
);

// ---- TVC-028 ODeL monitoring
ep(r, "get", "/odel", [...O.READ], null, ({ actor, q }) =>
  O.board(actor, Number(q("days") ?? 30), q("courseId")),
);
ep(r, "get", "/odel/courses", [...O.READ], null, ({ actor, q }) =>
  O.courseTable(actor, Number(q("days") ?? 30)),
);
ep(
  r,
  "post",
  "/odel/snapshot",
  [...O.WORK],
  z.object({ days: z.number().int() }),
  ({ actor, body }) => O.snapshot(actor, body.days),
);
ep(
  r,
  "post",
  "/odel/thresholds",
  [...O.WORK],
  z.object({ key: z.string(), value: z.number() }),
  ({ actor, body }) => O.setThreshold(actor, body.key, body.value),
  200,
);

// ---- TVC-030 TVETS mapping
ep(r, "get", "/standards", [...T.READ], null, ({ actor }) => T.standards(actor));
ep(r, "get", "/standards/people", [...T.READ], null, ({ actor }) => T.owners(actor));
ep(r, "get", "/standards/evidence", [...T.READ], null, ({ actor, q }) =>
  T.evidenceChoices(actor, q("standard") ?? "TVETS 05:2023"),
);
ep(r, "get", "/standards/map", [...T.READ], null, ({ actor, q }) =>
  T.board(actor, q("standard") ?? "TVETS 05:2023"),
);
ep(r, "get", "/standards/clauses/:id/history", [...T.READ], null, ({ actor, id }) =>
  T.history(actor, id),
);
ep(
  r,
  "post",
  "/standards/clauses/:id/assess",
  [...T.WORK],
  z.object({
    status: z.string(),
    basisType: z.string(),
    basisRef: z.string().max(500),
    evidenceId: z.string().nullable(),
    ownerId: z.string(),
    nextReviewAt: z.coerce.date(),
    note: z.string().max(1200),
  }),
  ({ actor, id, body }) => T.assess(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/standards/import",
  [...T.WORK],
  z.object({ standard: z.string().max(80), csv: z.string().max(60_000) }),
  ({ actor, body }) => T.importClauses(actor, body.standard, body.csv),
);

// ---- TVC-033 finance-based access policy
const pol = z.object({
  name: z.string().max(120),
  scope: z.string(),
  scopeRef: z.string().nullable(),
  activities: z.array(z.string()).max(8),
  minPaidPercent: z.number().int(),
  graceDays: z.number().int(),
  allowPlan: z.boolean(),
  allowSponsored: z.boolean(),
  action: z.string(),
  priority: z.number().int(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable(),
});
ep(r, "get", "/access-policy", [...F.READ], null, ({ actor }) => F.board(actor));
ep(r, "get", "/access-policy/students", [...F.READ], null, ({ actor, q }) =>
  F.students(actor, q("q") ?? ""),
);
ep(r, "post", "/access-policy", [...F.WORK], pol, ({ actor, body }) => F.save(actor, body));
ep(
  r,
  "post",
  "/access-policy/:id/edit",
  [...F.WORK],
  pol,
  ({ actor, id, body }) => F.save(actor, body, id),
  200,
);
ep(
  r,
  "post",
  "/access-policy/:id/submit",
  [...F.WORK],
  empty,
  ({ actor, id }) => F.submit(actor, id),
  200,
);
ep(
  r,
  "post",
  "/access-policy/:id/decide",
  [...F.APPROVE],
  z.object({ approve: z.boolean(), note: z.string().max(600).default("") }),
  ({ actor, id, body }) => F.decide(actor, id, body.approve, body.note),
  200,
);
ep(
  r,
  "post",
  "/access-policy/:id/retire",
  [...F.APPROVE],
  empty,
  ({ actor, id }) => F.retire(actor, id),
  200,
);
ep(
  r,
  "post",
  "/access-policy/simulate",
  [...F.READ],
  z.object({ studentId: z.string(), courseId: z.string().nullable() }),
  ({ actor, body }) => F.simulate(actor, body.studentId, body.courseId),
  200,
);
ep(r, "get", "/access-policy/mine", ["STUDENT"], null, ({ actor, q }) =>
  F.mine(actor, q("courseId") ?? null, q("activity") ?? "view_content"),
);

// ---- TVC-034 timetable
ep(r, "get", "/timetable", [...M.READ], null, ({ actor, q }) => M.board(actor, q("term")));
ep(r, "get", "/timetable/choices", [...M.WORK], null, ({ actor }) => M.choices(actor));
ep(r, "get", "/timetable/versions/:id", [...M.READ], null, ({ actor, id }) => M.view(actor, id));
ep(
  r,
  "post",
  "/timetable/versions",
  [...M.WORK],
  z.object({ term: z.string(), note: z.string().max(300).default("") }),
  ({ actor, body }) => M.createDraft(actor, body.term, body.note),
);
ep(
  r,
  "post",
  "/timetable/versions/:id/slots",
  [...M.WORK],
  z.object({
    courseId: z.string(),
    trainerId: z.string().nullable(),
    room: z.string().max(60),
    day: z.number().int(),
    start: z.string(),
    end: z.string(),
    mode: z.string(),
    cohort: z.string().max(60),
  }),
  ({ actor, id, body }) => M.addSlot(actor, id, body),
);
ep(
  r,
  "post",
  "/timetable/slots/:id/remove",
  [...M.WORK],
  empty,
  ({ actor, id }) => M.removeSlot(actor, id),
  200,
);
ep(
  r,
  "post",
  "/timetable/versions/:id/discard",
  [...M.WORK],
  empty,
  ({ actor, id }) => M.discard(actor, id),
  200,
);
ep(
  r,
  "post",
  "/timetable/versions/:id/publish",
  [...M.PUBLISH],
  empty,
  ({ actor, id }) => M.publish(actor, id),
  200,
);
ep(
  r,
  "post",
  "/timetable/keys",
  ["ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({ name: z.string().max(80) }),
  ({ actor, body }) => M.createKey(actor, body.name),
);
ep(
  r,
  "post",
  "/timetable/keys/:id/revoke",
  ["ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"],
  empty,
  ({ actor, id }) => M.revokeKey(actor, id),
  200,
);
// Machine feed: authenticated by a key header, not a user session.
r.get("/timetable-feed/current", async (req, res) => {
  try {
    const k = await M.keyFrom(String(req.headers["x-feed-key"] ?? ""));
    if (!k) return res.status(401).json({ message: "A valid feed key is required." });
    const out = await M.feed(
      k.id,
      String(req.query.term ?? ""),
      req.headers["if-none-match"] as string | undefined,
    );
    if (out.status === 304) return res.status(304).set("ETag", out.etag).end();
    if (out.status === 404) return res.status(404).json(out.body);
    return res.status(200).set("ETag", out.etag).json(out.body);
  } catch (e) {
    sendError(res, e);
  }
});
r.post("/timetable-feed/ack", async (req, res) => {
  try {
    const k = await M.keyFrom(String(req.headers["x-feed-key"] ?? ""));
    if (!k) return res.status(401).json({ message: "A valid feed key is required." });
    const b = z
      .object({ term: z.string(), versionNo: z.number().int(), hash: z.string() })
      .safeParse(req.body);
    if (!b.success) return res.status(400).json({ message: "Send term, versionNo and hash." });
    res.json(await M.ack(k.id, b.data.term, b.data.versionNo, b.data.hash));
  } catch (e) {
    sendError(res, e);
  }
});

// ---- TVC-034 timetable load, TVC-017 licence watch
ep(r, "get", "/timetable/versions/:id/load", [...M.READ], null, ({ actor, id }) =>
  TL.analysis(actor, id),
);
ep(r, "get", "/assessor-watch", [...C.READ], null, ({ actor }) => AW.watch(actor));
ep(r, "post", "/assessor-watch/remind", [...C.WORK], empty, ({ actor }) => AW.remind(actor), 200);
