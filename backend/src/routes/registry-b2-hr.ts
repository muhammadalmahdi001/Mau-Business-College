// B2 HR routes — /api/registry-b2-hr. Self-service routes are open to every staff role; desk routes go through the business-record gate in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { staffDirectory } from "../lib/hr-common.js";
import { createVacancy, listVacancies, moveVacancy } from "../lib/hr-recruitment-service.js";
import {
  addCandidate,
  pipeline,
  moveCandidate,
  noteCandidate,
  scheduleInterview,
  recordScores,
  myInterviews,
} from "../lib/hr-candidate-service.js";
import {
  mine as myLeave,
  request as requestLeave,
  cancelMine,
  queue as leaveQueue,
  decide as decideLeave,
  teamCalendar,
  holidays,
  addHoliday,
} from "../lib/hr-leave-service.js";
import {
  today,
  clockIn,
  clockOut,
  myMonth,
  register,
  correct,
  monthlyReport,
} from "../lib/hr-attendance-service.js";
import * as appraisal from "../lib/hr-appraisal-service.js";
import {
  fileOf,
  addDocument,
  supersede,
  accessLog,
  fileHealth,
} from "../lib/hr-personnel-file-service.js";
import {
  contractsOf,
  createContract,
  endContract,
  expiryBoard,
  proposeRenewal,
  renewals,
  decideRenewal,
  expireContracts,
} from "../lib/hr-contract-service.js";
import {
  assignmentsOf,
  assign as assignDept,
  endAssignment,
  departmentRoster,
} from "../lib/hr-department-assignment-service.js";
import * as exit from "../lib/hr-offboarding-service.js";
import * as grievance from "../lib/hr-grievance-service.js";
import { workforce } from "../lib/hr-analytics-service.js";

export const registryB2HrRouter = Router();
const r = registryB2HrRouter;
const STAFF = [
  "HR_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "AUDITOR",
  "ICT_ADMIN",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "EXAMINATION_OFFICER",
  "LIBRARIAN",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "TRAINER",
  "BOARD_MEMBER",
] as const;
const HR = ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date");
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

ep(r, "get", "/people", STAFF, null, ({ q }) => staffDirectory(q("q") ?? ""));

// HRM-001 vacancies
ep(
  r,
  "get",
  "/vacancies",
  ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "SUPER_ADMIN"],
  null,
  ({ actor, q }) => listVacancies(actor, q("status")),
);
ep(
  r,
  "post",
  "/vacancies",
  HR,
  z.object({
    title: z.string().max(150),
    departmentId: z.string().nullable().optional(),
    employmentType: z.string(),
    headcount: z.number().int(),
    description: z.string().max(4000),
    requirements: z.array(z.string().max(200)).max(20).optional(),
    closesAt: iso.nullable().optional(),
  }),
  ({ actor, body }) => createVacancy(actor, body),
);
ep(
  r,
  "post",
  "/vacancies/:id/move",
  HR,
  z.object({ to: z.string() }),
  ({ actor, id, body }) => moveVacancy(actor, id, body.to),
  200,
);

// HRM-002 candidates
ep(
  r,
  "get",
  "/vacancies/:id/pipeline",
  ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "SUPER_ADMIN"],
  null,
  ({ actor, id }) => pipeline(actor, id),
);
ep(
  r,
  "post",
  "/vacancies/:id/candidates",
  HR,
  z.object({
    fullName: z.string().max(120),
    email: z.string().max(160),
    phone: z.string().max(20).optional(),
    source: z.string().max(60).optional(),
  }),
  ({ actor, id, body }) => addCandidate(actor, id, body),
);
ep(
  r,
  "post",
  "/candidates/:id/move",
  HR,
  z.object({ to: z.string(), reason: z.string().max(400).optional() }),
  ({ actor, id, body }) => moveCandidate(actor, id, body.to, body.reason),
  200,
);
ep(
  r,
  "post",
  "/candidates/:id/notes",
  HR,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => noteCandidate(actor, id, body.note),
);
ep(
  r,
  "post",
  "/candidates/:id/interviews",
  HR,
  z.object({
    scheduledAt: iso,
    location: z.string().max(120).optional(),
    panelUserIds: z.array(z.string()).min(2).max(8),
  }),
  ({ actor, id, body }) => scheduleInterview(actor, id, body),
);
ep(
  r,
  "post",
  "/interviews/:id/scores",
  STAFF,
  z.object({
    scores: z
      .array(
        z.object({
          userId: z.string(),
          score: z.number(),
          comment: z.string().max(400).optional(),
        }),
      )
      .min(1),
  }),
  ({ actor, id, body }) => recordScores(actor, id, body.scores),
  200,
);
ep(r, "get", "/my-interviews", STAFF, null, ({ actor }) => myInterviews(actor));

// HRM-013 leave
ep(r, "get", "/leave/mine", STAFF, null, ({ actor }) => myLeave(actor.id));
ep(
  r,
  "post",
  "/leave",
  STAFF,
  z.object({
    leaveType: z.string(),
    startDate: iso,
    endDate: iso,
    reason: z.string().max(500).optional(),
    coverUserId: z.string().optional(),
  }),
  ({ actor, body }) => requestLeave(actor, body),
);
ep(r, "post", "/leave/:id/cancel", STAFF, null, ({ actor, id }) => cancelMine(actor, id), 200);
ep(r, "get", "/leave/queue", HR, null, ({ actor, q }) =>
  leaveQueue(actor, q("status") ?? "pending"),
);
ep(
  r,
  "post",
  "/leave/:id/decide",
  HR,
  z.object({ approve: z.boolean(), note: z.string().max(400).optional() }),
  ({ actor, id, body }) => decideLeave(actor, id, body.approve, body.note),
  200,
);
ep(r, "get", "/leave/calendar", HR, null, ({ actor, q }) =>
  teamCalendar(actor, q("from") ? new Date(q("from")!) : new Date(), num(q("days"), 14)),
);
ep(r, "get", "/leave/holidays", STAFF, null, ({ q }) =>
  holidays(num(q("year"), new Date().getUTCFullYear())),
);
ep(
  r,
  "post",
  "/leave/holidays",
  HR,
  z.object({ date: iso, name: z.string().max(80) }),
  ({ actor, body }) => addHoliday(actor, body.date, body.name),
);

// HRM-014 attendance
ep(r, "get", "/attendance/today", STAFF, null, ({ actor }) => today(actor.id));
ep(r, "post", "/attendance/clock-in", STAFF, null, ({ actor }) => clockIn(actor), 200);
ep(r, "post", "/attendance/clock-out", STAFF, null, ({ actor }) => clockOut(actor), 200);
ep(r, "get", "/attendance/month", STAFF, null, ({ actor, q }) =>
  myMonth(
    actor.id,
    num(q("year"), new Date().getUTCFullYear()),
    num(q("month"), new Date().getUTCMonth() + 1),
  ),
);
ep(r, "get", "/attendance/register", HR, null, ({ actor, q }) =>
  register(actor, q("day") ? new Date(q("day")!) : new Date()),
);
ep(
  r,
  "post",
  "/attendance/correct",
  HR,
  z.object({
    userId: z.string(),
    day: iso,
    status: z.string(),
    clockIn: iso.nullable().optional(),
    clockOut: iso.nullable().optional(),
    reason: z.string().max(300),
  }),
  ({ actor, body }) => correct(actor, body.userId, body.day, body),
  200,
);
ep(r, "get", "/attendance/report", HR, null, ({ actor, q }) =>
  monthlyReport(
    actor,
    num(q("year"), new Date().getUTCFullYear()),
    num(q("month"), new Date().getUTCMonth() + 1),
  ),
);

// HRM-015 appraisals
const scoresBody = z.object({
  scores: z.array(z.number()).min(1).max(8),
  comment: z.string().max(3000),
});
ep(r, "get", "/appraisals/mine", STAFF, null, ({ actor }) => appraisal.mine(actor.id));
ep(r, "get", "/appraisals/to-review", STAFF, null, ({ actor }) => appraisal.toReview(actor.id));
ep(
  r,
  "post",
  "/appraisals/:id/self",
  STAFF,
  scoresBody,
  ({ actor, id, body }) => appraisal.selfSubmit(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/appraisals/:id/review",
  STAFF,
  scoresBody,
  ({ actor, id, body }) => appraisal.review(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/appraisals/:id/acknowledge",
  STAFF,
  z.object({ response: z.string().max(1500).optional() }),
  ({ actor, id, body }) => appraisal.acknowledge(actor, id, body.response),
  200,
);
ep(
  r,
  "post",
  "/appraisals/:id/finalise",
  HR,
  null,
  ({ actor, id }) => appraisal.finalise(actor, id),
  200,
);
ep(r, "get", "/appraisal-cycles", HR, null, ({ actor }) => appraisal.cycles(actor));
ep(
  r,
  "post",
  "/appraisal-cycles",
  HR,
  z.object({ name: z.string().max(80), startDate: iso, endDate: iso }),
  ({ actor, body }) => appraisal.createCycle(actor, body),
);
ep(r, "get", "/appraisal-cycles/:id/board", HR, null, ({ actor, id }) =>
  appraisal.cycleBoard(actor, id),
);
ep(
  r,
  "post",
  "/appraisal-cycles/:id/assign",
  HR,
  z.object({
    staffUserId: z.string(),
    reviewerId: z.string(),
    goals: z
      .array(z.object({ title: z.string().max(160), weight: z.number() }))
      .min(1)
      .max(8),
  }),
  ({ actor, id, body }) => appraisal.assign(actor, id, body),
);
ep(
  r,
  "post",
  "/appraisal-cycles/:id/close",
  HR,
  null,
  ({ actor, id }) => appraisal.closeCycle(actor, id),
  200,
);

// HRM-004 personnel files
ep(r, "get", "/files/health", HR, null, ({ actor }) => fileHealth(actor));
ep(r, "get", "/files/:id", STAFF, null, ({ actor, id }) => fileOf(actor, id));
ep(
  r,
  "post",
  "/files/:id/documents",
  HR,
  z.object({
    category: z.string(),
    title: z.string().max(150),
    fileUrl: z.string().max(500),
    confidential: z.boolean().optional(),
    expiresAt: iso.nullable().optional(),
  }),
  ({ actor, id, body }) => addDocument(actor, id, body),
);
ep(r, "post", "/documents/:id/supersede", HR, null, ({ actor, id }) => supersede(actor, id), 200);
ep(r, "get", "/files/:id/access-log", HR, null, ({ actor, id }) => accessLog(actor, id));

// HRM-005 / HRM-019 contracts and renewals
ep(r, "get", "/contracts/expiring", HR, null, ({ actor }) => expiryBoard(actor));
ep(
  r,
  "post",
  "/contracts/expire-due",
  HR,
  null,
  async () => ({ expired: await expireContracts() }),
  200,
);
ep(r, "get", "/people/:id/contracts", STAFF, null, ({ actor, id }) => contractsOf(actor, id));
ep(
  r,
  "post",
  "/people/:id/contracts",
  HR,
  z.object({
    contractType: z.string(),
    startDate: iso,
    endDate: iso.nullable().optional(),
    noticeDays: z.number().int(),
    terms: z.string().max(3000).optional(),
  }),
  ({ actor, id, body }) => createContract(actor, id, body),
);
ep(
  r,
  "post",
  "/contracts/:id/end",
  HR,
  z.object({ reason: z.string().max(300) }),
  ({ actor, id, body }) => endContract(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/contracts/:id/renewals",
  HR,
  z.object({
    proposedEndDate: iso,
    proposedType: z.string().optional(),
    recommendation: z.string().max(1000),
  }),
  ({ actor, id, body }) => proposeRenewal(actor, id, body),
);
ep(r, "get", "/renewals", HR, null, ({ actor, q }) => renewals(actor, q("status") ?? "proposed"));
ep(
  r,
  "post",
  "/renewals/:id/decide",
  HR,
  z.object({ approve: z.boolean(), note: z.string().max(400).optional() }),
  ({ actor, id, body }) => decideRenewal(actor, id, body.approve, body.note),
  200,
);

// HRM-011 department assignments
ep(r, "get", "/departments/roster", HR, null, ({ actor }) => departmentRoster(actor));
ep(r, "get", "/people/:id/assignments", STAFF, null, ({ actor, id }) => assignmentsOf(actor, id));
ep(
  r,
  "post",
  "/people/:id/assignments",
  HR,
  z.object({
    departmentId: z.string(),
    positionTitle: z.string().max(120),
    isPrimary: z.boolean(),
    startDate: iso,
    endDate: iso.nullable().optional(),
    reason: z.string().max(300).optional(),
  }),
  ({ actor, id, body }) => assignDept(actor, id, body),
);
ep(
  r,
  "post",
  "/assignments/:id/end",
  HR,
  z.object({ endDate: iso, reason: z.string().max(300) }),
  ({ actor, id, body }) => endAssignment(actor, id, body.endDate, body.reason),
  200,
);
ep(r, "get", "/department-options", HR, null, async () =>
  (await import("../lib/prisma.js")).prisma.department.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  }),
);

// HRM-020 offboarding and HRM-022 assets
ep(r, "get", "/offboarding", HR, null, ({ actor }) => exit.openOffboardings(actor));
ep(r, "get", "/people/:id/offboarding", STAFF, null, ({ actor, id }) => exit.board(actor, id));
ep(
  r,
  "post",
  "/people/:id/offboarding",
  HR,
  z.object({ lastDay: iso, reason: z.string() }),
  ({ actor, id, body }) => exit.start(actor, id, body),
);
ep(
  r,
  "post",
  "/people/:id/offboarding/exit-interview",
  HR,
  z.object({ notes: z.string().max(4000) }),
  ({ actor, id, body }) => exit.recordExitInterview(actor, id, body.notes),
  200,
);
ep(
  r,
  "post",
  "/people/:id/offboarding/complete",
  HR,
  null,
  ({ actor, id }) => exit.complete(actor, id),
  200,
);
ep(r, "get", "/assets/outstanding", HR, null, ({ actor }) => exit.outstandingAssets(actor));
ep(r, "get", "/people/:id/assets", STAFF, null, ({ actor, id }) => exit.assetsOf(actor, id));
ep(
  r,
  "post",
  "/people/:id/assets",
  HR,
  z.object({
    assetName: z.string().max(120),
    assetTag: z.string().max(30),
    note: z.string().max(300).optional(),
  }),
  ({ actor, id, body }) => exit.assignAsset(actor, id, body),
);
ep(
  r,
  "post",
  "/assets/:id/return",
  HR,
  z.object({ condition: z.string(), note: z.string().max(300).optional() }),
  ({ actor, id, body }) => exit.returnAsset(actor, id, body),
  200,
);

// HRM-027 grievances
ep(r, "get", "/grievances/mine", STAFF, null, ({ actor }) => grievance.mine(actor.id));
ep(
  r,
  "post",
  "/grievances",
  STAFF,
  z.object({
    category: z.string(),
    summary: z.string().max(160),
    detail: z.string().max(4000),
    againstUserId: z.string().nullable().optional(),
  }),
  ({ actor, body }) => grievance.raise(actor, body),
);
ep(
  r,
  "post",
  "/grievances/:id/withdraw",
  STAFF,
  null,
  ({ actor, id }) => grievance.withdrawMine(actor, id),
  200,
);
ep(r, "get", "/grievances", ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], null, ({ actor, q }) =>
  grievance.queue(actor, q("status")),
);
ep(r, "get", "/grievances/:id", ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"], null, ({ actor, id }) =>
  grievance.detail(actor, id),
);
ep(
  r,
  "post",
  "/grievances/:id/assign",
  ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({ assigneeId: z.string() }),
  ({ actor, id, body }) => grievance.assign(actor, id, body.assigneeId),
  200,
);
ep(
  r,
  "post",
  "/grievances/:id/move",
  ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({ to: z.string(), note: z.string().max(3000), visibleToRaiser: z.boolean().optional() }),
  ({ actor, id, body }) =>
    grievance.move(actor, id, body.to, body.note, body.visibleToRaiser ?? true),
  200,
);
ep(
  r,
  "post",
  "/grievances/:id/notes",
  ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({ note: z.string().max(3000), visibleToRaiser: z.boolean() }),
  ({ actor, id, body }) => grievance.addNote(actor, id, body.note, body.visibleToRaiser),
);

// HRM-001/004/011/013/014 — workforce analytics for the HR desk
ep(r, "get", "/analytics", HR, null, ({ actor, q }) => workforce(actor, Number(q("days")) || 90));
