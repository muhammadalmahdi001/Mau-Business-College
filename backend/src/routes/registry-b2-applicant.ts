// B2 applicant journey routes — /api/registry-b2-applicant
//  Applicant (role APPLICANT): /me/...   Staff (admissions roles): /staff/..., /applications/:id/...
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ADM_STAFF_ROLES } from "../lib/adm-common.js";
import { dashboard, timeline, applicationSummary } from "../lib/applicant-dashboard-service.js";
import {
  myDocumentStatus,
  staffDocumentStatus,
  reviewDocument,
} from "../lib/applicant-document-status-service.js";
import {
  raiseRequest,
  myRequests,
  answerItem,
  staffRequests,
  reviewItem,
  closeRequest,
  cancelRequest,
  openRequestsDesk,
  sendDueReminders,
} from "../lib/missing-information-request-service.js";
import {
  previewOffer,
  issueOffer,
  withdrawOffer,
  offersForApplication,
  offerDesk,
  myOffer,
  respond,
  expireLapsedOffers,
} from "../lib/admission-offer-service.js";
import { capacityBoard, setCapacity, waitlist } from "../lib/programme-intake-capacity-service.js";
import {
  fileAppeal,
  myAppeals,
  withdrawMyAppeal,
  appealQueue,
  appealDetail,
  moveAppeal,
} from "../lib/admission-appeal-service.js";
import { getPrefs, savePrefs } from "../lib/applicant-comm-preference-service.js";
import {
  inbox,
  markRead,
  replyToAdmissions,
  staffThread,
  staffSend,
  unansweredInbound,
} from "../lib/application-correspondence-service.js";
import {
  requestCorrection,
  myCorrections,
  withdrawCorrection,
  correctionQueue,
  decideCorrection,
} from "../lib/applicant-correction-service.js";
import {
  categories,
  openRequest,
  myRequests as mySupport,
  applicantReply,
  staffReply,
  closeRequest as closeSupport,
  supportDesk,
} from "../lib/applicant-support-request-service.js";
import {
  closeApplication,
  myClosure,
  retentionDesk,
  markPurgeReviewed,
} from "../lib/application-closure-service.js";
import { applicantFile, searchApplicants } from "../lib/applicant-file-service.js";
import { overview as admissionsOverview } from "../lib/adm-funnel-service.js";

export const registryB2ApplicantRouter = Router();
const r = registryB2ApplicantRouter;
const APPLICANT = ["APPLICANT"] as const;
const STAFF = ADM_STAFF_ROLES;
const DECIDERS = ["REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;

// APP-001/002 dashboard, timeline, summary
ep(r, "get", "/me/dashboard", APPLICANT, null, ({ actor }) => dashboard(actor.id));
ep(r, "get", "/me/applications/:id/timeline", APPLICANT, null, ({ actor, id }) =>
  timeline(actor.id, id),
);
ep(r, "get", "/me/applications/:id/summary", APPLICANT, null, ({ actor, id }) =>
  applicationSummary(actor.id, id),
);

// APP-004 document status
ep(r, "get", "/me/applications/:id/documents", APPLICANT, null, ({ actor, id }) =>
  myDocumentStatus(actor.id, id),
);
ep(r, "get", "/applications/:id/documents", STAFF, null, ({ id }) => staffDocumentStatus(id));
ep(
  r,
  "post",
  "/documents/:id/review",
  STAFF,
  z.object({ status: z.string(), reason: z.string().max(400).optional() }),
  ({ actor, id, body }) => reviewDocument(actor, id, body),
);

// ADS-006 / APP-005 information requests
ep(r, "get", "/me/applications/:id/info-requests", APPLICANT, null, ({ actor, id }) =>
  myRequests(actor.id, id),
);
ep(
  r,
  "post",
  "/me/info-items/:id/answer",
  APPLICANT,
  z.object({ response: z.string().max(2000).optional(), documentId: z.string().optional() }),
  ({ actor, id, body }) => answerItem(actor.id, id, body),
  200,
);
ep(r, "get", "/info-requests/desk", STAFF, null, () => openRequestsDesk());
ep(r, "get", "/applications/:id/info-requests", STAFF, null, ({ id }) => staffRequests(id));
ep(
  r,
  "post",
  "/applications/:id/info-requests",
  STAFF,
  z.object({
    note: z.string().max(1000).optional(),
    dueAt: z.string().optional(),
    items: z.array(
      z.object({
        kind: z.string(),
        label: z.string().max(200),
        detail: z.string().max(500).optional(),
      }),
    ),
  }),
  ({ actor, id, body }) => raiseRequest(actor, id, body),
);
ep(
  r,
  "post",
  "/info-items/:id/review",
  STAFF,
  z.object({ accept: z.boolean(), note: z.string().max(500).optional() }),
  ({ actor, id, body }) => reviewItem(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/info-requests/:id/close",
  STAFF,
  null,
  ({ actor, id }) => closeRequest(actor, id),
  200,
);
ep(
  r,
  "post",
  "/info-requests/:id/cancel",
  STAFF,
  z.object({ reason: z.string().max(300) }),
  ({ actor, id, body }) => cancelRequest(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/info-requests/remind",
  DECIDERS,
  null,
  async () => ({ reminded: await sendDueReminders() }),
  200,
);

// ADS-009/010 offers, APP-006/007 applicant response
const issueBody = z.object({
  intakeKey: z.string(),
  conditions: z.array(z.string().max(300)).max(10).optional(),
  expiresAt: z.string().optional(),
  overrideReason: z.string().max(500).optional(),
});
ep(r, "get", "/offers/desk", STAFF, null, () => offerDesk());
ep(r, "get", "/applications/:id/offers", STAFF, null, ({ id }) => offersForApplication(id));
ep(
  r,
  "post",
  "/applications/:id/offers/preview",
  STAFF,
  issueBody,
  ({ actor, id, body }) => previewOffer(actor, id, body),
  200,
);
ep(r, "post", "/applications/:id/offers", STAFF, issueBody, ({ actor, id, body }) =>
  issueOffer(actor, id, body),
);
ep(
  r,
  "post",
  "/offers/:id/withdraw",
  STAFF,
  z.object({ reason: z.string().max(400) }),
  ({ actor, id, body }) => withdrawOffer(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/offers/expire-lapsed",
  DECIDERS,
  null,
  async () => ({ expired: await expireLapsedOffers() }),
  200,
);
ep(r, "get", "/me/applications/:id/offer", APPLICANT, null, ({ actor, id }) =>
  myOffer(actor.id, id),
);
ep(
  r,
  "post",
  "/me/offers/:id/respond",
  APPLICANT,
  z.object({ decision: z.string(), note: z.string().max(400).optional() }),
  ({ actor, id, body }) => respond(actor.id, id, body.decision, body.note),
  200,
);

// ADS-015 capacity
ep(r, "get", "/capacity", STAFF, null, () => capacityBoard());
ep(
  r,
  "put",
  "/capacity",
  DECIDERS,
  z.object({
    programmeId: z.string(),
    intakeKey: z.string(),
    capacity: z.number().int(),
    note: z.string().max(300).optional(),
  }),
  ({ actor, body }) =>
    setCapacity(actor, body.programmeId, body.intakeKey, body.capacity, body.note),
);
ep(r, "get", "/capacity/waitlist/:id", STAFF, null, ({ id }) => waitlist(id));

// ADS-019 appeals
ep(r, "get", "/me/applications/:id/appeals", APPLICANT, null, ({ actor, id }) =>
  myAppeals(actor.id, id),
);
ep(
  r,
  "post",
  "/me/applications/:id/appeals",
  APPLICANT,
  z.object({ grounds: z.string().max(3000) }),
  ({ actor, id, body }) => fileAppeal(actor.id, id, body.grounds),
);
ep(
  r,
  "post",
  "/me/appeals/:id/withdraw",
  APPLICANT,
  null,
  ({ actor, id }) => withdrawMyAppeal(actor.id, id),
  200,
);
ep(r, "get", "/appeals", DECIDERS, null, ({ q }) => appealQueue(q("status")));
ep(r, "get", "/appeals/:id", DECIDERS, null, ({ id }) => appealDetail(id));
ep(
  r,
  "post",
  "/appeals/:id/move",
  DECIDERS,
  z.object({ to: z.string(), note: z.string().max(2000) }),
  ({ actor, id, body }) => moveAppeal(actor, id, body.to, body.note),
  200,
);

// APP-008 contact preferences
const prefsBody = z.object({
  emailEnabled: z.boolean(),
  smsEnabled: z.boolean(),
  statusUpdates: z.boolean(),
  offers: z.boolean(),
  reminders: z.boolean(),
});
ep(r, "get", "/me/preferences", APPLICANT, null, ({ actor }) => getPrefs(actor.id));
ep(r, "put", "/me/preferences", APPLICANT, prefsBody, ({ actor, body }) =>
  savePrefs(actor.id, body),
);

// APP-009 correspondence
ep(r, "get", "/me/applications/:id/messages", APPLICANT, null, ({ actor, id }) =>
  inbox(actor.id, id),
);
ep(
  r,
  "post",
  "/me/messages/:id/read",
  APPLICANT,
  null,
  ({ actor, id }) => markRead(actor.id, id),
  200,
);
ep(
  r,
  "post",
  "/me/applications/:id/messages",
  APPLICANT,
  z.object({ subject: z.string().max(150).optional(), body: z.string().max(3000) }),
  ({ actor, id, body }) => replyToAdmissions(actor.id, id, body.subject ?? "", body.body),
);
ep(r, "get", "/messages/unanswered", STAFF, null, () => unansweredInbound());
ep(r, "get", "/applications/:id/messages", STAFF, null, ({ id }) => staffThread(id));
ep(
  r,
  "post",
  "/applications/:id/messages",
  STAFF,
  z.object({ subject: z.string().max(150), body: z.string().max(4000) }),
  ({ actor, id, body }) => staffSend(actor, id, body.subject, body.body),
);

// APP-011 corrections
ep(r, "get", "/me/applications/:id/corrections", APPLICANT, null, ({ actor, id }) =>
  myCorrections(actor.id, id),
);
ep(
  r,
  "post",
  "/me/applications/:id/corrections",
  APPLICANT,
  z.object({ field: z.string(), newValue: z.string().max(200), reason: z.string().max(400) }),
  ({ actor, id, body }) => requestCorrection(actor.id, id, body),
);
ep(
  r,
  "post",
  "/me/corrections/:id/withdraw",
  APPLICANT,
  null,
  ({ actor, id }) => withdrawCorrection(actor.id, id),
  200,
);
ep(r, "get", "/corrections/queue", STAFF, null, () => correctionQueue());
ep(
  r,
  "post",
  "/corrections/:id/decide",
  STAFF,
  z.object({ approve: z.boolean(), note: z.string().max(400).optional() }),
  ({ actor, id, body }) => decideCorrection(actor, id, body.approve, body.note),
  200,
);

// APP-012 support
ep(r, "get", "/support/categories", [], null, () => categories());
ep(r, "get", "/me/support", APPLICANT, null, ({ actor }) => mySupport(actor.id));
ep(
  r,
  "post",
  "/me/support",
  APPLICANT,
  z.object({
    category: z.string(),
    subject: z.string().max(150),
    body: z.string().max(3000),
    applicationId: z.string().optional(),
  }),
  ({ actor, body }) => openRequest(actor.id, body),
);
ep(
  r,
  "post",
  "/me/support/:id/reply",
  APPLICANT,
  z.object({ body: z.string().max(3000) }),
  ({ actor, id, body }) => applicantReply(actor.id, id, body.body),
);
ep(
  r,
  "post",
  "/me/support/:id/close",
  APPLICANT,
  null,
  ({ actor, id }) => closeSupport(actor, id),
  200,
);
ep(r, "get", "/support/desk", STAFF, null, () => supportDesk());
ep(
  r,
  "post",
  "/support/:id/reply",
  STAFF,
  z.object({ body: z.string().max(3000) }),
  ({ actor, id, body }) => staffReply(actor, id, body.body),
);
ep(r, "post", "/support/:id/close", STAFF, null, ({ actor, id }) => closeSupport(actor, id), 200);

// APP-013 closure & retention
ep(r, "get", "/me/applications/:id/closure", APPLICANT, null, ({ actor, id }) =>
  myClosure(actor.id, id),
);
ep(
  r,
  "post",
  "/me/applications/:id/withdraw",
  APPLICANT,
  z.object({ reason: z.string().max(400) }),
  ({ actor, id, body }) =>
    closeApplication(actor, id, { kind: "withdrawn_by_applicant", reason: body.reason }),
);
ep(
  r,
  "post",
  "/applications/:id/close",
  DECIDERS,
  z.object({ kind: z.string(), reason: z.string().max(400) }),
  ({ actor, id, body }) => closeApplication(actor, id, body),
);
ep(r, "get", "/retention", DECIDERS, null, () => retentionDesk());
ep(
  r,
  "post",
  "/retention/:id/reviewed",
  DECIDERS,
  null,
  ({ actor, id }) => markPurgeReviewed(actor, id),
  200,
);

// staff applicant file
ep(r, "get", "/staff/search", STAFF, null, ({ q }) => searchApplicants(q("q") ?? ""));
ep(r, "get", "/applications/:id/file", STAFF, null, ({ id }) => applicantFile(id));

// ADS-006/009/010, APP-006/008 — admissions desk overview (funnel, offers, seats, appeals, waiting list)
ep(registryB2ApplicantRouter, "get", "/overview", STAFF, null, () => admissionsOverview());
