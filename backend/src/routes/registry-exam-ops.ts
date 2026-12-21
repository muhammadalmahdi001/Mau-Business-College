// A33 EXM002,004,005,006,013,016,026 + GRD042 — mounted at /api/registry-exam-ops.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, OVERSIGHT, sendError } from "./a33-route-kit.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  cancelSchedule,
  listSchedule,
  rescheduleExam,
  scheduleExam,
  scheduleHistory,
} from "../lib/exam-scheduling-service.js";
import {
  checkEligibility,
  eligibilityRoll,
  getEligibilityPolicy,
  saveEligibilityPolicy,
} from "../lib/exam-eligibility-service.js";
import { registrationRoster, syncRegistrations } from "../lib/exam-registration-sync-service.js";
import { myTimetable, myTimetableIcs, staffTimetable } from "../lib/exam-timetable-service.js";
import {
  clearSets,
  generateSets,
  listSets,
  setCandidateSet,
} from "../lib/exam-candidate-set-service.js";
import { autoSubmitHistory, sweepExpiredSessions } from "../lib/exam-auto-submit-service.js";
import {
  allocateScripts,
  allocationSummary,
  myAllocations,
  reallocateScript,
} from "../lib/exam-marking-allocation-service.js";
import {
  listGradeSyncFailures,
  resolveByHand,
  retryDueGrades,
} from "../lib/grade-sync-failure-service.js";

export const registryExamOpsRouter = Router();
const EXAM = [...OFFICE, "EXAMINATION_OFFICER", "TRAINER", "PROGRAMME_COORDINATOR"] as const;
const SEE = [...EXAM, ...OVERSIGHT] as const;
// EXM002
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/schedule",
  [...OFFICE, "EXAMINATION_OFFICER"],
  z.object({
    startsAt: date,
    venue: z.string().max(120),
    section: z.string().max(40).nullish(),
    capacity: z.number().int().nullish(),
  }),
  async ({ id, body, actor }) => scheduleExam({ assessmentId: id, ...body }, actor.id),
);
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/reschedule",
  [...OFFICE, "EXAMINATION_OFFICER"],
  z.object({ startsAt: date, venue: z.string().max(120), reason: z.string().max(300) }),
  async ({ id, body, actor }) => rescheduleExam({ assessmentId: id, ...body }, actor.id),
  200,
);
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/schedule/cancel",
  [...OFFICE, "EXAMINATION_OFFICER"],
  z.object({ reason: z.string().max(300) }),
  async ({ id, body, actor }) => cancelSchedule(id, body.reason, actor.id),
  200,
);
ep(registryExamOpsRouter, "get", "/schedule", SEE, null, async ({ q }) =>
  listSchedule({
    from: q("from") ? new Date(q("from")!) : undefined,
    to: q("to") ? new Date(q("to")!) : undefined,
    venue: q("venue"),
  }),
);
ep(registryExamOpsRouter, "get", "/assessments/:id/schedule/history", SEE, null, async ({ id }) =>
  scheduleHistory(id),
);
// EXM004
ep(registryExamOpsRouter, "get", "/eligibility/policy", SEE, null, async () =>
  getEligibilityPolicy(),
);
ep(
  registryExamOpsRouter,
  "put",
  "/eligibility/policy",
  OFFICE,
  z.object({
    requireFeeClearance: z.boolean(),
    maxOutstanding: z.number().min(0),
    requireEnrolment: z.boolean(),
  }),
  async ({ body, actor }) => saveEligibilityPolicy(body, actor.id),
);
ep(
  registryExamOpsRouter,
  "get",
  "/assessments/:id/eligibility/mine",
  ["STUDENT"],
  null,
  async ({ id, actor }) => checkEligibility(actor.id, id),
);
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/eligibility/roll",
  [...OFFICE, "EXAMINATION_OFFICER"],
  null,
  async ({ id, actor }) => eligibilityRoll(id, actor.id),
  200,
);
// EXM005
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/registrations/sync",
  [...OFFICE, "EXAMINATION_OFFICER"],
  null,
  async ({ id, actor }) => syncRegistrations(id, actor.id),
  200,
);
ep(registryExamOpsRouter, "get", "/assessments/:id/registrations", SEE, null, async ({ id }) =>
  registrationRoster(id),
);
// EXM006
ep(registryExamOpsRouter, "get", "/timetable/mine", ["STUDENT"], null, async ({ actor }) =>
  myTimetable(actor.id),
);
registryExamOpsRouter.get(
  "/timetable/mine.ics",
  requireAuth,
  requireRole("STUDENT"),
  async (req: any, res) => {
    try {
      res.type("text/calendar").send(await myTimetableIcs(req.user.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
ep(registryExamOpsRouter, "get", "/timetable", SEE, null, async ({ q }) =>
  staffTimetable({ courseId: q("courseId"), venue: q("venue") }),
);
// EXM013
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/sets/generate",
  EXAM,
  z.object({ size: z.number().int(), seed: z.string().max(60) }),
  async ({ id, body, actor }) => generateSets(id, body.size, body.seed, actor.id),
  200,
);
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/sets/:userId",
  EXAM,
  z.object({ questionIds: z.array(z.string()).min(1).max(300) }),
  async ({ id, body, req, actor }) =>
    setCandidateSet(id, String(req.params.userId), body.questionIds, actor.id),
  200,
);
ep(registryExamOpsRouter, "get", "/assessments/:id/sets", SEE, null, async ({ id }) =>
  listSets(id),
);
ep(registryExamOpsRouter, "delete", "/assessments/:id/sets", EXAM, null, async ({ id, actor }) =>
  clearSets(id, actor.id),
);
// EXM016
ep(
  registryExamOpsRouter,
  "post",
  "/auto-submit/run",
  OFFICE,
  null,
  async () => sweepExpiredSessions(),
  200,
);
ep(registryExamOpsRouter, "get", "/auto-submit/history", SEE, null, async () =>
  autoSubmitHistory(),
);
// EXM026
ep(
  registryExamOpsRouter,
  "post",
  "/assessments/:id/marking/allocate",
  [...OFFICE, "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
  z.object({ markers: z.array(z.string()).min(1).max(40), secondMarkPercent: z.number().int() }),
  async ({ id, body, actor }) =>
    allocateScripts(id, body.markers, body.secondMarkPercent, actor.id),
  200,
);
ep(
  registryExamOpsRouter,
  "post",
  "/marking/:id/reallocate",
  [...OFFICE, "EXAMINATION_OFFICER"],
  z.object({ role: z.enum(["first", "second"]), toMarkerId: z.string() }),
  async ({ id, body, actor }) => reallocateScript(id, body.role, body.toMarkerId, actor.id),
  200,
);
ep(
  registryExamOpsRouter,
  "get",
  "/marking/mine",
  [...EXAM, "EXTERNAL_EXAMINER"],
  null,
  async ({ q, actor }) => myAllocations(actor.id, q("assessmentId")),
);
ep(registryExamOpsRouter, "get", "/assessments/:id/marking/summary", SEE, null, async ({ id }) =>
  allocationSummary(id),
);
// GRD042
ep(
  registryExamOpsRouter,
  "get",
  "/grade-sync/failures",
  [...OFFICE, "ICT_ADMIN", "QA_OFFICER"],
  null,
  async ({ q }) => listGradeSyncFailures(q("status")),
);
ep(
  registryExamOpsRouter,
  "post",
  "/grade-sync/retry",
  [...OFFICE, "ICT_ADMIN"],
  null,
  async () => retryDueGrades(),
  200,
);
ep(
  registryExamOpsRouter,
  "post",
  "/grade-sync/failures/:id/resolve",
  [...OFFICE, "ICT_ADMIN"],
  z.object({ note: z.string().max(300) }),
  async ({ id, body, actor }) => resolveByHand(id, actor.id, body.note),
  200,
);
