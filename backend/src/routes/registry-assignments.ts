// A33 ASN006,007,014,015,022,023,028,032,034,035,039,040,041,042,044,045,051,055 — mounted at /api/registry-assignments.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, OFFICE, OVERSIGHT, sendError } from "./a33-route-kit.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { listObjectives, setObjectives } from "../lib/assignment-objectives-service.js";
import {
  addAttachment,
  listAttachments,
  removeAttachment,
} from "../lib/assignment-attachment-service.js";
import {
  attachAudioToSubmission,
  listAudioForSubmission,
} from "../lib/assignment-audio-submission-service.js";
import {
  attachVideoToSubmission,
  listVideoForSubmission,
} from "../lib/assignment-video-submission-service.js";
import {
  decideLateRequest,
  lateQueue,
  myLateRequests,
  requestLateAcceptance,
} from "../lib/assignment-late-approval-service.js";
import { discardDraft, loadDraft, saveDraft } from "../lib/assignment-draft-service.js";
import { withdrawSubmission, withdrawalsFor } from "../lib/assignment-withdrawal-service.js";
import {
  groupAuthStatus,
  pendingForMe,
  requestAuthorizations,
  respondToAuthorization,
} from "../lib/assignment-group-authorization-service.js";
import {
  blindStatus,
  revealNames,
  setBlindMarking,
} from "../lib/assignment-blind-marking-service.js";
import { setAnonymousMarkers } from "../lib/assignment-anonymous-marking-service.js";
import { getGuide, markWithGuide, saveGuide } from "../lib/assignment-marking-guide-service.js";
import {
  addInlineComment,
  commentsFor,
  removeInlineComment,
  resolveComment,
} from "../lib/assignment-inline-feedback-service.js";
import { addAudioFeedback, listAudioFeedback } from "../lib/assignment-audio-feedback-service.js";
import { addVideoFeedback, listVideoFeedback } from "../lib/assignment-video-feedback-service.js";
import {
  allocateAssignment,
  myAssignmentAllocations,
  reallocateWork,
} from "../lib/assignment-marking-allocation-service.js";
import {
  disagreements,
  doubleMarksFor,
  recordDoubleMark,
} from "../lib/assignment-double-marking-service.js";
import { exportSubmissionsCsv } from "../lib/assignment-export-service.js";
import {
  listRetentionPolicies,
  retentionRuns,
  runRetention,
  setRetentionPolicy,
} from "../lib/assignment-retention-service.js";

export const registryAssignmentsRouter = Router();
const TEACH = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;
const SEE = [...TEACH, ...OVERSIGHT] as const;
const STU = ["STUDENT"] as const;
const media = z.object({
  mediaAssetId: z.string(),
  durationSeconds: z.number().min(1),
  transcript: z.string().max(20000).nullish(),
});
// ASN006
ep(
  registryAssignmentsRouter,
  "put",
  "/assignments/:id/objectives",
  TEACH,
  z.object({
    items: z
      .array(z.object({ text: z.string().max(400), outcomeCode: z.string().max(30).nullish() }))
      .min(1)
      .max(12),
  }),
  async ({ id, body, actor }) => setObjectives(id, body.items, actor),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/assignments/:id/objectives",
  [],
  null,
  async ({ id, actor }) => listObjectives(id, actor),
);
// ASN007
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/attachments",
  TEACH,
  z.object({ kind: z.enum(["file", "link"]), name: z.string().max(160), ref: z.string().max(600) }),
  async ({ id, body, actor }) => addAttachment(id, body, actor),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/assignments/:id/attachments",
  [],
  null,
  async ({ id, actor }) => listAttachments(id, actor),
);
ep(registryAssignmentsRouter, "delete", "/attachments/:id", TEACH, null, async ({ id, actor }) =>
  removeAttachment(id, actor),
);
// ASN014 / ASN015
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/audio",
  STU,
  media,
  async ({ id, body, actor }) => attachAudioToSubmission({ assignmentId: id, ...body }, actor.id),
);
ep(registryAssignmentsRouter, "get", "/submissions/:id/audio", [], null, async ({ id, actor }) =>
  listAudioForSubmission(id, actor),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/video",
  STU,
  media,
  async ({ id, body, actor }) => attachVideoToSubmission({ assignmentId: id, ...body }, actor.id),
);
ep(registryAssignmentsRouter, "get", "/submissions/:id/video", [], null, async ({ id, actor }) =>
  listVideoForSubmission(id, actor),
);
// ASN022
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/late-request",
  STU,
  z.object({ reason: z.string().max(1000), evidenceNote: z.string().max(500).nullish() }),
  async ({ id, body, actor }) => requestLateAcceptance(id, body, actor.id),
);
ep(registryAssignmentsRouter, "get", "/late-requests/mine", STU, null, async ({ actor }) =>
  myLateRequests(actor.id),
);
ep(registryAssignmentsRouter, "get", "/late-requests", SEE, null, async ({ q }) =>
  lateQueue({ assignmentId: q("assignmentId"), status: q("status"), tier: q("tier") }),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/late-requests/:id/decide",
  TEACH,
  z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }),
  async ({ id, body, actor }) => decideLateRequest(id, body.approve, body.note ?? null, actor),
  200,
);
// ASN023
ep(
  registryAssignmentsRouter,
  "put",
  "/assignments/:id/draft-copy",
  STU,
  z.object({
    text: z.string().max(200000).nullish(),
    fileAssetIds: z.array(z.string()).max(20).nullish(),
    expectedRevision: z.number().int().nullish(),
  }),
  async ({ id, body, actor }) =>
    saveDraft(
      id,
      {
        text: body.text ?? null,
        fileAssetIds: body.fileAssetIds ?? [],
        expectedRevision: body.expectedRevision ?? null,
      },
      actor.id,
    ),
  200,
);
ep(
  registryAssignmentsRouter,
  "get",
  "/assignments/:id/draft-copy",
  STU,
  null,
  async ({ id, actor }) => loadDraft(id, actor.id),
);
ep(
  registryAssignmentsRouter,
  "delete",
  "/assignments/:id/draft-copy",
  STU,
  null,
  async ({ id, actor }) => discardDraft(id, actor.id),
);
// ASN028
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/withdraw",
  STU,
  z.object({ reason: z.string().max(300) }),
  async ({ id, body, actor }) => withdrawSubmission(id, body.reason, actor.id),
  200,
);
ep(registryAssignmentsRouter, "get", "/assignments/:id/withdrawals", SEE, null, async ({ id }) =>
  withdrawalsFor(id),
);
// ASN032
ep(
  registryAssignmentsRouter,
  "post",
  "/groups/:id/authorizations",
  STU,
  null,
  async ({ id, actor }) => requestAuthorizations(id, actor.id),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/groups/:id/authorizations",
  STU,
  null,
  async ({ id, actor }) => groupAuthStatus(id, actor.id),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/groups/:id/authorizations/respond",
  STU,
  z.object({ submitterUserId: z.string(), authorize: z.boolean() }),
  async ({ id, body, actor }) =>
    respondToAuthorization(id, body.submitterUserId, actor.id, body.authorize),
  200,
);
ep(registryAssignmentsRouter, "get", "/authorizations/pending", STU, null, async ({ actor }) =>
  pendingForMe(actor.id),
);
// ASN034 / ASN035
ep(
  registryAssignmentsRouter,
  "put",
  "/assignments/:id/blind",
  TEACH,
  z.object({ blind: z.boolean() }),
  async ({ id, body, actor }) => setBlindMarking(id, body.blind, actor),
  200,
);
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/blind/reveal",
  TEACH,
  null,
  async ({ id, actor }) => revealNames(id, actor),
  200,
);
ep(registryAssignmentsRouter, "get", "/assignments/:id/marking-mode", SEE, null, async ({ id }) =>
  blindStatus(id),
);
ep(
  registryAssignmentsRouter,
  "put",
  "/assignments/:id/anonymous-markers",
  TEACH,
  z.object({ anonymous: z.boolean() }),
  async ({ id, body, actor }) => setAnonymousMarkers(id, body.anonymous, actor),
  200,
);
// ASN039
ep(
  registryAssignmentsRouter,
  "put",
  "/assignments/:id/guide",
  TEACH,
  z.object({
    items: z
      .array(
        z.object({
          id: z.string().max(20),
          text: z.string().max(300),
          marks: z.number(),
          guidance: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(40),
  }),
  async ({ id, body, actor }) => saveGuide(id, body.items, actor),
  200,
);
ep(registryAssignmentsRouter, "get", "/assignments/:id/guide", SEE, null, async ({ id }) =>
  getGuide(id),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/mark-guide",
  TEACH,
  z.object({
    awards: z.array(z.object({ id: z.string(), marks: z.number() })).min(1),
    feedback: z.string().max(5000).nullish(),
  }),
  async ({ id, body, actor }) => markWithGuide(id, body.awards, body.feedback ?? null, actor),
  200,
);
// ASN040
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/inline-comments",
  TEACH,
  z.object({ start: z.number().int(), end: z.number().int(), comment: z.string().max(1000) }),
  async ({ id, body, actor }) => addInlineComment(id, body, actor),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/submissions/:id/inline-comments",
  [],
  null,
  async ({ id, actor }) => commentsFor(id, actor),
);
ep(
  registryAssignmentsRouter,
  "delete",
  "/inline-comments/:id",
  TEACH,
  null,
  async ({ id, actor }) => removeInlineComment(id, actor),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/inline-comments/:id/resolve",
  STU,
  z.object({ resolved: z.boolean() }),
  async ({ id, body, actor }) => resolveComment(id, actor.id, body.resolved),
  200,
);
// ASN041 / ASN042
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/audio-feedback",
  TEACH,
  z.object({
    mediaAssetId: z.string(),
    durationSeconds: z.number().min(1),
    note: z.string().max(500).nullish(),
  }),
  async ({ id, body, actor }) => addAudioFeedback(id, body, actor),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/submissions/:id/audio-feedback",
  [],
  null,
  async ({ id, actor }) => listAudioFeedback(id, actor),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/video-feedback",
  TEACH,
  z.object({
    mediaAssetId: z.string(),
    durationSeconds: z.number().min(1),
    note: z.string().max(500).nullish(),
  }),
  async ({ id, body, actor }) => addVideoFeedback(id, body, actor),
);
ep(
  registryAssignmentsRouter,
  "get",
  "/submissions/:id/video-feedback",
  [],
  null,
  async ({ id, actor }) => listVideoFeedback(id, actor),
);
// ASN044 / ASN045
ep(
  registryAssignmentsRouter,
  "post",
  "/assignments/:id/allocate",
  [...TEACH, "DEPARTMENT_HEAD"],
  z.object({ markers: z.array(z.string()).min(1).max(40), secondMarkPercent: z.number().int() }),
  async ({ id, body, actor }) =>
    allocateAssignment(id, body.markers, body.secondMarkPercent, actor),
  200,
);
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/reallocate",
  TEACH,
  z.object({ role: z.enum(["first", "second"]), toMarkerId: z.string() }),
  async ({ id, body, actor }) => reallocateWork(id, body.role, body.toMarkerId, actor),
  200,
);
ep(registryAssignmentsRouter, "get", "/allocations/mine", TEACH, null, async ({ q, actor }) =>
  myAssignmentAllocations(actor.id, q("assignmentId")),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/submissions/:id/double-mark",
  TEACH,
  z.object({
    markerNumber: z.number().int(),
    score: z.number(),
    feedback: z.string().max(3000).nullish(),
  }),
  async ({ id, body, actor }) => recordDoubleMark(id, body, actor),
  200,
);
ep(registryAssignmentsRouter, "get", "/submissions/:id/double-mark", SEE, null, async ({ id }) =>
  doubleMarksFor(id),
);
ep(registryAssignmentsRouter, "get", "/assignments/:id/disagreements", SEE, null, async ({ id }) =>
  disagreements(id),
);
// ASN051
registryAssignmentsRouter.get(
  "/assignments/:id/export.csv",
  requireAuth,
  requireRole(...(TEACH as unknown as never[])),
  async (req: any, res) => {
    try {
      const r = await exportSubmissionsCsv(req.params.id, { id: req.user.id, role: req.user.role });
      res.setHeader("Content-Disposition", `attachment; filename="${r.filename}"`);
      res.type("text/csv").send(r.csv);
    } catch (e) {
      sendError(res, e);
    }
  },
);
// ASN055
ep(
  registryAssignmentsRouter,
  "put",
  "/retention",
  OFFICE,
  z.object({
    courseId: z.string().nullish(),
    assignmentId: z.string().nullish(),
    retainMonths: z.number().int(),
    action: z.string(),
    legalHold: z.boolean().optional(),
  }),
  async ({ body, actor }) => setRetentionPolicy(body, actor.id),
  200,
);
ep(registryAssignmentsRouter, "get", "/retention", [...OFFICE, ...OVERSIGHT], null, async () =>
  listRetentionPolicies(),
);
ep(
  registryAssignmentsRouter,
  "post",
  "/retention/:id/run",
  OFFICE,
  z.object({ dryRun: z.boolean() }),
  async ({ id, body, actor }) => runRetention(id, body.dryRun, actor.id),
  200,
);
ep(
  registryAssignmentsRouter,
  "get",
  "/retention/:id/runs",
  [...OFFICE, ...OVERSIGHT],
  null,
  async ({ id }) => retentionRuns(id),
);
