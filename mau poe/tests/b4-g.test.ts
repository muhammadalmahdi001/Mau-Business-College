import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { call, actor, throws } from "./helpers";
import { sha256Hex } from "../src/backend/core/hash";
import { unzipStore } from "../src/backend/core/zip";
import { quotedPrintable, encodeHeader } from "../src/backend/services/not/POE-NOT-011";
const stu = actor("L1", "student");
const trn = actor("T1", "trainer");
const asr = actor("A1", "internal_assessor");
const sys = actor("S1", "system_admin");
const qa = actor("Q1", "qa_officer");
const H = (c: string) => c.repeat(64);
const B = (b64: string): Uint8Array =>
  new Uint8Array((globalThis as any).Buffer.from(b64, "base64"));
const text = (u: Uint8Array) => new TextDecoder().decode(u);

test("POE-SEC-003: learners reach only their own portfolio; edits need an editable state and decisions need release", () => {
  const p = (state: string, outcomesReleased = false) => ({
    learnerId: "L1",
    state,
    outcomesReleased,
  });
  const c = (portfolio: any, action: string, actorId = "L1") =>
    call("POE-SEC-003", { actorId, portfolio, action }, stu);
  assert.equal(c(p("draft"), "view").allowed, true);
  assert.equal(c(p("active"), "upload_evidence").allowed, true);
  assert.equal(c(p("returned"), "edit").allowed, true);
  assert.deepEqual(c(p("submitted"), "edit"), {
    allowed: false,
    reason: "portfolio is submitted; it cannot be changed now",
  });
  assert.deepEqual(
    [
      c(p("active"), "submit").allowed,
      c(p("returned"), "submit").allowed,
      c(p("draft"), "submit").reason,
    ],
    [true, true, "a draft portfolio cannot be submitted"],
  );
  assert.deepEqual(
    [c(p("verified"), "view_decisions").reason, c(p("verified", true), "view_decisions").allowed],
    ["outcomes have not been released yet", true],
  );
  assert.equal(c(p("draft"), "download_export").allowed, false);
  assert.equal(c(p("submitted"), "download_export").allowed, true);
  assert.equal(c(p("active"), "view", "L2").allowed, false);
  assert.equal(c(p("active"), "view_other_learner").allowed, false);
});

test("POE-SEC-004: staff act only on assigned portfolios, never when conflicted, never edit evidence, decide only during review", () => {
  const assignment = {
    trainerIds: ["T1"],
    assessorIds: ["A1", "A2"],
    externalAssessorIds: ["X1"],
    conflictedIds: ["A2"],
  };
  const c = (actorId: string, actorRole: string, action: string, portfolioState = "under_review") =>
    call("POE-SEC-004", { actorId, actorRole, assignment, portfolioState, action }, trn);
  assert.equal(c("T1", "trainer", "view").allowed, true);
  assert.equal(c("T1", "trainer", "comment").allowed, true);
  assert.equal(c("T1", "trainer", "annotate").reason, "trainer may not annotate");
  assert.equal(c("A1", "internal_assessor", "record_decision").allowed, true);
  assert.match(
    c("A1", "internal_assessor", "record_decision", "submitted").reason,
    /only be recorded while under review/,
  );
  assert.match(c("A2", "internal_assessor", "view").reason, /conflict of interest/);
  assert.equal(c("A3", "internal_assessor", "view").reason, "not assigned to this portfolio");
  assert.match(c("A1", "internal_assessor", "edit_evidence").reason, /return it for correction/);
  assert.equal(c("X1", "external_assessor", "annotate").allowed, true);
  assert.equal(
    c("X1", "external_assessor", "record_decision").reason,
    "external assessor may not record decision",
  );
  assert.match(
    c("A1", "internal_assessor", "review_evidence", "draft").reason,
    /cannot be reviewed while the portfolio is draft/,
  );
});

test("POE-SEC-005: verifiers act only on sampled portfolios they did not assess and never edit evidence", () => {
  const base = {
    verifierId: "V1",
    verifierCanAmend: false,
    sampledPortfolioIds: ["P1"],
    portfolioId: "P1",
    portfolioAssessorId: "A1",
    blindVerification: false,
  };
  const c = (o: any) =>
    call("POE-SEC-005", { ...base, action: "view", ...o }, actor("V1", "internal_verifier"));
  assert.equal(c({}).allowed, true);
  assert.match(c({ action: "amend" }).reason, /recommend but not amend/);
  assert.equal(c({ action: "amend", verifierCanAmend: true }).allowed, true);
  assert.match(c({ portfolioId: "P2" }).reason, /not in the verifier's sample/);
  assert.match(c({ portfolioAssessorId: "V1" }).reason, /own assessments/);
  assert.match(
    c({ action: "view_assessor_identity", blindVerification: true }).reason,
    /blind verification/,
  );
  assert.match(c({ action: "edit_evidence" }).reason, /do not edit evidence/);
  assert.match(c({ action: "record_original_decision" }).reason, /original decision/);
});

test("POE-SEC-006: admins configure freely; confidential access needs a reason and second approver; rewriting decisions is never allowed", () => {
  const c = (o: any) => call("POE-SEC-006", { actorId: "S1", ...o }, sys);
  assert.deepEqual(c({ action: "configure" }), {
    allowed: true,
    needs: [],
    reason: "permitted and will be audited",
    auditRequired: true,
  });
  for (const a of ["alter_decision", "delete_evidence", "impersonate_user"])
    assert.equal(c({ action: a }).allowed, false);
  assert.match(c({ action: "alter_decision" }).reason, /controlled correction/);
  const need = c({ action: "view_confidential_evidence" });
  assert.deepEqual(
    [need.allowed, need.needs, need.reason],
    [false, ["reason", "second_approver"], "still needed: reason, second approver"],
  );
  assert.equal(
    c({
      action: "view_confidential_evidence",
      reason: "Appeal APL-1 requires review of the record",
      secondApproverId: "Q1",
    }).allowed,
    true,
  );
  assert.deepEqual(
    c({
      action: "view_confidential_evidence",
      reason: "Appeal APL-1 requires review of the record",
      secondApproverId: "S1",
    }).needs,
    ["second_approver"],
  );
  assert.deepEqual(c({ action: "export_data" }).needs, ["reason"]);
  assert.equal(
    c({ action: "export_data", reason: "Quarterly return to the assessment body" }).allowed,
    true,
  );
});

test("POE-SEC-008: least-privilege audit lists excess, missing and wildcard grants and unknown roles", () => {
  const baseline = {
    student: ["portfolio:read", "portfolio:edit", "portfolio:submit"],
    trainer: ["portfolio:read", "portfolio:comment"],
  };
  const r = call(
    "POE-SEC-008",
    {
      baseline,
      granted: {
        student: ["portfolio:read", "portfolio:edit"],
        trainer: ["portfolio:read", "evidence:*"],
        intern: ["x"],
      },
    },
    qa,
  );
  assert.deepEqual(
    [r.excess, r.missing, r.wildcards, r.unknownRoles, r.compliant],
    [
      { trainer: ["evidence:*"], intern: ["x"] },
      { student: ["portfolio:submit"], trainer: ["portfolio:comment"] },
      ["trainer"],
      ["intern"],
      false,
    ],
  );
  assert.equal(
    call(
      "POE-SEC-008",
      { baseline, granted: { student: [...baseline.student], trainer: [...baseline.trainer] } },
      qa,
    ).compliant,
    true,
  );
  assert.deepEqual(call("POE-SEC-008", { baseline, granted: { student: ["*"] } }, qa).wildcards, [
    "student",
  ]);
});

test("POE-SEC-011: requested evidence ids are filtered by role scope; denied and unknown ids look the same", () => {
  const owners = {
    e1: { learnerId: "L1", portfolioId: "P1" },
    e2: { learnerId: "L2", portfolioId: "P2" },
    e3: { learnerId: "L1", portfolioId: "P1" },
  };
  const c = (actorRole: string, requestedIds: string[], grants: any = {}) =>
    call("POE-SEC-011", { actorId: "L1", actorRole, requestedIds, owners, grants }, stu);
  assert.deepEqual(c("student", ["e1", "e2", "e9", "e1"]), {
    allowedIds: ["e1"],
    deniedCount: 2,
    allDenied: false,
  });
  assert.deepEqual(
    c("internal_assessor", ["e1", "e2", "e3"], { assignedLearnerIds: ["L2"] }).allowedIds,
    ["e2"],
  );
  assert.deepEqual(
    c("internal_verifier", ["e1", "e2", "e3"], { sampledPortfolioIds: ["P1"] }).allowedIds,
    ["e1", "e3"],
  );
  assert.deepEqual(c("auditor", ["e2"], { auditPortfolioIds: ["P2"] }).allowedIds, ["e2"]);
  assert.deepEqual(
    [c("institution_admin", ["e1"]).allDenied, c("student", []).allDenied],
    [true, false],
  );
});

test("POE-SEC-020: audit entries can only be appended; the only deletion path is the retention job without a hold", () => {
  const c = (o: any) =>
    call(
      "POE-SEC-020",
      { retentionDays: 365, legalHold: false, actorRole: "system_admin", ...o },
      sys,
    );
  assert.equal(c({ operation: "insert" }).allowed, true);
  assert.match(c({ operation: "update" }).reason, /never rewritten/);
  assert.match(c({ operation: "truncate" }).reason, /cannot be truncated/);
  assert.match(c({ operation: "delete" }).reason, /only the retention job/);
  assert.match(
    c({ operation: "delete", actorRole: "retention_job", legalHold: true, entryAgeDays: 999 })
      .reason,
    /legal hold/,
  );
  assert.match(
    c({ operation: "delete", actorRole: "retention_job", entryAgeDays: 100 }).reason,
    /inside its 365-day retention/,
  );
  assert.equal(
    c({ operation: "delete", actorRole: "retention_job", entryAgeDays: 400 }).allowed,
    true,
  );
});

test("POE-SEC-021: sessions expire on idle and absolute limits; sensitive and critical actions force reauthentication or MFA", () => {
  const policy = {
    idleMinutes: 30,
    absoluteMinutes: 480,
    sensitiveReauthMinutes: 60,
    criticalMfaMinutes: 15,
  };
  const s = (o: any = {}) => ({
    authenticatedAt: "2026-10-22T08:30:00Z",
    lastActivityAt: "2026-10-22T08:50:00Z",
    ...o,
  });
  const c = (session: any, sensitivity: string) =>
    call("POE-SEC-021", { session, policy, sensitivity }, stu);
  assert.deepEqual(c(s(), "normal"), {
    status: "active",
    requiresReauthentication: false,
    requiresMfa: false,
    minutesUntilIdleExpiry: 20,
    minutesUntilAbsoluteExpiry: 450,
  });
  assert.equal(c(s(), "sensitive").requiresReauthentication, false);
  assert.deepEqual(
    [
      c(s(), "critical").requiresMfa,
      c(s({ mfaVerifiedAt: "2026-10-22T08:50:00Z" }), "critical").requiresMfa,
    ],
    [true, false],
  );
  assert.equal(
    c(s({ authenticatedAt: "2026-10-22T07:30:00Z" }), "sensitive").requiresReauthentication,
    true,
  );
  const idle = c(s({ lastActivityAt: "2026-10-22T08:00:00Z" }), "normal");
  assert.deepEqual(
    [idle.status, idle.requiresReauthentication, idle.minutesUntilIdleExpiry],
    ["expired_idle", true, 0],
  );
  assert.equal(
    c(s({ authenticatedAt: "2026-10-21T22:00:00Z" }), "normal").status,
    "expired_absolute",
  );
  throws(
    () =>
      call(
        "POE-SEC-021",
        { session: s(), policy: { ...policy, absoluteMinutes: 10 }, sensitivity: "normal" },
        stu,
      ),
    /inconsistent/,
  );
});

test("POE-SEC-028: redaction is applied by dotted path with wildcards, per role, without touching the original", () => {
  const record = {
    learner: { name: "Grace", nationalId: "12345678", phone: "0712345678" },
    items: [
      { secret: "abc", title: "t1" },
      { secret: "xyz", title: "t2" },
    ],
  };
  const rules = [
    { path: "learner.nationalId", mode: "last4" },
    { path: "learner.phone", mode: "mask" },
    { path: "items.*.secret", mode: "remove" },
    { path: "learner.name", mode: "hash", exemptRoles: ["registrar"] },
    { path: "learner.missing", mode: "remove" },
  ];
  const r: any = call("POE-SEC-028", { record, rules, viewerRole: "trainer" }, trn);
  assert.deepEqual(r.redactedPaths, [
    "items.0.secret",
    "items.1.secret",
    "learner.name",
    "learner.nationalId",
    "learner.phone",
  ]);
  assert.deepEqual(
    [
      r.redacted.learner.nationalId,
      r.redacted.learner.phone,
      r.redacted.items,
      /^sha256:[0-9a-f]{12}$/.test(r.redacted.learner.name),
    ],
    ["••••5678", "•".repeat(8), [{ title: "t1" }, { title: "t2" }], true],
  );
  const reg: any = call(
    "POE-SEC-028",
    { record, rules, viewerRole: "registrar" },
    actor("R", "registrar"),
  );
  assert.deepEqual([reg.redacted.learner.name, reg.redactedPaths.length], ["Grace", 4]);
  assert.equal(record.items[0].secret, "abc");
});

test("POE-SEC-031: employer and third-party personal and commercial details are found and masked", () => {
  const t =
    "Contact boss@firm.co.ke or 0712345678, KRA PIN A123456789Z, ID No. 12345678, A/C 0123456789012, paid KES 250,000.";
  const r = call("POE-SEC-031", { text: t }, asr);
  assert.equal(
    r.masked,
    `Contact b***@firm.co.ke or 0712${"•".repeat(5)}78, KRA PIN A${"•".repeat(9)}Z, ID No. ••••678, A/C ${"•".repeat(9)}9012, paid KES ••••.`,
  );
  assert.deepEqual(
    r.findings.map((f: any) => [f.kind, f.count]),
    [
      ["email", 1],
      ["phone", 1],
      ["kra_pin", 1],
      ["national_id", 1],
      ["bank_account", 1],
      ["amount", 1],
    ],
  );
  assert.equal(r.containsThirdPartyData, true);
  const noAmt = call("POE-SEC-031", { text: t, maskAmounts: false }, asr);
  assert.ok(
    noAmt.masked.endsWith("paid KES 250,000.") &&
      !noAmt.findings.some((f: any) => f.kind === "amount"),
  );
  assert.deepEqual(
    [
      call("POE-SEC-031", { text: "Wired the consumer unit safely." }, asr).findings,
      call("POE-SEC-031", { text: "Paid KES 5,000" }, asr).containsThirdPartyData,
    ],
    [[], false],
  );
});

test("POE-AUD-013: sealed snapshots must still hash to their seal and have independent approval", () => {
  const s = (versionNo: number, h: string, o: any = {}) => ({
    versionNo,
    contentSha256: h,
    sealedAt: "2026-10-01T00:00:00Z",
    sealedBy: "S1",
    approvedBy: "C1",
    ...o,
  });
  const r = call(
    "POE-AUD-013",
    {
      learnerId: "L1",
      sealed: [
        s(1, H("a")),
        s(2, H("b"), { approvedBy: "L1" }),
        s(3, H("c"), { sealedBy: "C1" }),
        s(4, "bad"),
        s(5, H("e"), { approvedBy: "C2" }),
      ],
      recomputed: { 1: H("a"), 2: H("b"), 3: H("x") },
    },
    qa,
  );
  assert.deepEqual(
    [r.preserved, r.tampered, r.unapproved, r.unsealed, r.missingFromStore],
    [false, [3], [2, 3], [4], [5]],
  );
  assert.equal(
    call("POE-AUD-013", { learnerId: "L1", sealed: [s(1, H("a"))], recomputed: { 1: H("a") } }, qa)
      .preserved,
    true,
  );
});

test("POE-ACC-005: WebVTT tracks are validated for header, timings, overlap, line length, speed and coverage", () => {
  const ok =
    "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nWelcome to the workshop.\n\n2\n00:00:04.500 --> 00:00:08.000\nToday we wire a consumer unit.\n";
  assert.deepEqual(call("POE-ACC-005", { vtt: ok }, trn), {
    valid: true,
    problems: [],
    cues: 2,
    totalSpeechWords: 10,
    wordsPerMinute: 92,
    coverageEndSec: 8,
  });
  assert.deepEqual(call("POE-ACC-005", { vtt: "Hello" }, trn).problems, [
    "the file must start with WEBVTT",
  ]);
  const c = (body: string, o: any = {}) =>
    call("POE-ACC-005", { vtt: "WEBVTT\n\n" + body, ...o }, trn).problems.join("|");
  assert.match(
    c("00:00:01.000 --> 00:00:04.000\nA\n\n00:00:03.000 --> 00:00:05.000\nB"),
    /cue 2: overlaps cue 1/,
  );
  assert.match(c("00:00:05.000 --> 00:00:04.000\nA"), /ends at or before it starts/);
  assert.match(
    c("00:00:01.000 --> 00:00:03.000\n" + Array(20).fill("word").join(" ")),
    /faster than 200 words per minute/,
  );
  assert.match(c("00:00:01.000 --> 00:00:09.000\n" + "x".repeat(50)), /longer than 42 characters/);
  assert.match(c("00:00:01.000 --> 00:00:09.000\na\nb\nc"), /3 lines; limit is 2/);
  assert.match(c("abc --> def\ntext"), /timing is not valid/);
  assert.match(
    c("00:00:01.000 --> 00:00:08.000\nHello there", { mediaDurationSec: 5 }),
    /captions run to 8s but the media is 5s/,
  );
  assert.match(c("NOTE nothing here"), /no cues found/);
});

test("POE-ACC-006: HTML previews are checked for language, title, headings, alt text, table headers, link text and labels", () => {
  const good =
    '<html lang="en"><head><title>Portfolio</title></head><body><h1>P</h1><h2>S</h2><img src="a.png" alt="Photo of panel"><table><tr><th>A</th></tr></table><a href="/x">Open the checklist</a><label for="n">Name</label><input id="n" type="text"></body></html>';
  assert.deepEqual(call("POE-ACC-006", { html: good }, qa), {
    findings: [],
    passed: true,
    counts: { headings: 2, images: 1, tables: 1, links: 1, inputs: 1 },
  });
  const bad =
    '<html><body><h1>A</h1><h1>B</h1><h4>C</h4><img src="a.png"><img src="b.png" alt=""><table><tr><td>x</td></tr></table><a href="/x">click here</a><a href="/y"></a><input type="text" name="q"></body></html>';
  const r = call("POE-ACC-006", { html: bad }, qa);
  assert.equal(r.findings.length, 10);
  assert.deepEqual([...new Set(r.findings.map((f: any) => f.rule))].sort(), [
    "empty-title",
    "form-labels",
    "heading-order",
    "html-lang",
    "img-alt",
    "link-text",
    "single-h1",
    "table-headers",
  ]);
  assert.equal(
    call(
      "POE-ACC-006",
      {
        html: good.replace(
          '<img src="a.png" alt="Photo of panel">',
          '<img src="a.png" alt="" role="presentation">',
        ),
      },
      qa,
    ).passed,
    true,
  );
});

test("POE-REP-009: quality report shows status mix, override rate and units above the failure threshold", () => {
  const rows = [
    ...Array(4)
      .fill(0)
      .map((_, i) => ({ evidenceId: "a" + i, status: "passed", unitId: "U1" })),
    { evidenceId: "b0", status: "failed", unitId: "U1" },
    { evidenceId: "c0", status: "passed_with_warnings", unitId: "U2" },
    { evidenceId: "c1", status: "failed", unitId: "U2" },
    { evidenceId: "c2", status: "failed", unitId: "U2" },
    { evidenceId: "c3", status: "overridden", unitId: "U2" },
    { evidenceId: "c4", status: "unchecked", unitId: "U2" },
  ];
  const r = call("POE-REP-009", { rows }, qa);
  assert.deepEqual(
    [r.total, r.counts, r.pct.passed, r.pct.failed, r.overrideRatePct, r.unitsAboveFailThreshold],
    [
      10,
      { passed: 4, passed_with_warnings: 1, failed: 3, overridden: 1, unchecked: 1 },
      40,
      30,
      11.1,
      ["U2"],
    ],
  );
  assert.deepEqual(r.byUnit, [
    { unitId: "U1", total: 5, failed: 1, failedPct: 20 },
    { unitId: "U2", total: 5, failed: 2, failedPct: 40 },
  ]);
  assert.deepEqual(call("POE-REP-009", { rows: [] }, qa).overrideRatePct, 0);
});

test("POE-REP-022: spreadsheet export is a real .xlsx package with valid CRCs, escaped text and no formulas", () => {
  const sheets = [
    {
      name: "Summary",
      columns: [
        { key: "unit", header: "Unit" },
        { key: "n", header: "Count", type: "number" },
        { key: "ok", header: "Done", type: "boolean" },
      ],
      rows: [
        { unit: "A&B <x>", n: 42, ok: true },
        { unit: "=1+1", n: 7, ok: false },
      ],
    },
    { name: "Empty", columns: [{ key: "a", header: "A" }], rows: [] },
  ];
  const r = call("POE-REP-022", { sheets, fileBaseName: "quality-2026" }, qa);
  const bytes = B(r.base64);
  const files = unzipStore(bytes);
  assert.deepEqual(
    [r.fileName, r.sheets, r.rows, r.bytes === bytes.length, /^[a-f0-9]{64}$/.test(r.sha256)],
    ["quality-2026.xlsx", 2, 2, true, true],
  );
  assert.deepEqual(
    files.map((f) => f.name),
    [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ],
  );
  assert.ok(files.every((f) => f.crcOk));
  const s1 = text(files.find((f) => f.name === "xl/worksheets/sheet1.xml")!.data);
  assert.ok(
    s1.includes("A&amp;B &lt;x&gt;") &&
      s1.includes('<c r="B2"><v>42</v></c>') &&
      s1.includes('<c r="C2" t="b"><v>1</v></c>') &&
      s1.includes("=1+1") &&
      !s1.includes("<f>") &&
      s1.includes('state="frozen"'),
  );
  assert.ok(
    text(files.find((f) => f.name === "xl/workbook.xml")!.data).includes(
      '<sheet name="Empty" sheetId="2" r:id="rId2"/>',
    ),
  );
  throws(
    () =>
      call("POE-REP-022", { sheets: [{ ...sheets[0], name: "Bad/Name" }], fileBaseName: "x" }, qa),
    /invalid sheet name/,
  );
  throws(
    () =>
      call(
        "POE-REP-022",
        { sheets: [sheets[0], { ...sheets[1], name: "summary" }], fileBaseName: "x" },
        qa,
      ),
    /used twice/,
  );
  throws(() => call("POE-REP-022", { sheets, fileBaseName: "../x" }, qa), /file name/);
  throws(() => call("POE-REP-022", { sheets: [], fileBaseName: "x" }, qa), /1 to 20 sheets/);
});

test("POE-REP-023: PDF report is a structurally valid multi-page PDF with correct xref offsets and escaped text", () => {
  const sections = [
    {
      heading: "Findings",
      lines: [...Array.from({ length: 19 }, (_, i) => "Line " + (i + 1)), "Odd (text) \\ and é"],
    },
  ];
  const r = call(
    "POE-REP-023",
    {
      title: "Quality report",
      generatedAt: "2026-10-22",
      sections,
      fileBaseName: "q-report",
      linesPerPage: 10,
    },
    qa,
  );
  const s = text(B(r.base64));
  assert.deepEqual(
    [r.pages, r.fileName, s.startsWith("%PDF-1.4\n"), s.endsWith("%%EOF\n"), /\/Count 3\b/.test(s)],
    [3, "q-report.pdf", true, true, true],
  );
  const xrefAt = Number(/startxref\n(\d+)\n/.exec(s)![1]);
  assert.equal(s.slice(xrefAt, xrefAt + 4), "xref");
  const entries = [...s.slice(xrefAt).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
  assert.ok(entries.length >= 10);
  entries.forEach((off, i) =>
    assert.equal(s.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`),
  );
  assert.ok(s.includes("(Odd \\(text\\) \\\\ and \\351) Tj"));
  const long = call(
    "POE-REP-023",
    {
      title: "T",
      generatedAt: "x",
      sections: [{ heading: "H", lines: ["word ".repeat(60)] }],
      fileBaseName: "x",
      linesPerPage: 80,
    },
    qa,
  );
  assert.equal(long.pages, 1);
  throws(
    () =>
      call("POE-REP-023", { title: " ", generatedAt: "x", sections: [], fileBaseName: "x" }, qa),
    /needs a title/,
  );
  throws(
    () =>
      call("POE-REP-023", { title: "T", generatedAt: "x", sections: [], fileBaseName: "a b" }, qa),
    /file name/,
  );
});

test("POE-REP-027: report filters narrow within the actor scope and can never widen it", () => {
  const r = (qualificationId: string, unitId: string, cohortId: string) => ({
    qualificationId,
    unitId,
    cohortId,
  });
  const rows = [
    r("Q1", "U1", "C1"),
    r("Q1", "U2", "C1"),
    r("Q2", "U3", "C2"),
    r("Q3", "U4", "C3"),
    r("Q1", "U1", "C2"),
    r("Q2", "U5", "C1"),
  ];
  const q = call(
    "POE-REP-027",
    { rows, filter: { qualificationIds: ["Q1", "Q3"] }, scopeQualificationIds: ["Q1", "Q2"] },
    co2(),
  );
  assert.deepEqual(
    [q.rows.length, q.applied, q.excludedByScope, q.warnings],
    [3, ["qualification"], 1, ["qualification(s) outside your scope were ignored: Q3"]],
  );
  const both = call(
    "POE-REP-027",
    {
      rows,
      filter: { qualificationIds: ["Q1"], cohortIds: ["C2"] },
      scopeQualificationIds: ["Q1", "Q2"],
    },
    co2(),
  );
  assert.deepEqual([both.rows, both.applied], [[r("Q1", "U1", "C2")], ["qualification", "cohort"]]);
  assert.equal(
    call("POE-REP-027", { rows, filter: {}, scopeQualificationIds: "all" }, co2()).rows.length,
    6,
  );
  assert.deepEqual(
    call("POE-REP-027", { rows, filter: { unitIds: ["U9"] }, scopeQualificationIds: "all" }, co2())
      .warnings,
    ["no rows match the filter"],
  );
  function co2() {
    return actor("C1", "programme_coordinator");
  }
});

test("POE-NOT-011: email is built with safe headers, RFC 2047 subjects, quoted-printable bodies and optional multipart", () => {
  const base = {
    from: "noreply@measur.ac.ke",
    to: ["a@x.co.ke"],
    subject: "Portfolio outcome",
    text: "Hello",
    domain: "measur.ac.ke",
  };
  const r = call("POE-NOT-011", base, sys);
  assert.ok(
    r.raw.includes("Subject: Portfolio outcome\r\n") &&
      r.raw.includes("Date: Thu, 22 Oct 2026 09:00:00 GMT\r\n") &&
      r.raw.includes("Content-Type: text/plain; charset=UTF-8") &&
      r.raw.endsWith("Hello\r\n"),
  );
  assert.deepEqual(
    [/^<[0-9a-f]{24}@measur\.ac\.ke>$/.test(r.messageId), r.multipart, r.recipients],
    [true, false, 1],
  );
  const h = call(
    "POE-NOT-011",
    { ...base, html: "<p>Hello</p>", replyTo: "help@measur.ac.ke" },
    sys,
  );
  assert.ok(
    h.multipart &&
      h.raw.includes("multipart/alternative") &&
      h.raw.includes("text/html") &&
      h.raw.includes("Reply-To: help@measur.ac.ke") &&
      (h.raw.match(/--poe-[0-9a-f]{20}/g) ?? []).length === 3,
  );
  assert.ok(
    call("POE-NOT-011", { ...base, subject: "Matokeo ya kwingineko – tayari" }, sys).raw.includes(
      "Subject: =?UTF-8?B?",
    ),
  );
  assert.equal(encodeHeader("plain"), "plain");
  assert.equal(quotedPrintable("café = ok"), "caf=C3=A9 =3D ok");
  assert.equal(quotedPrintable("ends \nnext"), "ends=20\r\nnext");
  const longQp = quotedPrintable("a".repeat(200));
  assert.ok(longQp.split("\r\n").every((l) => l.length <= 76));
  assert.equal(longQp.replace(/=\r\n/g, ""), "a".repeat(200));
  throws(
    () => call("POE-NOT-011", { ...base, subject: "x\r\nBcc: evil@x.com" }, sys),
    /line breaks/,
  );
  throws(() => call("POE-NOT-011", { ...base, to: ["not-an-address"] }, sys), /not a valid email/);
  throws(
    () =>
      call(
        "POE-NOT-011",
        { ...base, to: Array.from({ length: 51 }, (_, i) => `u${i}@x.co.ke`) },
        sys,
      ),
    /1 to 50 recipients/,
  );
});

test("POE-NOT-012: in-app inbox collapses repeats into the unread entry, orders newest first and trims oldest read items first", () => {
  const n = (id: string, createdAt: string, o: any = {}) => ({
    id,
    userId: "U1",
    type: "t",
    title: "Title " + id,
    dedupeKey: "k-" + id,
    createdAt,
    ...o,
  });
  const dup = call(
    "POE-NOT-012",
    {
      existing: [
        n("n1", "2026-10-20", { dedupeKey: "k1" }),
        n("n2", "2026-10-19", { dedupeKey: "k2", readAt: "2026-10-19T10:00:00Z" }),
        { ...n("n9", "2026-10-21"), userId: "U2" },
      ],
      incoming: { ...n("n3", "2026-10-22"), dedupeKey: "k1", title: "Resubmission" },
      maxPerUser: 10,
    },
    sys,
  );
  assert.deepEqual(
    [dup.added, dup.collapsedInto, dup.inbox.map((x: any) => x.id), dup.inbox[0].title, dup.unread],
    [false, "n1", ["n1", "n2"], "Resubmission", 1],
  );
  const readDup = call(
    "POE-NOT-012",
    {
      existing: [n("n2", "2026-10-19", { dedupeKey: "k2", readAt: "2026-10-19T10:00:00Z" })],
      incoming: { ...n("n4", "2026-10-22"), dedupeKey: "k2" },
      maxPerUser: 10,
    },
    sys,
  );
  assert.deepEqual([readDup.added, readDup.inbox.length], [true, 2]);
  const trim = call(
    "POE-NOT-012",
    {
      existing: [
        n("e10", "2026-10-10", { readAt: "x" }),
        n("e11", "2026-10-11"),
        n("e12", "2026-10-12", { readAt: "x" }),
        n("e13", "2026-10-13"),
        n("e14", "2026-10-14"),
      ],
      incoming: n("e22", "2026-10-22"),
      maxPerUser: 5,
    },
    sys,
  );
  assert.deepEqual(
    [trim.trimmed, trim.inbox.map((x: any) => x.id)],
    [["e10"], ["e22", "e14", "e13", "e12", "e11"]],
  );
  const unread = call(
    "POE-NOT-012",
    {
      existing: ["a", "b", "c", "d", "e"].map((x, i) => n(x, `2026-10-0${i + 1}`)),
      incoming: n("f", "2026-10-09"),
      maxPerUser: 5,
    },
    sys,
  );
  assert.deepEqual(unread.trimmed, ["a"]);
  throws(
    () => call("POE-NOT-012", { existing: [], incoming: n("x", "2026-10-22"), maxPerUser: 2 }, sys),
    /at least 5/,
  );
  throws(
    () =>
      call(
        "POE-NOT-012",
        { existing: [], incoming: { ...n("x", "2026-10-22"), title: " " }, maxPerUser: 5 },
        sys,
      ),
    /needs a title/,
  );
});

test("POE-NOT-013: SMS encoding and segment counts follow GSM-7 / UCS-2 rules, with extended characters costing two units", () => {
  const c = (message: string, o: any = {}) =>
    call("POE-NOT-013", { message, maxSegments: 1, ...o }, sys);
  assert.deepEqual(c("Hello"), {
    encoding: "GSM-7",
    units: 5,
    segments: 1,
    perSegment: 160,
    remainingInLastSegment: 155,
    withinLimit: true,
    normalised: "Hello",
  });
  assert.deepEqual(
    [
      c("a".repeat(160)).segments,
      c("a".repeat(161)).segments,
      c("a".repeat(161)).remainingInLastSegment,
      c("a".repeat(161)).withinLimit,
    ],
    [1, 2, 145, false],
  );
  assert.deepEqual(
    [c("€".repeat(80)).units, c("€".repeat(80)).segments, c("€".repeat(81)).segments],
    [160, 1, 2],
  );
  const u = c("ş".repeat(71), { maxSegments: 3 });
  assert.deepEqual(
    [u.encoding, u.units, u.segments, u.perSegment, u.remainingInLastSegment],
    ["UCS-2", 71, 2, 67, 63],
  );
  assert.deepEqual([c("Hi 😀").encoding, c("Hi 😀").units], ["UCS-2", 5]);
  assert.deepEqual(
    [
      c("It’s ready").encoding,
      c("It’s ready").normalised,
      c("It’s ready", { normaliseSmartPunctuation: false }).encoding,
    ],
    ["GSM-7", "It's ready", "UCS-2"],
  );
  throws(() => c(""), /empty/);
  throws(() => c("x", { maxSegments: 0 }), /maxSegments/);
});

test("POE-STO-010: mapping export is RFC 4180 CSV in unit/criterion order with formula-like cells neutralised", () => {
  const m = (
    unitCode: string,
    criterionCode: string,
    evidenceFolioRef: string,
    evidenceTitle: string,
    extra: any = {},
  ) => ({
    unitCode,
    criterionCode,
    evidenceFolioRef,
    evidenceTitle,
    mappedBy: "T1",
    mappedAt: "2026-10-01",
    ...extra,
  });
  const criteria = [
    { code: "1.1", unitCode: "U1", required: true },
    { code: "1.2", unitCode: "U1", required: true },
    { code: "2.1", unitCode: "U2", required: true },
    { code: "2.2", unitCode: "U2", required: true },
    { code: "2.3", unitCode: "U2", required: false },
  ];
  const r = call(
    "POE-STO-010",
    {
      criteria,
      mappings: [
        m("U2", "2.1", "F010", 'Photo; "panel"'),
        m("U1", "1.2", "F002", '=HYPERLINK("x")'),
        m("U1", "1.1", "F001", "Test sheet", { rationale: "a,b" }),
      ],
    },
    qa,
  );
  assert.equal(
    r.csv,
    [
      "Unit,Criterion,Evidence ref,Evidence title,Mapped by,Mapped at,Rationale",
      'U1,1.1,F001,Test sheet,T1,2026-10-01,"a,b"',
      'U1,1.2,F002,"\'=HYPERLINK(""x"")",T1,2026-10-01,',
      'U2,2.1,F010,"Photo; ""panel""",T1,2026-10-01,',
      "",
    ].join("\r\n"),
  );
  assert.deepEqual(
    [r.rowCount, r.unmappedRequired, r.criteriaCovered, r.guardedCells],
    [3, ["2.2"], 3, 1],
  );
  assert.equal(
    call(
      "POE-STO-010",
      { criteria: [], mappings: [m("U1", "1.1", "F1", "-5 minus"), m("U1", "1.2", "F2", "@sum")] },
      qa,
    ).guardedCells,
    2,
  );
});

test("POE-STO-018: backup plan must cover evidence volumes and meet RPO, retention, encryption, offsite and restore-test policy", () => {
  const policy = {
    rpoHours: 24,
    minRetentionDays: 30,
    requireOffsite: true,
    requireEncrypted: true,
    restoreTestWithinDays: 90,
  };
  const vols = [
    { id: "db1", kind: "database", holdsEvidence: true, sizeGb: 10, growthGbPerMonth: 1 },
    { id: "obj1", kind: "object_store", holdsEvidence: true, sizeGb: 500, growthGbPerMonth: 20 },
    { id: "share1", kind: "file_share", holdsEvidence: false, sizeGb: 50, growthGbPerMonth: 0 },
  ];
  const job = {
    volumeId: "db1",
    frequencyHours: 12,
    retentionDays: 35,
    lastSuccessAt: "2026-10-22T03:00:00Z",
    encrypted: true,
    offsite: true,
    restoreTestedOn: "2026-09-01",
  };
  const r = call(
    "POE-STO-018",
    { volumes: vols, jobs: [job], policy, asOf: "2026-10-22T09:00:00Z" },
    sys,
  );
  assert.deepEqual(
    [r.evidenceVolumesUncovered, r.gaps, r.projectedBackupGbIn12Months, r.compliant],
    [
      ["obj1"],
      [
        { volumeId: "obj1", gap: "no backup job" },
        { volumeId: "share1", gap: "no backup job" },
      ],
      812,
      false,
    ],
  );
  const bad = call(
    "POE-STO-018",
    {
      volumes: [vols[0]],
      jobs: [
        {
          ...job,
          frequencyHours: 48,
          retentionDays: 7,
          lastSuccessAt: "2026-10-20T00:00:00Z",
          encrypted: false,
          offsite: false,
          restoreTestedOn: undefined,
        },
      ],
      policy,
      asOf: "2026-10-22T09:00:00Z",
    },
    sys,
  );
  assert.equal(bad.gaps.length, 6);
  assert.equal(
    call(
      "POE-STO-018",
      { volumes: [vols[0]], jobs: [job], policy, asOf: "2026-10-22T09:00:00Z" },
      sys,
    ).compliant,
    true,
  );
  assert.match(
    call(
      "POE-STO-018",
      {
        volumes: [vols[0]],
        jobs: [{ ...job, lastSuccessAt: undefined }],
        policy,
        asOf: "2026-10-22T09:00:00Z",
      },
      sys,
    ).gaps[0].gap,
    /no successful run/,
  );
});

test("POE-ADM-002: assessment-body profiles are validated against defined vocabularies, declarations, templates and sensible limits", () => {
  const profile = {
    bodyCode: "CDACC",
    name: "CDACC Kenya",
    outcomeVocabularyRef: "v-cdacc",
    requiredDeclarationKeys: ["own_work"],
    reportTemplateKeys: ["std"],
    sampling: { standardPct: 20, newAssessorPct: 50, minPerAssessor: 1 },
    retentionYears: 7,
    contactEmail: "iv@college.ac.ke",
    appealWindowDays: 14,
  };
  const refs = {
    knownVocabularyRefs: ["v-cdacc"],
    knownDeclarationKeys: ["own_work"],
    knownTemplateKeys: ["std"],
    existingBodyCodes: ["NITA"],
    creating: true,
  };
  assert.deepEqual(call("POE-ADM-002", { profile, ...refs }, sys), {
    valid: true,
    problems: [],
    warnings: [],
  });
  const bad = call(
    "POE-ADM-002",
    {
      profile: {
        ...profile,
        bodyCode: "x",
        name: "ab",
        outcomeVocabularyRef: "nope",
        requiredDeclarationKeys: ["zz"],
        reportTemplateKeys: ["yy"],
        sampling: { standardPct: 150, newAssessorPct: 10, minPerAssessor: 0 },
        retentionYears: 0,
        contactEmail: "bad",
        appealWindowDays: 0,
      },
      ...refs,
    },
    sys,
  );
  assert.equal(bad.problems.length, 11);
  assert.ok(bad.warnings[0].includes("retention under five years"));
  assert.match(
    call("POE-ADM-002", { profile: { ...profile, bodyCode: "NITA" }, ...refs }, sys).problems[0],
    /already exists/,
  );
  assert.equal(
    call(
      "POE-ADM-002",
      { profile: { ...profile, bodyCode: "NITA" }, ...refs, creating: false },
      sys,
    ).valid,
    true,
  );
  const warn = call(
    "POE-ADM-002",
    { profile: { ...profile, requiredDeclarationKeys: [], retentionYears: 3 }, ...refs },
    sys,
  );
  assert.deepEqual([warn.valid, warn.warnings.length], [true, 2]);
});

test("POE-ADM-018: integration settings are shown without secrets: secret keys masked, URL credentials and tokens removed", () => {
  const settings = {
    baseUrl: "https://api.host.co.ke/v1",
    apiKey: "abc123",
    clientSecret: "vault://kv/poe/secret",
    dbUrl: "postgres://user:pass@db.local/poe",
    callback: "https://x.co/cb?token=zzz&state=1",
    timeoutMs: "5000",
    emptyToken: "",
  };
  const r = call("POE-ADM-018", { settings }, qa);
  assert.deepEqual(r.safe, {
    baseUrl: "https://api.host.co.ke/v1",
    apiKey: "••••••••",
    clientSecret: "••••••••",
    dbUrl: "postgres://••••@db.local/poe",
    callback: "https://x.co/cb?token=••••&state=1",
    timeoutMs: "5000",
    emptyToken: "",
  });
  assert.deepEqual(
    [r.maskedKeys, r.secretsInUrls, r.plaintextSecretWarnings],
    [
      ["apiKey", "clientSecret", "emptyToken"],
      ["callback", "dbUrl"],
      ["apiKey holds a plaintext value; reference a secret store instead"],
    ],
  );
  assert.ok(
    !JSON.stringify(r).includes("abc123") &&
      !JSON.stringify(r).includes("pass@") &&
      !JSON.stringify(r).includes("zzz"),
  );
});

test("POE-OPS-003: index analysis of the real migration finds exactly the two unindexed foreign keys; partial indexes are not treated as covering", () => {
  const sql = readFileSync("db/migrations/001_poe_core.up.sql", "utf8");
  const r = call("POE-OPS-003", { sql }, sys);
  assert.deepEqual(
    [
      r.tables,
      r.foreignKeys,
      r.unindexedForeignKeys.map((u: any) => `${u.table}.${u.column}`),
      r.redundantIndexes,
    ],
    [11, 9, ["poe.decision.corrects_id", "poe.standard_entry.superseded_by"], []],
  );
  assert.equal(
    r.unindexedForeignKeys[0].suggestion,
    "CREATE INDEX decision_corrects_id_idx ON poe.decision (corrects_id);",
  );
  const syn = call(
    "POE-OPS-003",
    {
      sql: `CREATE TABLE s.a (id text PRIMARY KEY);
CREATE TABLE s.b (id text PRIMARY KEY, a_id text REFERENCES s.a(id), c_id text REFERENCES s.c(id), d_id text REFERENCES s.a(id));
CREATE INDEX b_a ON s.b (a_id);
CREATE INDEX b_d_partial ON s.b (d_id) WHERE d_id IS NOT NULL;
CREATE INDEX b_x ON s.b (c_id);
CREATE INDEX b_x_y ON s.b (c_id, a_id);
CREATE INDEX b_a_part ON s.b (a_id, c_id) WHERE c_id IS NOT NULL;`,
    },
    sys,
  );
  assert.deepEqual(
    syn.unindexedForeignKeys.map((u: any) => u.column),
    ["d_id"],
  );
  assert.deepEqual(syn.redundantIndexes, [{ table: "s.b", index: "b_x", coveredBy: "b_x_y" }]);
});

test("POE-OPS-015: migration checks cover numbering, applied checksums, destructive markers, guards and down files", () => {
  const ok = [
    { name: "001_x.up.sql", sql: "BEGIN; CREATE TABLE t(id int); COMMIT;" },
    { name: "001_x.down.sql", sql: "DROP TABLE t;" },
    { name: "002_y.up.sql", sql: "CREATE TABLE IF NOT EXISTS u(id int);" },
    { name: "002_y.down.sql", sql: "DROP TABLE u;" },
  ];
  const r = call("POE-OPS-015", { migrations: ok }, sys);
  assert.deepEqual(
    [r.ok, r.problems, r.warnings, r.checksums["001_x.up.sql"]],
    [true, [], [], sha256Hex(ok[0].sql)],
  );
  assert.match(
    call("POE-OPS-015", { migrations: [{ ...ok[0], appliedSha256: "wrong" }, ok[1]] }, sys)
      .problems[0],
    /file changed after it was applied/,
  );
  assert.match(
    call(
      "POE-OPS-015",
      { migrations: [ok[0], ok[1], { name: "003_z.up.sql", sql: "SELECT 1;" }] },
      sys,
    ).problems[0],
    /expected migration number 002/,
  );
  assert.match(
    call("POE-OPS-015", { migrations: [{ name: "001_d.up.sql", sql: "DROP TABLE t;" }] }, sys)
      .problems[0],
    /allow-destructive/,
  );
  assert.equal(
    call(
      "POE-OPS-015",
      { migrations: [{ name: "001_d.up.sql", sql: "-- allow-destructive\nDROP TABLE t;" }] },
      sys,
    ).ok,
    true,
  );
  assert.deepEqual(
    call(
      "POE-OPS-015",
      { migrations: [{ name: "001_g.up.sql", sql: "CREATE TABLE t(id int);" }] },
      sys,
    ).warnings,
    [
      "001_g.up.sql: not guarded by IF NOT EXISTS or an explicit transaction",
      "001_g.up.sql: no matching down migration",
    ],
  );
  assert.match(
    call("POE-OPS-015", { migrations: [{ name: "abc.up.sql", sql: "SELECT 1;" }] }, sys)
      .problems[0],
    /must start with a number/,
  );
  assert.match(
    call("POE-OPS-015", { migrations: [{ name: "001_e.up.sql", sql: "  " }] }, sys).problems[0],
    /empty migration/,
  );
  const up = readFileSync("db/migrations/001_poe_core.up.sql", "utf8"),
    down = readFileSync("db/migrations/001_poe_core.down.sql", "utf8");
  const real = call(
    "POE-OPS-015",
    {
      migrations: [
        { name: "001_poe_core.up.sql", sql: up, appliedSha256: sha256Hex(up) },
        { name: "001_poe_core.down.sql", sql: down },
        { name: "002_host_foreign_keys.template.sql", sql: "-- t" },
      ],
    },
    sys,
  );
  assert.deepEqual([real.ok, real.warnings.length], [true, 1]);
});

test("POE-OPS-018: operational log retention purges expired entries per level, honours legal hold and enforces a security-log floor", () => {
  const e = (id: string, level: string, at: string, legalHold = false) => ({
    id,
    level,
    at,
    legalHold,
  });
  const retentionDays = { debug: 7, info: 30, warn: 60, error: 180, security: 365 };
  const entries = [
    e("e1", "info", "2026-09-01"),
    e("e2", "info", "2026-10-15"),
    e("e3", "error", "2026-01-01"),
    e("e4", "error", "2026-01-01", true),
    e("e5", "security", "2026-01-01"),
  ];
  const r = call(
    "POE-OPS-018",
    { entries, retentionDays, securityFloorDays: 365, asOf: "2026-10-22" },
    sys,
  );
  assert.deepEqual(
    [r.purge, r.keep, r.heldBack, r.byLevel],
    [
      ["e1", "e3"],
      3,
      ["e4"],
      {
        info: { purge: 1, keep: 1 },
        error: { purge: 1, keep: 1 },
        security: { purge: 0, keep: 1 },
      },
    ],
  );
  const low = call(
    "POE-OPS-018",
    {
      entries,
      retentionDays: { ...retentionDays, security: 100 },
      securityFloorDays: 365,
      asOf: "2026-10-22",
    },
    sys,
  );
  assert.deepEqual([low.purge, low.keep, low.problems.length], [[], 5, 1]);
  assert.match(
    call(
      "POE-OPS-018",
      {
        entries,
        retentionDays: { ...retentionDays, debug: 0 },
        securityFloorDays: 365,
        asOf: "2026-10-22",
      },
      sys,
    ).problems[0],
    /whole number of days/,
  );
});
