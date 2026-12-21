// A34 TRN003,012,015,021,024,027,030,032,036,038,040,042,043,044,045,046,047,049,050 — mounted at /api/registry-trn.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { ep, date, sendError, OFFICE, OVERSIGHT, TEACH } from "./a33-route-kit.js";
import { listAssignedClasses } from "../lib/assigned-class-listing-service.js";
import {
  creationBlock,
  grantPermission,
  permissionsOf,
  revokePermission,
  setRequirement as setExamReq,
} from "../lib/exam-creation-permission-service.js";
import {
  activeGrants,
  grantAccess,
  revokeAccess,
  setRestriction,
} from "../lib/sensitive-record-access-service.js";
import {
  applyTemplate,
  archiveTemplate,
  listTemplates,
  saveTemplate,
  templateFromAssignment,
} from "../lib/marking-guide-template-service.js";
import { applyBulkGrade, previewBulkGrade } from "../lib/bulk-grading-service.js";
import {
  approverQueue,
  decideGradeChange,
  myRequests,
  requestGradeChange,
  withdrawRequest,
} from "../lib/grade-change-request-service.js";
import {
  dismissFlags,
  flagPost,
  flagQueue,
  moderate,
  moderationLog,
} from "../lib/forum-moderation-service.js";
import {
  createReferral,
  myReferrals,
  referralsForStudent,
  supportQueue,
  updateReferral,
} from "../lib/support-referral-service.js";
import { courseCoverage } from "../lib/outcome-coverage-analysis-service.js";
import { departmentComparison, overviewFor } from "../lib/trainer-workload-service.js";
import {
  bookSlot,
  cancelBooking,
  myBookings,
  mySlots,
  openSlotsForStudent,
  publishSlot,
  withdrawSlot,
} from "../lib/consultation-booking-service.js";
import { trainerAgenda, trainerIcs } from "../lib/trainer-calendar-service.js";
import {
  createBackup,
  deleteBackup,
  downloadBackup,
  listBackups,
  verifyBackup,
} from "../lib/course-backup-service.js";
import {
  flaggedCourses,
  replyToEvaluation,
  reviewCourse,
} from "../lib/course-evaluation-review-service.js";
import {
  addReflection,
  deleteReflection,
  listReflections,
  reflectionOverview,
  updateReflection,
} from "../lib/trainer-reflection-service.js";
import {
  addItem,
  board,
  completeTask,
  pinItem,
  teamPermissions,
} from "../lib/cotrainer-collaboration-service.js";
import {
  createHandover,
  endHandover,
  handoversFor,
  myCover,
} from "../lib/trainer-handover-service.js";
import {
  archiveResource,
  browse,
  copyResource,
  setVisibility,
  shareResource,
} from "../lib/teaching-resource-sharing-service.js";
import { activityHistory } from "../lib/trainer-activity-history-service.js";

export const registryTrnRouter = Router();
const TRAINERS = ["TRAINER", "SUPER_ADMIN"] as const;
const STAFF = [
  ...TEACH,
  ...OVERSIGHT,
  "EXAMINATION_OFFICER",
  "COUNSELLOR",
  "DEPUTY_PRINCIPAL",
] as const;
const SUPPORT = [
  "COUNSELLOR",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "DEPARTMENT_HEAD",
] as const;
const items = z
  .array(
    z.object({
      text: z.string().max(500),
      guidance: z.string().max(1000).nullish(),
      marks: z.number(),
    }),
  )
  .max(60);
// TRN003 / TRN036 / TRN040
ep(registryTrnRouter, "get", "/my-classes", TRAINERS, null, ({ actor }) =>
  listAssignedClasses(actor.id),
);
ep(registryTrnRouter, "get", "/workload", TRAINERS, null, ({ actor }) => overviewFor(actor.id));
ep(
  registryTrnRouter,
  "get",
  "/workload/department",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL", "HR_OFFICER"],
  null,
  ({ actor }) => departmentComparison(actor),
);
ep(registryTrnRouter, "get", "/calendar", TRAINERS, null, ({ actor, q }) =>
  trainerAgenda(actor.id, q("from") ? new Date(q("from")!) : new Date(), Number(q("days") ?? 30)),
);
registryTrnRouter.get("/calendar.ics", requireAuth, async (req: AuthedRequest, res) => {
  try {
    if (!["TRAINER", "SUPER_ADMIN"].includes(req.user!.role))
      return res.status(403).json({ message: "Trainer calendars are for trainers." });
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="trainer-calendar.ics"');
    res.send(await trainerIcs(req.user!.id));
  } catch (e) {
    sendError(res, e);
  }
});
// TRN012
ep(
  registryTrnRouter,
  "put",
  "/exam-creation/requirement",
  ["SUPER_ADMIN", "EXAMINATION_OFFICER", "PRINCIPAL"],
  z.object({ required: z.boolean() }),
  ({ body, actor }) => setExamReq(body.required, actor),
  200,
);
ep(
  registryTrnRouter,
  "post",
  "/permissions",
  [...OFFICE, "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
  z.object({
    userId: z.string(),
    permission: z.string(),
    courseId: z.string().nullish(),
    reason: z.string().max(300).nullish(),
  }),
  ({ body, actor }) =>
    grantPermission(
      { ...body, courseId: body.courseId ?? null, reason: body.reason ?? null },
      actor,
    ),
);
ep(
  registryTrnRouter,
  "post",
  "/permissions/:id/revoke",
  [...OFFICE, "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
  null,
  ({ id, actor }) => revokePermission(id, actor),
  200,
);
ep(registryTrnRouter, "get", "/permissions/mine", TRAINERS, null, ({ actor }) =>
  permissionsOf(actor.id),
);
ep(registryTrnRouter, "get", "/permissions/can-create", TRAINERS, null, async ({ actor, q }) => {
  const m = await creationBlock(actor, {
    courseId: q("courseId") ?? "",
    type: q("type") ?? "FINAL_EXAM",
  });
  return { allowed: !m, reason: m };
});
// TRN050
ep(
  registryTrnRouter,
  "put",
  "/sensitive-records/restriction",
  [...OFFICE],
  z.object({ restricted: z.boolean() }),
  ({ body, actor }) => setRestriction(body.restricted, actor),
  200,
);
ep(
  registryTrnRouter,
  "post",
  "/sensitive-records/grants",
  [...OFFICE, "DEPARTMENT_HEAD", "COUNSELLOR"],
  z.object({
    trainerUserId: z.string(),
    studentId: z.string().nullish(),
    recordType: z.string(),
    reason: z.string().max(500),
    expiresAt: date,
  }),
  ({ body, actor }) => grantAccess({ ...body, studentId: body.studentId ?? null }, actor),
);
ep(
  registryTrnRouter,
  "post",
  "/sensitive-records/grants/:id/revoke",
  [...OFFICE, "DEPARTMENT_HEAD", "COUNSELLOR"],
  null,
  ({ id, actor }) => revokeAccess(id, actor),
  200,
);
ep(
  registryTrnRouter,
  "get",
  "/sensitive-records/grants",
  [...OFFICE, "DEPARTMENT_HEAD", "COUNSELLOR", "TRAINER"],
  null,
  ({ actor, q }) => activeGrants(actor.role === "TRAINER" ? actor.id : q("trainerUserId")),
);
// TRN015
ep(
  registryTrnRouter,
  "post",
  "/marking-guide-templates",
  TEACH,
  z.object({ name: z.string().max(80), courseId: z.string().nullish(), items }),
  ({ body, actor }) =>
    saveTemplate(
      {
        name: body.name,
        courseId: body.courseId ?? null,
        items: body.items.map((i) => ({
          text: i.text,
          guidance: i.guidance ?? undefined,
          marks: i.marks,
        })),
      },
      actor,
    ),
);
ep(
  registryTrnRouter,
  "post",
  "/assignments/:id/guide-template",
  TEACH,
  z.object({ name: z.string().max(80), shareWithCourse: z.boolean().nullish() }),
  ({ id, body, actor }) => templateFromAssignment(id, body.name, !!body.shareWithCourse, actor),
);
ep(registryTrnRouter, "get", "/marking-guide-templates", TEACH, null, ({ actor, q }) =>
  listTemplates(actor, q("courseId")),
);
ep(
  registryTrnRouter,
  "post",
  "/marking-guide-templates/:id/apply",
  TEACH,
  z.object({ assignmentId: z.string() }),
  ({ id, body, actor }) => applyTemplate(id, body.assignmentId, actor),
  200,
);
ep(registryTrnRouter, "delete", "/marking-guide-templates/:id", TEACH, null, ({ id, actor }) =>
  archiveTemplate(id, actor),
);
// TRN021
const bulk = z.object({
  submissionIds: z.array(z.string()).max(300),
  score: z.number(),
  feedback: z.string().max(4000).nullish(),
  overwrite: z.boolean().nullish(),
  waiveLatePenalty: z.boolean().nullish(),
});
ep(
  registryTrnRouter,
  "post",
  "/assignments/:id/bulk-grade/preview",
  TEACH,
  bulk,
  ({ id, body, actor }) =>
    previewBulkGrade(
      id,
      { ...body, overwrite: !!body.overwrite, waiveLatePenalty: !!body.waiveLatePenalty },
      actor,
    ),
  200,
);
ep(
  registryTrnRouter,
  "post",
  "/assignments/:id/bulk-grade",
  TEACH,
  bulk,
  ({ id, body, actor }) =>
    applyBulkGrade(
      id,
      {
        ...body,
        feedback: body.feedback ?? null,
        overwrite: !!body.overwrite,
        waiveLatePenalty: !!body.waiveLatePenalty,
      },
      actor,
    ),
  200,
);
// TRN024
ep(
  registryTrnRouter,
  "post",
  "/grade-changes",
  TEACH,
  z.object({
    submissionId: z.string(),
    newScore: z.number(),
    reasonCategory: z.string(),
    reason: z.string().max(1000),
  }),
  ({ body, actor }) => requestGradeChange(body, actor),
);
ep(registryTrnRouter, "get", "/grade-changes/mine", TEACH, null, ({ actor }) => myRequests(actor));
ep(
  registryTrnRouter,
  "post",
  "/grade-changes/:id/withdraw",
  TEACH,
  null,
  ({ id, actor }) => withdrawRequest(id, actor),
  200,
);
ep(
  registryTrnRouter,
  "get",
  "/grade-changes/queue",
  [...OFFICE, "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
  null,
  () => approverQueue(),
);
ep(
  registryTrnRouter,
  "post",
  "/grade-changes/:id/decide",
  [...OFFICE, "EXAMINATION_OFFICER", "DEPARTMENT_HEAD"],
  z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }),
  ({ id, body, actor }) => decideGradeChange(id, body.approve, body.note ?? null, actor),
  200,
);
// TRN027
ep(
  registryTrnRouter,
  "post",
  "/forum-posts/:id/moderate",
  STAFF,
  z.object({ action: z.string(), reason: z.string().max(300).nullish() }),
  ({ id, body, actor }) => moderate(id, body.action, body.reason ?? null, actor),
  200,
);
ep(
  registryTrnRouter,
  "post",
  "/forum-posts/:id/flag",
  [],
  z.object({ reason: z.string() }),
  ({ id, body, actor }) => flagPost(id, body.reason, actor),
);
ep(registryTrnRouter, "get", "/courses/:id/forum-flags", STAFF, null, ({ id, actor }) =>
  flagQueue(id, actor),
);
ep(
  registryTrnRouter,
  "post",
  "/forum-posts/:id/dismiss-flags",
  STAFF,
  null,
  ({ id, actor }) => dismissFlags(id, actor),
  200,
);
ep(registryTrnRouter, "get", "/courses/:id/moderation-log", STAFF, null, ({ id, actor }) =>
  moderationLog(id, actor),
);
// TRN030
ep(
  registryTrnRouter,
  "post",
  "/referrals",
  TRAINERS,
  z.object({
    studentId: z.string(),
    courseId: z.string().nullish(),
    category: z.string(),
    reason: z.string().max(2000),
    urgency: z.enum(["normal", "urgent"]).nullish(),
  }),
  ({ body, actor }) =>
    createReferral(
      { ...body, courseId: body.courseId ?? null, urgency: body.urgency ?? "normal" },
      actor,
    ),
);
ep(registryTrnRouter, "get", "/referrals/mine", TRAINERS, null, ({ actor }) => myReferrals(actor));
ep(registryTrnRouter, "get", "/referrals/queue", SUPPORT, null, ({ actor }) => supportQueue(actor));
ep(
  registryTrnRouter,
  "put",
  "/referrals/:id",
  SUPPORT,
  z.object({ status: z.string(), outcome: z.string().max(2000).nullish() }),
  ({ id, body, actor }) => updateReferral(id, body.status, body.outcome ?? null, actor),
  200,
);
ep(
  registryTrnRouter,
  "get",
  "/students/:id/referrals",
  [...TRAINERS, ...SUPPORT],
  null,
  ({ id, actor }) => referralsForStudent(id, actor),
);
// TRN032 / TRN043
ep(registryTrnRouter, "get", "/courses/:id/outcome-coverage", STAFF, null, ({ id, actor, q }) =>
  courseCoverage(id, actor, Number(q("minShare") ?? 5)),
);
ep(registryTrnRouter, "get", "/courses/:id/evaluation", STAFF, null, ({ id, actor }) =>
  reviewCourse(id, actor),
);
ep(
  registryTrnRouter,
  "post",
  "/courses/:id/evaluation/reply",
  TRAINERS,
  z.object({ body: z.string().max(3000) }),
  ({ id, body, actor }) => replyToEvaluation(id, body.body, actor),
);
ep(
  registryTrnRouter,
  "get",
  "/evaluation/flagged",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL", "PROGRAMME_COORDINATOR"],
  null,
  ({ actor }) => flaggedCourses(actor),
);
// TRN038 (trainer side; learner side below)
ep(
  registryTrnRouter,
  "post",
  "/consultations/slots",
  TRAINERS,
  z.object({
    startsAt: date,
    endsAt: date,
    mode: z.string(),
    location: z.string().max(200).nullish(),
  }),
  ({ body, actor }) => publishSlot({ ...body, location: body.location ?? null }, actor),
);
ep(registryTrnRouter, "get", "/consultations/slots/mine", TRAINERS, null, ({ actor }) =>
  mySlots(actor),
);
ep(
  registryTrnRouter,
  "post",
  "/consultations/slots/:id/withdraw",
  TRAINERS,
  null,
  ({ id, actor }) => withdrawSlot(id, actor),
  200,
);
ep(registryTrnRouter, "get", "/consultations/open", ["STUDENT"], null, ({ actor }) =>
  openSlotsForStudent(actor),
);
ep(
  registryTrnRouter,
  "post",
  "/consultations/slots/:id/book",
  ["STUDENT"],
  z.object({ topic: z.string().max(300) }),
  ({ id, body, actor }) => bookSlot(id, body.topic, actor),
);
ep(registryTrnRouter, "get", "/consultations/bookings/mine", ["STUDENT"], null, ({ actor }) =>
  myBookings(actor),
);
ep(
  registryTrnRouter,
  "post",
  "/consultations/bookings/:id/cancel",
  ["STUDENT", "TRAINER"],
  null,
  ({ id, actor }) => cancelBooking(id, actor),
  200,
);
// TRN042
ep(registryTrnRouter, "post", "/courses/:id/backups", TEACH, null, ({ id, actor }) =>
  createBackup(id, actor),
);
ep(registryTrnRouter, "get", "/courses/:id/backups", TEACH, null, ({ id, actor }) =>
  listBackups(id, actor),
);
ep(registryTrnRouter, "get", "/backups/:id/verify", TEACH, null, ({ id, actor }) =>
  verifyBackup(id, actor),
);
ep(registryTrnRouter, "delete", "/backups/:id", TEACH, null, ({ id, actor }) =>
  deleteBackup(id, actor),
);
registryTrnRouter.get("/backups/:id/download", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const d = await downloadBackup(req.params.id, req.user!);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="${d.filename}"`);
    res.setHeader("X-Backup-Checksum", d.checksum);
    res.send(JSON.stringify(d.bundle));
  } catch (e) {
    sendError(res, e);
  }
});
// TRN044
ep(
  registryTrnRouter,
  "post",
  "/reflections",
  TRAINERS,
  z.object({
    body: z.string().max(8000),
    courseId: z.string().nullish(),
    tags: z.array(z.string()).max(8).nullish(),
    mood: z.number().int().nullish(),
  }),
  ({ body, actor }) =>
    addReflection(
      { ...body, courseId: body.courseId ?? null, tags: body.tags ?? [], mood: body.mood ?? null },
      actor,
    ),
);
ep(registryTrnRouter, "get", "/reflections", TRAINERS, null, ({ actor, q }) =>
  listReflections(actor, { courseId: q("courseId"), tag: q("tag") }),
);
ep(registryTrnRouter, "get", "/reflections/overview", TRAINERS, null, ({ actor }) =>
  reflectionOverview(actor),
);
ep(
  registryTrnRouter,
  "put",
  "/reflections/:id",
  TRAINERS,
  z.object({
    body: z.string().max(8000).nullish(),
    tags: z.array(z.string()).max(8).nullish(),
    mood: z.number().int().nullish(),
  }),
  ({ id, body, actor }) =>
    updateReflection(
      id,
      { body: body.body ?? undefined, tags: body.tags ?? undefined, mood: body.mood },
      actor,
    ),
  200,
);
ep(registryTrnRouter, "delete", "/reflections/:id", TRAINERS, null, ({ id, actor }) =>
  deleteReflection(id, actor),
);
// TRN045 / TRN046
ep(registryTrnRouter, "get", "/courses/:id/team", STAFF, null, ({ id, actor }) =>
  teamPermissions(id, actor),
);
ep(registryTrnRouter, "get", "/courses/:id/board", STAFF, null, ({ id, actor }) =>
  board(id, actor),
);
ep(
  registryTrnRouter,
  "post",
  "/courses/:id/board",
  TRAINERS,
  z.object({
    kind: z.string(),
    body: z.string().max(2000),
    assignedToUserId: z.string().nullish(),
    dueAt: date.nullish(),
    pinned: z.boolean().nullish(),
  }),
  ({ id, body, actor }) =>
    addItem(
      id,
      {
        ...body,
        assignedToUserId: body.assignedToUserId ?? null,
        dueAt: body.dueAt ?? null,
        pinned: body.pinned ?? undefined,
      },
      actor,
    ),
);
ep(
  registryTrnRouter,
  "post",
  "/board/:id/complete",
  TRAINERS,
  null,
  ({ id, actor }) => completeTask(id, actor),
  200,
);
ep(
  registryTrnRouter,
  "put",
  "/board/:id/pin",
  TRAINERS,
  z.object({ pinned: z.boolean() }),
  ({ id, body, actor }) => pinItem(id, body.pinned, actor),
  200,
);
ep(
  registryTrnRouter,
  "post",
  "/courses/:id/handovers",
  [...TRAINERS, "PRINCIPAL", "DEPARTMENT_HEAD"],
  z.object({ toUserId: z.string(), startsAt: date, endsAt: date, note: z.string().max(4000) }),
  ({ id, body, actor }) => createHandover(id, body, actor),
);
ep(registryTrnRouter, "get", "/courses/:id/handovers", STAFF, null, ({ id, actor }) =>
  handoversFor(id, actor),
);
ep(
  registryTrnRouter,
  "post",
  "/handovers/:id/end",
  [...TRAINERS, "PRINCIPAL", "DEPARTMENT_HEAD"],
  null,
  ({ id, actor }) => endHandover(id, actor),
  200,
);
ep(registryTrnRouter, "get", "/handovers/mine", TRAINERS, null, ({ actor }) => myCover(actor));
// TRN047
ep(
  registryTrnRouter,
  "post",
  "/resources",
  TRAINERS,
  z.object({
    title: z.string().max(120),
    kind: z.string(),
    url: z.string().max(500).nullish(),
    body: z.string().max(20000).nullish(),
    visibility: z.string(),
    courseId: z.string().nullish(),
    tags: z.array(z.string()).max(8).nullish(),
  }),
  ({ body, actor }) =>
    shareResource(
      {
        ...body,
        url: body.url ?? null,
        body: body.body ?? null,
        courseId: body.courseId ?? null,
        tags: body.tags ?? [],
      },
      actor,
    ),
);
ep(
  registryTrnRouter,
  "get",
  "/resources",
  [...TRAINERS, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"],
  null,
  ({ actor, q }) => browse(actor, { q: q("q"), kind: q("kind"), tag: q("tag") }),
);
ep(
  registryTrnRouter,
  "put",
  "/resources/:id/visibility",
  TRAINERS,
  z.object({ visibility: z.string() }),
  ({ id, body, actor }) => setVisibility(id, body.visibility, actor),
  200,
);
ep(registryTrnRouter, "post", "/resources/:id/copy", TRAINERS, null, ({ id, actor }) =>
  copyResource(id, actor),
);
ep(registryTrnRouter, "delete", "/resources/:id", TRAINERS, null, ({ id, actor }) =>
  archiveResource(id, actor),
);
// TRN049
ep(
  registryTrnRouter,
  "get",
  "/trainers/:id/activity",
  [
    ...TRAINERS,
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "DEPARTMENT_HEAD",
    "QA_OFFICER",
    "AUDITOR",
    "HR_OFFICER",
  ],
  null,
  ({ id, actor, q }) =>
    activityHistory(id, actor, {
      from: q("from") ? new Date(q("from")!) : undefined,
      to: q("to") ? new Date(q("to")!) : undefined,
      category: q("category"),
      limit: q("limit") ? Number(q("limit")) : undefined,
    }),
);
