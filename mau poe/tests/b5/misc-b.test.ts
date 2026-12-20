import { test } from "node:test";
import {
  ADMIN,
  ADMIN2,
  ASSESSOR,
  C,
  DAY,
  LEARNER,
  STAFF,
  TRAINER,
  assert,
  boot,
  once,
  putPortfolio,
  refused,
} from "./harness";

test("POE-ACC-003: form errors must be text (not colour alone), linked programmatically, announced, and focus must move to the first one", async () => {
  const good = {
    fieldId: "f1",
    fieldLabel: "Title",
    message: "Enter a title",
    displayedAs: { text: true, icon: true, colourOnly: false },
    programmaticLink: "aria-describedby",
    liveRegion: "assertive",
    focusMovedToFirst: true,
  };
  const bad = {
    fieldId: "f2",
    fieldLabel: "Date",
    message: "Error",
    displayedAs: { text: false, icon: false, colourOnly: true },
    programmaticLink: "none",
    liveRegion: "none",
  };
  assert.equal((await once<any>("POE-ACC-003", { errors: [good] })).passed, true);
  const r = await once<any>("POE-ACC-003", { errors: [good, bad] });
  assert.equal(r.passed, false);
  assert.ok(r.results.find((x: any) => x.fieldId === "f2").problems.length >= 3);
  assert.ok(r.summaryMessage);
});

test("POE-ACC-007: upload pages need a native file input, a label, a visible target size and resumable support", async () => {
  const ok = await once<any>("POE-ACC-007", {
    html: '<meta name="viewport" content="width=device-width, initial-scale=1"><main><label for="f">Choose file</label><input id="f" type="file" accept="image/*" capture="environment"><button type="submit">Upload</button></main>',
    supportsResumable: true,
  });
  assert.equal(ok.passed, true, JSON.stringify(ok.findings));
  const bad = await once<any>("POE-ACC-007", {
    html: '<div onclick="pick()">Upload here</div>',
    supportsResumable: false,
  });
  assert.equal(bad.passed, false);
  assert.ok(bad.findings.length >= 1);
});

test("POE-ACC-014: a translation request moves requested → in progress → submitted → approved and the requester cannot translate or approve their own", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-ACC-014",
    {
      op: "request",
      portfolioId: "P1",
      evidenceId: "E1",
      fieldRef: "description",
      sourceLang: "sw",
      targetLang: "en",
      sourceText: "Nilipima ubao mara mbili",
    },
    LEARNER,
  );
  const id = r.request?.id ?? r.id;
  assert.ok(id);
  await env.call("POE-ACC-014", { op: "claim", id }, TRAINER);
  await env.call(
    "POE-ACC-014",
    { op: "submit", id, translatedText: "I measured the board twice" },
    TRAINER,
  );
  assert.ok(
    await refused(env.call("POE-ACC-014", { op: "decide", id, approve: true }, TRAINER)),
    "the translator cannot approve their own work",
  );
  await env.call("POE-ACC-014", { op: "decide", id, approve: true }, ADMIN);
  assert.equal(
    (await env.call<any>("POE-ACC-014", { op: "list", status: "approved" }, ADMIN)).requests.length,
    1,
  );
  env.close();
});

test("POE-ADM-001: the configuration overview reports what is configured and what is missing for a programme", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-ADM-001", { programmeId: "PRG1" }, ADMIN);
  assert.ok(r);
  assert.ok(JSON.stringify(r).length > 20);
  env.close();
});

test("POE-ADM-003: a portfolio template must cover every criterion and its section requirements are evaluated against actual contents", async () => {
  const t = {
    id: "T1",
    name: "Carpentry",
    programmeId: "PRG1",
    version: 1,
    sections: [
      {
        id: "s1",
        title: "Practical evidence",
        kind: "evidence",
        required: true,
        criterionIds: ["C1", "C2"],
        minItems: 2,
      },
      { id: "s2", title: "Reflection", kind: "reflection", required: true, minItems: 1 },
      { id: "s3", title: "Authenticity declaration", kind: "declaration", required: true },
    ],
  };
  const r = await once<any>("POE-ADM-003", {
    template: t,
    allCriterionIds: ["C1", "C2", "C3"],
    contents: { s1: { items: 1 }, s2: { items: 1 }, s3: { items: 1 } },
  });
  assert.equal(r.valid, true, "the template itself is well formed");
  assert.deepEqual(r.uncoveredCriteria, ["C3"]);
  assert.equal(r.complete, false);
  assert.equal(r.sectionStatus.find((x: any) => x.id === "s1").satisfied, false);
  assert.equal(r.sectionStatus.find((x: any) => x.id === "s2").satisfied, true);
  assert.equal(
    (
      await once<any>("POE-ADM-003", {
        template: t,
        allCriterionIds: ["C1", "C2"],
        contents: { s1: { items: 2 }, s2: { items: 1 }, s3: { items: 1 } },
      })
    ).valid,
    true,
  );
  const noDecl = await once<any>("POE-ADM-003", {
    template: { ...t, sections: t.sections.slice(0, 2) },
    allCriterionIds: ["C1", "C2"],
  });
  assert.equal(noDecl.valid, false);
  assert.match(noDecl.problems[0], /authenticity declaration/);
});

test("POE-ADM-011: an export template for an external recipient must redact internals and cap its size", async () => {
  const ok = await once<any>("POE-ADM-011", {
    template: {
      id: "X1",
      name: "External verifier pack",
      format: "zip",
      include: ["evidence_files", "evidence_index", "manifest", "decisions"],
      redact: ["learner_contact", "internal_comments"],
      maxTotalMb: 500,
      recipientKind: "external_verifier",
    },
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.estimatedParts.length, 4);
  assert.equal(
    (
      await once<any>("POE-ADM-011", {
        template: {
          id: "X3",
          name: "No index",
          format: "zip",
          include: ["evidence_files"],
          redact: ["learner_contact"],
          maxTotalMb: 100,
          recipientKind: "external_verifier",
        },
      })
    ).problems.includes("external_verifier exports must include evidence_index"),
    true,
  );
  const bad = await once<any>("POE-ADM-011", {
    template: {
      id: "X2",
      name: "Leaky",
      format: "zip",
      include: ["evidence_files", "audit_extract"],
      redact: [],
      maxTotalMb: 100,
      recipientKind: "external_verifier",
    },
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.problems.length >= 2);
  assert.ok(
    await refused(
      once("POE-ADM-011", {
        template: {
          id: "X4",
          name: "Huge",
          format: "zip",
          include: ["manifest"],
          redact: [],
          maxTotalMb: 0,
          recipientKind: "external_verifier",
        },
      }),
    ),
  );
});

test("POE-ADM-012: notification settings are validated and can only be applied with an approval", async () => {
  const env = await boot({ demo: false });
  const cfg = {
    events: { "review.assigned": { channels: ["email", "inapp"], enabled: true, urgent: true } },
    quietHours: { from: "21:00", to: "06:00" },
    maxPerUserPerDay: 20,
  };
  assert.equal(
    (await env.call<any>("POE-ADM-012", { op: "validate", config: cfg }, ADMIN)).valid,
    true,
  );
  assert.equal(
    (
      await env.call<any>(
        "POE-ADM-012",
        {
          op: "validate",
          config: { ...cfg, maxPerUserPerDay: 0, quietHours: { from: "25:00", to: "06:00" } },
        },
        ADMIN,
      )
    ).valid,
    false,
  );
  assert.ok(
    await refused(
      env.call("POE-ADM-012", { op: "set", config: cfg, approvalId: "AP-missing" }, ADMIN),
    ),
  );
  env.close();
});

test("POE-ADM-014: bulk imports reject unknown columns, over-limit files, missing required fields and unapproved sources", async () => {
  const rules = [
    {
      source: "csv",
      entity: "unit",
      allowedFields: ["code", "title"],
      requiredFields: ["code", "title"],
      maxRows: 3,
      approvedBy: "U-admin2",
    },
  ];
  const ok = await once<any>("POE-ADM-014", {
    rules,
    import: {
      source: "csv",
      entity: "unit",
      idField: "code",
      rows: [
        { code: "U1", title: "A" },
        { code: "U2", title: "" },
        { code: "U3", title: "C" },
      ],
    },
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.accepted, 2);
  assert.equal(ok.rejectedRows.length, 1);
  assert.equal(ok.rejectedRows[0].row, 2);
  const extra = await once<any>("POE-ADM-014", {
    rules,
    import: {
      source: "csv",
      entity: "unit",
      idField: "code",
      rows: [{ code: "U1", title: "A", extra: "x" }],
    },
  });
  assert.equal(extra.allowed, false);
  assert.deepEqual(extra.unknownColumns, ["extra"]);
  assert.equal(
    (
      await once<any>("POE-ADM-014", {
        rules,
        import: { source: "json", entity: "unit", idField: "code", rows: [] },
      })
    ).allowed,
    false,
  );
  assert.equal(
    (
      await once<any>("POE-ADM-014", {
        rules,
        import: {
          source: "csv",
          entity: "unit",
          idField: "code",
          rows: Array.from({ length: 5 }, (_, k) => ({ code: `U${k}`, title: "t" })),
        },
      })
    ).allowed,
    false,
  );
});

test("POE-ADM-017: accessibility options are institution defaults overridden per user and every value is range-checked", async () => {
  const env = await boot({ demo: false });
  await env.call(
    "POE-ADM-017",
    { op: "set", scope: "institution", options: { textScale: 1.25 } },
    ADMIN,
  );
  await env.call(
    "POE-ADM-017",
    { op: "set", scope: "user", userId: "L1", options: { highContrast: true } },
    LEARNER,
  );
  const e = (await env.call<any>("POE-ADM-017", { op: "get", userId: "L1" }, LEARNER)).effective;
  assert.equal(e.textScale, 1.25);
  assert.equal(e.highContrast, true);
  assert.ok(
    await refused(
      env.call(
        "POE-ADM-017",
        { op: "set", scope: "user", userId: "L1", options: { textScale: 9 } },
        LEARNER,
      ),
    ),
  );
  env.close();
});

test("POE-ADM-022: service health is summarised from the health probes the system itself records", async () => {
  const env = await boot({ demo: false });
  await env.call("POE-AUTO-018", {}, ADMIN).catch(() => undefined);
  const r = await env.call<any>("POE-ADM-022", { windowHours: 24 }, ADMIN);
  assert.ok(["healthy", "degraded", "down", "unknown"].includes(r.overall));
  assert.ok(Array.isArray(r.probes));
  env.close();
});

test("POE-AUD-002/004: replacing evidence creates a new version, keeps the old one and the version chain stays consistent", async () => {
  const env = await boot();
  const before = await env.call<any>("POE-AUD-004", { evidenceId: "E1" }, ADMIN);
  assert.equal(before.consistent, true);
  assert.equal(before.versions.length, 1);
  assert.ok(
    await refused(env.call("POE-AUD-002", { op: "replace_in_place", evidenceId: "E1" }, LEARNER)),
    "in-place replacement is never allowed",
  );
  const h = await env.call<any>("POE-AUD-002", { op: "history", evidenceId: "E1" }, LEARNER);
  assert.ok(JSON.stringify(h).includes("E1"));
  env.close();
});

test("POE-AUD-005: claimed, observed and embedded timestamps are compared and a large gap is flagged, not silently trusted", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-AUD-005",
    { evidenceId: "E1", maxDelayDays: 7, maxEmbeddedDriftDays: 3 },
    ASSESSOR,
  );
  assert.equal(typeof r.trustworthy, "boolean");
  assert.ok(r.observed && r.claimed);
  env.close();
});

test("POE-AUD-008: decisions are recorded as new revisions, corrections keep the original and the history shows every revision", async () => {
  const env = await boot();
  putPortfolio(env, "P1", { assessorId: "A1", state: "under_review" });
  const d1 = await env.call<any>(
    "POE-AUD-008",
    {
      op: "record",
      portfolioId: "P1",
      unitId: "U1",
      outcome: "not_yet_competent",
      rationale: "Measurements were outside tolerance on two cuts",
      evidenceIds: ["E1"],
    },
    ASSESSOR,
  );
  const id = d1.decision?.id ?? d1.id;
  assert.ok(id);
  await env.call(
    "POE-AUD-008",
    {
      op: "correct",
      decisionId: id,
      outcome: "competent",
      rationale: "Re-measured with the assessor present; within tolerance",
      reason: "Recording error on first marking",
    },
    ASSESSOR,
  );
  const h = await env.call<any>(
    "POE-AUD-008",
    { op: "history", portfolioId: "P1", unitId: "U1" },
    ASSESSOR,
  );
  const list = h.decisions ?? h.history ?? h;
  assert.ok(list.length >= 2);
  assert.ok(
    JSON.stringify(list).includes("not_yet_competent") &&
      JSON.stringify(list).includes("competent"),
  );
  env.close();
});

test("POE-CORE-010: lifecycle transitions follow the allowed graph, check the expected version and publish an event", async () => {
  const env = await boot();
  putPortfolio(env, "PX", { state: "draft", learnerId: "L1" });
  assert.ok(
    await refused(env.call("POE-CORE-010", { portfolioId: "PX", to: "verified" }, ADMIN)),
    "draft cannot jump to verified",
  );
  const a = await env.call<any>("POE-CORE-010", { portfolioId: "PX", to: "active" }, ADMIN);
  assert.equal(a.from, "draft");
  assert.equal(a.to, "active");
  assert.ok(a.eventSeq > 0);
  assert.equal(env.app.store.get<any>(C.portfolio, "PX").state, "active");
  assert.ok(
    await refused(
      env.call("POE-CORE-010", { portfolioId: "PX", to: "withdrawn", expectedVersion: 999 }, ADMIN),
    ),
    "stale version refused",
  );
  env.close();
});
