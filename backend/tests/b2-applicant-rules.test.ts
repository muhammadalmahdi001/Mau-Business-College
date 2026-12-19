import test from "node:test";
import assert from "node:assert/strict";
import { buildSteps, nextAction } from "../src/lib/applicant-progress-rules.js";
import {
  requiredDocuments,
  documentStatus,
  reviewProblem,
} from "../src/lib/applicant-document-rules.js";
import {
  validateNewRequest,
  answerProblem,
  reminderDue,
  requestStatusFromItems,
  canClose,
} from "../src/lib/info-request-rules.js";
import {
  offerProblem,
  respondProblem,
  renderLetter,
  nextIntakeKeys,
} from "../src/lib/admission-offer-rules.js";
import {
  capacityVerdict,
  overrideProblem,
  rankWaitlist,
} from "../src/lib/intake-capacity-rules.js";
import {
  fileProblem,
  reviewerProblem,
  transitionProblem,
} from "../src/lib/admission-appeal-rules.js";
import { channelsFor, DEFAULT_PREFS } from "../src/lib/comm-preference-rules.js";
import { validateCorrection, requestProblem } from "../src/lib/applicant-correction-rules.js";
import {
  closureProblem,
  retainUntil,
  purgeReviewDue,
} from "../src/lib/application-closure-rules.js";
import { slaState, newRequestProblem } from "../src/lib/applicant-support-rules.js";

const now = new Date("2027-01-10T10:00:00Z");
const base = {
  status: "SUBMITTED",
  missingRequiredDocs: 0,
  needsReplacementDocs: 0,
  openInfoRequests: 0,
  offerStatus: null,
  offerExpiresAt: null,
  closureKind: null,
  openAppeal: false,
  now,
};

test("next action prioritises info requests, then documents, then offer", () => {
  assert.equal(nextAction({ ...base, openInfoRequests: 1, missingRequiredDocs: 2 }).screen, "info");
  assert.equal(nextAction({ ...base, missingRequiredDocs: 2 }).screen, "documents");
  assert.equal(
    nextAction({
      ...base,
      status: "ADMITTED",
      offerStatus: "issued",
      offerExpiresAt: new Date("2027-01-12T10:00:00Z"),
    }).screen,
    "offer",
  );
  assert.equal(nextAction({ ...base, closureKind: "withdrawn_by_applicant" }).screen, "none");
});
test("steps mark documents current when missing and everything blocked when closed", () => {
  assert.equal(
    buildSteps({ ...base, missingRequiredDocs: 1 }).find((s) => s.id === "documents")!.state,
    "current",
  );
  const closed = buildSteps({ ...base, closureKind: "closed_by_staff" });
  assert.equal(closed.find((s) => s.id === "decision")!.state, "blocked");
});
test("document status uses the latest upload and its review", () => {
  const req = requiredDocuments({ priorLearningClaim: false });
  const d = (id: string, category: string, h: number) => ({
    id,
    category,
    uploadedAt: new Date(now.getTime() - h * 3600_000),
    verified: false,
  });
  const rows = documentStatus(
    req,
    [d("a", "id_document", 5), d("b", "id_document", 1)],
    [{ documentId: "b", status: "needs_replacement", reason: "blurry", createdAt: now }],
  );
  assert.equal(rows[0].status, "needs_replacement");
  assert.equal(rows[1].status, "missing");
  assert.ok(reviewProblem("needs_replacement", "") !== null);
  assert.equal(requiredDocuments({ priorLearningClaim: true }).length, 3);
});
test("info requests validate and remind", () => {
  assert.ok(validateNewRequest([], null, now));
  assert.ok(validateNewRequest([{ kind: "document", label: "ID" }], new Date("2026-01-01"), now));
  assert.equal(
    validateNewRequest([{ kind: "document", label: "Passport photo" }], null, now),
    null,
  );
  assert.ok(answerProblem({ kind: "document", status: "open" }, {}));
  assert.equal(
    reminderDue({
      status: "open",
      dueAt: new Date(now.getTime() + 86400_000),
      lastReminderAt: null,
      now,
    }),
    true,
  );
  assert.equal(
    reminderDue({
      status: "open",
      dueAt: new Date(now.getTime() + 86400_000),
      lastReminderAt: new Date(now.getTime() - 3600_000),
      now,
    }),
    false,
  );
  assert.equal(requestStatusFromItems([{ status: "accepted", kind: "field" }]), "answered");
  assert.ok(canClose([{ status: "answered", kind: "field" }]));
});
test("offers need admission, no live offer and a future reply date", () => {
  const ok = {
    applicationStatus: "ADMITTED",
    closed: false,
    activeOffer: false,
    intakeKey: "2027-SEP",
    expiresAt: new Date("2027-02-01"),
    now,
  };
  assert.equal(offerProblem(ok), null);
  assert.ok(offerProblem({ ...ok, applicationStatus: "SUBMITTED" }));
  assert.ok(offerProblem({ ...ok, activeOffer: true }));
  assert.ok(offerProblem({ ...ok, intakeKey: "2027-XYZ" }));
  assert.ok(
    respondProblem({
      offerStatus: "issued",
      expiresAt: new Date("2027-01-01"),
      now,
      decision: "accept",
    }),
  );
  assert.equal(nextIntakeKeys(new Date("2027-01-10"), 3)[0], "2027-JAN");
  const l = renderLetter({
    applicantName: "A B",
    refNumber: "R1",
    programmeName: "P",
    qualificationLevel: "L5",
    studyMode: "ONLINE",
    intakeKey: "2027-JAN",
    conditions: [],
    expiresAt: now,
    issuedAt: now,
    version: 1,
    collegeName: "C",
  });
  assert.match(l, /January 2027 intake/);
});
test("capacity verdicts and overrides", () => {
  assert.equal(capacityVerdict(10, 5).level, "ok");
  assert.equal(capacityVerdict(10, 9).level, "warn");
  assert.equal(capacityVerdict(10, 10, 1).level, "full");
  const full = capacityVerdict(10, 10, 1);
  assert.ok(overrideProblem(full, "long enough reason here", "ADMISSIONS_OFFICER", ["REGISTRAR"]));
  assert.ok(overrideProblem(full, "short", "REGISTRAR", ["REGISTRAR"]));
  assert.equal(overrideProblem(full, "long enough reason here", "REGISTRAR", ["REGISTRAR"]), null);
  assert.equal(rankWaitlist([{ createdAt: new Date(2) }, { createdAt: new Date(1) }])[0].rank, 1);
});
test("appeal rules: window, once only, reviewer independence", () => {
  const f = {
    status: "REJECTED",
    decidedAt: new Date("2027-01-01"),
    now,
    hasOpenAppeal: false,
    priorAppeals: 0,
    grounds: "x".repeat(40),
    closed: false,
  };
  assert.equal(fileProblem(f), null);
  assert.ok(fileProblem({ ...f, now: new Date("2027-03-01") }));
  assert.ok(fileProblem({ ...f, priorAppeals: 1 }));
  assert.ok(fileProblem({ ...f, status: "ADMITTED" }));
  assert.ok(reviewerProblem({ reviewerId: "u1", decisionById: "u1", filedById: "u2" }));
  assert.ok(transitionProblem("filed", "upheld", "long enough note"));
  assert.equal(transitionProblem("in_review", "upheld", "long enough note"), null);
});
test("contact preferences always keep the portal inbox", () => {
  assert.deepEqual(channelsFor(DEFAULT_PREFS, "status_updates", true, true), ["portal", "email"]);
  assert.deepEqual(
    channelsFor({ ...DEFAULT_PREFS, emailEnabled: false }, "status_updates", true, true),
    ["portal"],
  );
  assert.deepEqual(channelsFor({ ...DEFAULT_PREFS, smsEnabled: true }, "offers", true, true), [
    "portal",
    "email",
    "sms",
  ]);
  assert.deepEqual(
    channelsFor({ ...DEFAULT_PREFS, statusUpdates: false }, "status_updates", true, true),
    ["portal"],
  );
});
test("corrections validate by field", () => {
  assert.ok(validateCorrection("phone", "123"));
  assert.equal(validateCorrection("phone", "0712 345 678"), null);
  assert.ok(validateCorrection("kcseGrade", "Z"));
  assert.ok(validateCorrection("email", "a@b.c"));
  assert.ok(
    requestProblem({
      applicationStatus: "SUBMITTED",
      closed: false,
      field: "fullName",
      newValue: "Jane Doe",
      reason: "typo",
      oldValue: "Jane Doe",
      pendingForField: false,
    }),
  );
});
test("closure retention and review", () => {
  assert.equal(retainUntil(new Date("2027-01-31T00:00:00Z"), 12).getUTCFullYear(), 2028);
  assert.ok(
    closureProblem({
      kind: "closed_by_staff",
      reason: "x",
      alreadyClosed: false,
      status: "SUBMITTED",
      actorIsApplicant: false,
    }),
  );
  assert.ok(
    closureProblem({
      kind: "closed_by_staff",
      reason: "valid reason",
      alreadyClosed: false,
      status: "SUBMITTED",
      actorIsApplicant: true,
    }),
  );
  assert.equal(
    purgeReviewDue(
      { retainUntil: new Date("2027-01-01"), purgeReviewedAt: null, retentionMonths: 12 },
      now,
    ),
    true,
  );
  assert.equal(
    purgeReviewDue(
      { retainUntil: new Date("2027-01-01"), purgeReviewedAt: null, retentionMonths: 0 },
      now,
    ),
    false,
  );
});
test("support SLA", () => {
  assert.equal(
    slaState({
      createdAt: new Date(now.getTime() - 50 * 3600_000),
      firstResponseAt: null,
      status: "open",
      now,
    }).state,
    "breached",
  );
  assert.equal(
    slaState({
      createdAt: new Date(now.getTime() - 1 * 3600_000),
      firstResponseAt: null,
      status: "open",
      now,
    }).state,
    "ok",
  );
  assert.ok(newRequestProblem("nope", "Title", "long enough body"));
});
