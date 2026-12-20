// Server-side render tests for the Batch 4 React components. They render the pure *View components with real service outputs.
// Skipped automatically where react / react-dom are not installed (the host repo has them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor } from "./helpers";
const asr = actor("A1", "internal_assessor");
const stu = actor("L1", "student");
const qa = actor("Q1", "qa_officer");
const sys = actor("S1", "system_admin");
const trn = actor("T1", "trainer");
const ver = actor("V1", "internal_verifier");
const H = (c: string) => c.repeat(64);

declare const require: any;
async function env() {
  try {
    let R: any, S: any;
    try {
      R = require("react");
      S = require("react-dom/server");
    } catch {
      R = await import("react");
      S = await import("react-dom/server");
    }
    const C: any = await import("../src/frontend/components/b4/index");
    const render = (el: any) => S.renderToStaticMarkup(el);
    return { h: R.createElement, render, C };
  } catch {
    return null;
  }
}

test("UI: SubmissionReadinessView shows blocking items with text alternatives and an advisory note", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const result = call(
    "POE-SUB-001",
    {
      facts: {
        unitsTotal: 3,
        unitsWithAnyEvidence: 2,
        requiredCriteriaUnmapped: 4,
        requiredDeclarationsMissing: 1,
        folioSectionsIncomplete: 2,
        qualityWarningsUnreviewed: 3,
        openReturns: 1,
        evidenceStillDraft: 1,
        learnerConfirmedOwnWork: false,
      },
    },
    stu,
  );
  const html = e.render(e.h(e.C.SubmissionReadinessView, { result }));
  assert.match(html, /Not ready: 6 thing\(s\) to fix/);
  assert.match(html, /data-state="blocking"/);
  assert.match(html, /Must fix: /);
  assert.match(html, /2 advisory item\(s\) will not stop you submitting/);
  assert.match(html, /2 of 3 units/);
  const ok = e.render(
    e.h(e.C.SubmissionReadinessView, {
      result: call(
        "POE-SUB-001",
        {
          facts: {
            unitsTotal: 1,
            unitsWithAnyEvidence: 1,
            requiredCriteriaUnmapped: 0,
            requiredDeclarationsMissing: 0,
            folioSectionsIncomplete: 0,
            qualityWarningsUnreviewed: 0,
            openReturns: 0,
            evidenceStillDraft: 0,
            learnerConfirmedOwnWork: true,
          },
        },
        stu,
      ),
    }),
  );
  assert.match(ok, /Ready to submit/);
  assert.doesNotMatch(ok, /Must fix/);
});

test("UI: CriterionProgressView renders accessible progress bars, a table with row headers and the required-gap alert", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const c = (id: string, unitId: string, required: boolean, minItems: number) => ({
    id,
    unitId,
    code: id.toUpperCase(),
    required,
    minItems,
  });
  const result = call(
    "POE-CONT-003",
    {
      criteria: [c("c1", "U1", true, 2), c("c2", "U1", true, 1), c("c5", "U3", true, 1)],
      evidence: [
        { id: "e1", criterionIds: ["c1", "c2"], status: "accepted" },
        { id: "e2", criterionIds: ["c1"], status: "submitted" },
      ],
    },
    stu,
  );
  const html = e.render(e.h(e.C.CriterionProgressView, { result }));
  assert.match(html, /<progress id="unit-U1" max="100" value="100"/);
  assert.match(html, /U1: 2 of 2 criteria covered \(100%\)/);
  assert.match(html, /<th scope="row">C1<\/th><td>Enough evidence<\/td><td>2<\/td><td>1<\/td>/);
  assert.match(html, /<th scope="col">Criterion<\/th>/);
  assert.match(html, /Required criteria with no evidence yet: C5/);
  assert.match(html, /data-progress="not_started"/);
});

test("UI: DecisionHistoryView shows the timeline and warns loudly when the chain has been altered", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const d = (o: any = {}) => ({
    portfolioId: "P",
    criterionId: "c1",
    outcome: "not_yet_competent",
    decidedBy: "A1",
    rationale: "Evidence lacks labelling",
    kind: "initial",
    ...o,
  });
  const r1 = call("POE-ASSR-025", { history: [], next: d() }, asr);
  const r2 = call(
    "POE-ASSR-025",
    {
      history: [r1.appended],
      next: d({
        outcome: "competent",
        kind: "revision",
        reason: "Re-submitted photo shows the labels",
        decidedBy: "V1",
      }),
    },
    ver,
  );
  const html = e.render(e.h(e.C.DecisionHistoryView, { result: r2 }));
  assert.match(html, /Current outcome: <strong>competent<\/strong> \(1 revision\(s\)\)/);
  assert.match(html, /Decided <strong>not yet competent<\/strong> by A1/);
  assert.match(html, /Revised to <strong>competent<\/strong> by V1/);
  assert.doesNotMatch(html, /altered/);
  const forged = call(
    "POE-ASSR-025",
    { history: [{ ...r1.appended, payload: d({ outcome: "competent" }) }] },
    asr,
  );
  assert.match(
    e.render(e.h(e.C.DecisionHistoryView, { result: forged })),
    /role="alert">This history has been altered/,
  );
});

test("UI: ClarificationView shows the right controls to the right person and escapes hostile text", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const req = {
    id: "CR1",
    evidenceId: "E",
    learnerId: "L1",
    askedBy: "A1",
    question: "Which tool did you use?",
    askedAt: "2026-10-20T08:00:00Z",
    dueAt: "2026-10-25T00:00:00Z",
    status: "open",
  };
  const v = (props: any) =>
    e.render(
      e.h(e.C.ClarificationView, {
        request: req,
        overdue: false,
        hoursToDue: 63,
        currentUserId: "L1",
        ...props,
      }),
    );
  const learner = v({});
  assert.match(learner, /<textarea id="ans-CR1"/);
  assert.match(learner, /Send answer/);
  assert.match(learner, /Please reply within 63 hours/);
  assert.doesNotMatch(learner, /Close question/);
  assert.doesNotMatch(v({ currentUserId: "A1" }), /<textarea/);
  const answered = { ...req, status: "answered", answer: "A torque wrench" };
  assert.match(
    e.render(
      e.h(e.C.ClarificationView, {
        request: answered,
        overdue: false,
        hoursToDue: null,
        currentUserId: "A1",
      }),
    ),
    /Close question/,
  );
  assert.match(
    e.render(
      e.h(e.C.ClarificationView, {
        request: answered,
        overdue: false,
        hoursToDue: null,
        currentUserId: "L1",
      }),
    ),
    /<blockquote>A torque wrench<\/blockquote>/,
  );
  assert.match(v({ overdue: true }), /role="alert">This question is overdue/);
  const evil = e.render(
    e.h(e.C.ClarificationView, {
      request: { ...req, question: "<img src=x onerror=alert(1)>" },
      overdue: false,
      hoursToDue: 1,
      currentUserId: "A1",
    }),
  );
  assert.match(evil, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(evil, /<img src=x/);
});

test("UI: forms render labelled controls (return form, appeal form, caption checker, export buttons, SMS composer)", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const ret = e.render(
    e.h(e.C.EvidenceReturnForm, {
      evidence: { id: "E", status: "submitted", version: 1 },
      allowedReasonCodes: ["BLURRY_IMAGE", "INCOMPLETE"],
      returnsSoFar: 0,
      maxReturns: 3,
    }),
  );
  assert.match(ret, /Return for correction \(return 1 of 3\)/);
  assert.match(ret, /<legend>Reasons<\/legend>/);
  assert.match(ret, /blurry image/);
  assert.match(ret, /<label for="ret-ins">What should the learner correct\?<\/label>/);
  assert.match(ret, /aria-describedby="ret-help"/);
  assert.match(ret, /min="1" max="30"/);
  const ap = e.render(
    e.h(e.C.AppealEligibilityForm, {
      learnerId: "L1",
      decision: { id: "D" },
      allowedGrounds: ["procedural_error", "bias"],
      windowDays: 14,
      priorAppealsOnDecision: 0,
      requireInformalFirst: true,
    }),
  );
  assert.match(ap, /Grounds for your appeal/);
  assert.match(ap, /procedural error/);
  assert.match(ap, /already discussed this with my assessor/);
  assert.doesNotMatch(
    e.render(
      e.h(e.C.AppealEligibilityForm, {
        learnerId: "L1",
        decision: {},
        allowedGrounds: [],
        windowDays: 14,
        priorAppealsOnDecision: 0,
        requireInformalFirst: false,
      }),
    ),
    /already discussed/,
  );
  const cap = e.render(e.h(e.C.CaptionChecker, {}));
  assert.match(cap, /<label for="vtt">Caption file \(WebVTT\)<\/label>/);
  assert.match(cap, /disabled=""/);
  const exp = e.render(
    e.h(e.C.ReportExportButtons, {
      sheets: [],
      pdf: { title: "T", sections: [] },
      fileBaseName: "x",
    }),
  );
  assert.match(exp, /role="group" aria-label="Export this report"/);
  assert.match(exp, /Download spreadsheet \(\.xlsx\)/);
  assert.match(exp, /Download PDF/);
  const sms = e.render(e.h(e.C.SmsComposer, {}));
  assert.match(sms, /<label for="sms-msg">Message<\/label>/);
  assert.equal(e.render(e.h(e.C.SessionTimeoutBanner, { session: {}, policy: {} })), "");
});

test("UI: result views for sampling, workplace log, SMS stats, session banner, captions, PII masking and evidence date", async (t: any) => {
  const e = await env();
  if (!e) return t.skip("react not installed");
  const r = (id: string, outcome: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      portfolioId: `${id}${outcome}${i}`,
      assessorId: id,
      outcome,
    }));
  const fu = call(
    "POE-VER-027",
    {
      results: [
        ...r("A", "confirmed", 3),
        ...r("A", "amended", 1),
        ...r("B", "confirmed", 2),
        ...r("B", "overturned", 1),
      ],
      extendAtErrorPct: 20,
      fullReviewAtErrorPct: 40,
      asOf: "2026-10-22",
    },
    qa,
  );
  const s1 = e.render(e.h(e.C.SamplingFollowUpView, { result: fu }));
  assert.match(s1, /overall error rate 28\.6%/);
  assert.match(s1, /data-action="full_review"/);
  assert.match(s1, /Extend sample/);
  assert.match(s1, /2026-10-29/);
  const log = call(
    "POE-WORK-006",
    {
      entries: [
        { date: "2026-10-05", hours: 8, taskCodes: ["T1"], supervisorSignedOn: "2026-10-06" },
        { date: "2026-10-06", hours: 11, taskCodes: ["T1"] },
      ],
      asOf: "2026-10-22",
      maxHoursPerDay: 10,
      maxHoursPerWeek: 40,
      signWithinDays: 7,
    },
    stu,
  );
  const s2 = e.render(e.h(e.C.WorkplaceLogView, { result: log }));
  assert.match(s2, /19 hours, 50% signed/);
  assert.match(s2, /<th scope="row">2026-10-05<\/th><td>19<\/td><td>2<\/td>/);
  assert.match(s2, /11 hours is outside 0\.\.10/);
  assert.match(s2, /Ask your supervisor to sign: 2026-10-06/);
  const sms = e.render(
    e.h(e.C.SmsStatsView, {
      result: call("POE-NOT-013", { message: "a".repeat(161), maxSegments: 1 }, sys),
    }),
  );
  assert.match(sms, /data-ok="false"/);
  assert.match(
    sms,
    /GSM-7: 161 unit\(s\), 2 message part\(s\), 145 left in the last part — too long/,
  );
  const pol = {
    idleMinutes: 30,
    absoluteMinutes: 480,
    sensitiveReauthMinutes: 60,
    criticalMfaMinutes: 15,
  };
  const sess = (o: any = {}) => ({
    authenticatedAt: "2026-10-22T08:30:00Z",
    lastActivityAt: "2026-10-22T08:50:00Z",
    ...o,
  });
  const ban = (session: any, sens = "normal") =>
    e.render(
      e.h(e.C.SessionBannerView, {
        result: call("POE-SEC-021", { session, policy: pol, sensitivity: sens }, stu),
      }),
    );
  assert.equal(ban(sess()), "");
  assert.match(ban(sess({ lastActivityAt: "2026-10-22T08:00:00Z" })), /session has expired/);
  assert.match(ban(sess(), "critical"), /multi-factor/);
  assert.match(
    ban(sess({ authenticatedAt: "2026-10-22T07:30:00Z" }), "sensitive"),
    /confirm your password/,
  );
  assert.match(
    ban(sess({ lastActivityAt: "2026-10-22T08:33:00Z" })),
    /will end in about 3 minute\(s\)/,
  );
  const vtt = (b: string) =>
    e.render(
      e.h(e.C.CaptionResultView, { result: call("POE-ACC-005", { vtt: "WEBVTT\n\n" + b }, trn) }),
    );
  assert.match(
    vtt("00:00:01.000 --> 00:00:04.000\nWelcome to the workshop."),
    /Captions look good: 1 cue\(s\)/,
  );
  assert.match(
    vtt("00:00:05.000 --> 00:00:04.000\nA"),
    /role="alert"><p>1 problem\(s\) found:<\/p><ul><li>cue 1: ends at or before it starts/,
  );
  const pii = e.render(
    e.h(e.C.PiiMaskView, {
      result: call("POE-SEC-031", { text: "Call 0712345678 <script>alert(1)</script>" }, asr),
    }),
  );
  assert.match(pii, /0712•••••78/);
  assert.match(pii, /&lt;script&gt;/);
  assert.doesNotMatch(pii, /<script>/);
  assert.match(pii, /1 × phone/);
  assert.match(pii, /mentions other people/);
  assert.match(
    e.render(e.h(e.C.PiiMaskView, { result: call("POE-SEC-031", { text: "Nothing here" }, asr) })),
    /No personal or commercial details found/,
  );
  const dt = e.render(
    e.h(e.C.EvidenceDateView, {
      result: call(
        "POE-EVID-027",
        {
          uploadedAt: "2026-10-10T10:00:00Z",
          exifOriginalAt: "2026-10-01T08:00:00Z",
          claimedCreatedAt: "2026-10-01T09:00:00Z",
          fileModifiedAt: "2026-10-02T09:00:00Z",
        },
        trn,
      ),
    }),
  );
  assert.match(dt, /<strong>2026-10-01<\/strong>/);
  assert.match(dt, /camera or file metadata; high confidence/);
  assert.match(
    e.render(
      e.h(e.C.AppealEligibilityResult, {
        result: {
          eligible: false,
          reasons: ["the 14-day appeal window closed 7 day(s) ago"],
          deadline: "2026-10-29",
          daysLeft: -7,
        },
      }),
    ),
    /<li>the 14-day appeal window closed 7 day\(s\) ago<\/li>/,
  );
});
