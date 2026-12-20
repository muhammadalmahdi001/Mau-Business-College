import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, COORD, QA, VERIFIER, boot, bff, goLive, makeClock, who } from "./helpers";
import { STARTERS } from "../../src/backend/platform/settings/kinds";
import {
  effectiveDueAt,
  redactRecord,
  resolveExtraTimePct,
  samplingParams,
  scoreChecklist,
  type Checklist,
} from "../../src/backend/platform/settings/consumers";
import { readZip } from "../../src/backend/core/zipread";
import { C } from "../../src/backend/runtime/collections";

const active = (content: any) => ({
  settingId: "s",
  scope: "*",
  version: 1,
  versionId: "s@1",
  contentHash: "h",
  effectiveFrom: "",
  content,
});
const rule = {
  baseRatePct: 20,
  minPerAssessor: 2,
  newAssessorBoostPct: 30,
  maxRatePct: 60,
  stratifyBy: ["assessor"],
  reproducibleSeed: true,
};

/* ------------------------------------------------------------------ sampling */

test("sampling without a rule keeps the old rates and lets the verifier choose", () => {
  assert.deepEqual(samplingParams(null), {
    standardPct: 25,
    newAssessorPct: 50,
    minPerAssessor: 1,
    fromRule: false,
    notes: [],
  });
  const p = samplingParams(null, { standardPct: 10, newAssessorPct: 15, minPerAssessor: 3 });
  assert.equal(p.standardPct, 10);
  assert.equal(p.minPerAssessor, 3);
});

test("a sampling rule is the floor and the ceiling: a verifier may sample more, never less, never above the maximum", () => {
  const r = active(rule);
  const none = samplingParams(r);
  assert.equal(none.standardPct, 20);
  assert.equal(none.newAssessorPct, 50);
  assert.equal(none.minPerAssessor, 2);
  const low = samplingParams(r, { standardPct: 5 });
  assert.equal(low.standardPct, 20);
  assert.match(low.notes[0], /raised to 20%/);
  const high = samplingParams(r, { standardPct: 90 });
  assert.equal(high.standardPct, 60);
  assert.match(high.notes[0], /lowered to 60%/);
  assert.equal(samplingParams(r, { standardPct: 35 }).standardPct, 35);
  assert.equal(samplingParams(r, { minPerAssessor: 5 }).minPerAssessor, 5);
  assert.equal(samplingParams(r, { minPerAssessor: 1 }).minPerAssessor, 2);
  assert.equal(
    samplingParams(active({ ...rule, maxRatePct: 40 })).newAssessorPct,
    40,
    "the boost is capped by the maximum",
  );
  assert.equal(samplingParams(r, { standardPct: "abc" as never }).standardPct, 20);
});

async function withDecision(app: any) {
  const p = app.store.get(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", { ...p, assessorId: "A1" });
  app.store.put(C.decision, "D1", {
    id: "D1",
    portfolioId: "P1",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: "2026-11-01T00:00:00Z",
    revision: 1,
    status: "final",
    hash: "x",
    prevHash: "y",
    unitId: "U1",
  });
}

test("verification sampling reads the approved rule and records which version set the rates", async () => {
  const app = await boot();
  await withDecision(app);
  const V1 = who("V1", "internal_verifier");
  const before = await bff(app, V1, "POST", "/verify/sample", { standardPct: 10 });
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.rates.fromRule, false);
  assert.equal(before.body.rates.standardPct, 10);
  const vid = await goLive(app, "sampling_rule", "*", rule, QA, ADMIN);
  const after = await bff(app, V1, "POST", "/verify/sample", {
    standardPct: 10,
    minPerAssessor: 1,
  });
  assert.equal(after.status, 200, JSON.stringify(after.body));
  assert.equal(after.body.rates.fromRule, true);
  assert.equal(after.body.rates.standardPct, 20);
  assert.equal(after.body.rates.minPerAssessor, 2);
  assert.ok(after.body.rates.notes.length >= 1);
  const plan = app.store.get<any>("bff.verify.plan", after.body.planId);
  assert.deepEqual(plan.ruleVersionIds, [vid]);
  assert.equal(plan.standardPct, 20);
});

/* ------------------------------------------------------------------ checklist */

const list: Checklist = {
  id: "q",
  version: 1,
  passMarkPct: 70,
  items: [
    {
      id: "a",
      dimension: "authenticity",
      text: "The evidence is the learner's own work.",
      mandatory: true,
      weight: 3,
    },
    {
      id: "v",
      dimension: "validity",
      text: "Matches the performance criteria.",
      mandatory: true,
      weight: 3,
    },
    {
      id: "c",
      dimension: "currency",
      text: "Within the validity period.",
      mandatory: false,
      weight: 2,
    },
    {
      id: "s",
      dimension: "sufficiency",
      text: "Enough to judge consistently.",
      mandatory: false,
      weight: 2,
    },
  ],
};

test("checklist scoring: weights, pass mark, dimensions", () => {
  const all = scoreChecklist(list, { a: "yes", v: "yes", c: "yes", s: "yes" });
  assert.equal(all.scorePct, 100);
  assert.equal(all.passed, true);
  assert.equal(all.byDimension.authenticity.pct, 100);
  const some = scoreChecklist(list, { a: "yes", v: "yes", c: "no", s: "yes" });
  assert.equal(some.scorePct, 80);
  assert.equal(some.passed, true);
  assert.equal(some.byDimension.currency.pct, 0);
  const under = scoreChecklist(list, { a: "yes", v: "yes", c: "no", s: "no" });
  assert.equal(under.scorePct, 60);
  assert.equal(under.passed, false);
  assert.match(under.reasons.join(), /below the pass mark of 70%/);
});

test("checklist scoring: a mandatory no fails whatever the score; na cannot hide a mandatory question; unanswered never passes", () => {
  const m = scoreChecklist(list, { a: "no", v: "yes", c: "yes", s: "yes" });
  assert.equal(m.scorePct, 70);
  assert.equal(m.passed, false);
  assert.deepEqual(m.failedMandatory, ["a"]);
  const na = scoreChecklist(list, { a: "na", v: "yes", c: "yes", s: "yes" });
  assert.equal(na.passed, false);
  assert.match(na.invalid[0], /mandatory question cannot be marked not applicable/);
  const half = scoreChecklist(list, { a: "yes", v: "yes" });
  assert.equal(half.passed, false);
  assert.deepEqual(half.unanswered, ["c", "s"]);
  const naOk = scoreChecklist(list, { a: "yes", v: "yes", c: "na", s: "na" });
  assert.equal(naOk.scorePct, 100);
  assert.equal(naOk.passed, true);
  assert.equal(naOk.applicable, 2);
  const junk = scoreChecklist(list, { a: "maybe", zz: "yes", v: "yes", c: "yes", s: "yes" });
  assert.equal(junk.passed, false);
  assert.ok(
    junk.invalid.some((x) => /zz/.test(x)) && junk.invalid.some((x) => /a: answer must be/.test(x)),
  );
  assert.equal(scoreChecklist(list, { a: "na", v: "na", c: "na", s: "na" }).passed, false);
});

test("quality checks: need a live checklist, every answer, a note for each no, and an assigned assessor; history is append-only", async () => {
  const app = await boot();
  const p = app.store.get<any>(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", { ...p, assessorId: "A1" });
  const A1 = who("A1", "internal_assessor");
  let e = await bff(app, A1, "POST", "/quality/evidence/E1", { answers: {} });
  assert.equal(e.status, 409);
  assert.match(e.body.error.why ?? e.body.error.title, /./);
  await goLive(app, "evidence_checklist", "*", STARTERS.evidence_checklist, QA, ADMIN);
  const view = await bff(app, A1, "GET", "/quality/evidence/E1");
  assert.equal(view.body.configured, true);
  assert.equal(view.body.checklist.items.length, 4);
  assert.equal(view.body.latest, null);
  e = await bff(app, A1, "POST", "/quality/evidence/E1", { answers: { "auth-1": "yes" } });
  assert.equal(e.status, 422);
  e = await bff(app, A1, "POST", "/quality/evidence/E1", {
    answers: { "auth-1": "yes", "val-1": "no", "cur-1": "yes", "suf-1": "yes" },
  });
  assert.equal(e.status, 422, "a no needs a note");
  const bad = await bff(app, A1, "POST", "/quality/evidence/E1", {
    answers: { "auth-1": "yes", "val-1": "no", "cur-1": "yes", "suf-1": "yes" },
    notes: { "val-1": "Photo shows a different job" },
  });
  assert.equal(bad.status, 201);
  assert.equal(bad.body.latest.passed, false);
  assert.deepEqual(bad.body.latest.score.failedMandatory, ["val-1"]);
  const good = await bff(app, A1, "POST", "/quality/evidence/E1", {
    answers: { "auth-1": "yes", "val-1": "yes", "cur-1": "yes", "suf-1": "yes" },
  });
  assert.equal(good.body.latest.passed, true);
  assert.equal(good.body.latest.seq, 2);
  assert.equal(good.body.latest.supersedesId, "QC-E1-1");
  assert.equal(good.body.history.length, 2);
  const other = await bff(app, who("A2", "internal_assessor"), "GET", "/quality/evidence/E1");
  assert.equal(other.status, 403);
  const lrn = await bff(app, who("L1", "student"), "GET", "/quality/evidence/E1");
  assert.equal(lrn.status, 403);
  assert.equal(
    (await bff(app, VERIFIER, "GET", "/quality/evidence/E1")).status,
    200,
    "verifiers can read any",
  );
});

test("a new checklist version marks old checks as out of date and puts the evidence back in the queue", async () => {
  const app = await boot();
  const p = app.store.get<any>(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", { ...p, assessorId: "A1" });
  const A1 = who("A1", "internal_assessor");
  await goLive(app, "evidence_checklist", "*", STARTERS.evidence_checklist, QA, ADMIN);
  assert.equal((await bff(app, A1, "GET", "/quality/queue")).body.rows[0].reason, "never_checked");
  await bff(app, A1, "POST", "/quality/evidence/E1", {
    answers: { "auth-1": "yes", "val-1": "yes", "cur-1": "yes", "suf-1": "yes" },
  });
  assert.equal((await bff(app, A1, "GET", "/quality/queue")).body.total, 0);
  const d = app.settings.newDraft(QA, "evidence_checklist:default");
  app.settings.update(QA, d.id, { content: { ...STARTERS.evidence_checklist, passMarkPct: 80 } });
  await app.settings.submit(QA, d.id);
  await app.settings.approve(ADMIN, d.id);
  assert.equal(
    (await bff(app, A1, "GET", "/quality/queue")).body.rows[0].reason,
    "older_checklist",
  );
  const v = await bff(app, A1, "GET", "/quality/evidence/E1");
  assert.equal(v.body.stale, true);
  assert.equal(v.body.history[0].checklistVersionId, "evidence_checklist:default@1");
});

/* ------------------------------------------------------------------ accommodations */

test("extra time is a share of the time given, the largest grant applies, revoked grants do not", () => {
  const g = (pct: number, revokedAt?: string) => ({
    kind: "extra_time" as const,
    extraTimePct: pct,
    revokedAt,
  });
  const r = effectiveDueAt("2026-01-01T00:00:00Z", "2026-01-21T00:00:00Z", [
    g(25),
    g(50, "2026-01-02T00:00:00Z"),
    g(10),
  ]);
  assert.equal(r.extraTimePct, 25);
  assert.equal(r.extraDays, 5);
  assert.equal(r.dueAt, "2026-01-26T00:00:00.000Z");
  assert.equal(
    effectiveDueAt("2026-01-01T00:00:00Z", "2026-01-21T00:00:00Z", []).dueAt,
    "2026-01-21T00:00:00Z",
  );
  assert.equal(effectiveDueAt("bad", "2026-01-21T00:00:00Z", [g(25)]).extraDays, 0);
  assert.equal(
    effectiveDueAt("2026-02-01T00:00:00Z", "2026-01-21T00:00:00Z", [g(25)]).extraDays,
    0,
    "a due date before the start is left alone",
  );
  const opt = {
    key: "x",
    label: "X",
    kind: "extra_time" as const,
    requiresApproval: true,
    alteresStandard: false,
    defaultExtraTimePct: 25,
    maxExtraTimePct: 50,
  };
  assert.equal(resolveExtraTimePct(opt), 25);
  assert.equal(resolveExtraTimePct(opt, 40), 40);
  assert.throws(() => resolveExtraTimePct(opt, 60), /at most 50%/);
  assert.throws(() => resolveExtraTimePct(opt, 0), /more than 0/);
  assert.equal(resolveExtraTimePct({ ...opt, kind: "scribe" }, 10), undefined);
});

test("accommodation flow: the learner asks, a person decides, the grant is bounded by the version that allowed it and moves the due date", async () => {
  const app = await boot();
  const L1 = who("L1", "student");
  const p = app.store.get<any>(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", {
    ...p,
    dueAt: new Date(Date.parse(p.createdAt) + 40 * 86_400_000).toISOString(),
  });
  const none = await bff(app, L1, "GET", "/accommodations/mine");
  assert.equal(none.body.configured, false);
  assert.equal(
    (
      await bff(app, L1, "POST", "/accommodations/request", {
        optionKey: "extra-time",
        reason: "I have a medical appointment series",
      })
    ).status,
    409,
  );
  const vid = await goLive(app, "accommodations", "*", STARTERS.accommodations, COORD, ADMIN);
  const mine = await bff(app, L1, "GET", "/accommodations/mine");
  assert.equal(mine.body.options.length, 2);
  assert.equal(
    (
      await bff(app, L1, "POST", "/accommodations/request", {
        optionKey: "nope",
        reason: "a long enough reason",
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await bff(app, L1, "POST", "/accommodations/request", {
        optionKey: "extra-time",
        reason: "short",
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await bff(app, L1, "POST", "/accommodations/request", {
        optionKey: "extra-time",
        reason: "Needs time after surgery",
        extraTimePct: 80,
      })
    ).status,
    422,
  );
  const req = await bff(app, L1, "POST", "/accommodations/request", {
    optionKey: "extra-time",
    reason: "Needs time after surgery",
    extraTimePct: 40,
  });
  assert.equal(req.status, 201);
  assert.equal(req.body.settingVersionId, vid);
  assert.equal(
    (
      await bff(app, L1, "POST", "/accommodations/request", {
        optionKey: "extra-time",
        reason: "Needs time after surgery",
      })
    ).status,
    409,
    "no duplicates",
  );
  assert.equal(
    (
      await bff(app, L1, "POST", `/accommodations/requests/${req.body.id}/decide`, {
        approve: true,
      })
    ).status,
    403,
    "a learner cannot decide",
  );
  assert.equal(
    (
      await bff(
        app,
        who("svc:portal", "programme_coordinator"),
        "POST",
        `/accommodations/requests/${req.body.id}/decide`,
        { approve: true },
      )
    ).status,
    403,
    "nor a machine key",
  );
  assert.equal(
    (await bff(app, COORD, "GET", "/accommodations/queue")).body.requests[0].status,
    "pending",
  );
  assert.equal(
    (
      await bff(app, COORD, "POST", `/accommodations/requests/${req.body.id}/decide`, {
        approve: false,
      })
    ).status,
    422,
    "a decline needs a reason",
  );
  const ok = await bff(app, COORD, "POST", `/accommodations/requests/${req.body.id}/decide`, {
    approve: true,
    note: "Medical letter seen",
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "approved");
  const grant = app.store.get<any>("accommodation.grants", ok.body.grantId);
  assert.equal(grant.extraTimePct, 40);
  assert.equal(grant.settingVersionId, vid);
  const after = await bff(app, L1, "GET", "/accommodations/mine");
  assert.equal(after.body.due.extraTimePct, 40);
  assert.equal(after.body.due.extraDays, 16);
  assert.equal(after.body.grants.length, 1);
  assert.ok(
    app.store.list(
      "notify.outbox",
      (n: any) => n.to === "L1" && n.template === "accommodation.approved",
    ).length === 1,
  );
  assert.equal(
    (
      await bff(app, COORD, "POST", `/accommodations/grants/${ok.body.grantId}/revoke`, {
        note: "Appointment series ended",
      })
    ).status,
    200,
  );
  assert.equal((await bff(app, L1, "GET", "/accommodations/mine")).body.due.extraDays, 0);
});

test("an accommodation granted under one version is not widened by a later, more generous version", async () => {
  const app = await boot();
  const L1 = who("L1", "student");
  await goLive(app, "accommodations", "*", STARTERS.accommodations, COORD, ADMIN);
  const req = await bff(app, L1, "POST", "/accommodations/request", {
    optionKey: "extra-time",
    reason: "Needs time after surgery",
    extraTimePct: 50,
  });
  const d = app.settings.newDraft(COORD, "accommodations:default");
  const content = JSON.parse(JSON.stringify(STARTERS.accommodations));
  content.options[0].maxExtraTimePct = 100;
  app.settings.update(COORD, d.id, { content });
  await app.settings.submit(COORD, d.id);
  await app.settings.approve(ADMIN, d.id);
  const out = await bff(app, COORD, "POST", `/accommodations/requests/${req.body.id}/decide`, {
    approve: true,
    extraTimePct: 90,
  });
  assert.equal(out.status, 422);
  assert.match(out.body.error.why + out.body.error.title, /./);
});

test("an accommodation that alters the competency standard is refused by the rule service", async () => {
  const app = await boot();
  const content = {
    options: [
      {
        key: "easy",
        label: "Easier standard",
        kind: "scribe",
        requiresApproval: true,
        alteresStandard: true,
      },
    ],
  };
  const v = app.settings.create(COORD, { kind: "accommodations", name: "Bad options", content });
  await assert.rejects(
    () => app.settings.submit(COORD, v.id),
    (e: any) =>
      e.code === "INVALID" && /never alter the competency standard/.test(e.problems.join()),
  );
});

/* ------------------------------------------------------------------ export templates */

test("redaction hides contact details, internal comments and assessor identity (pseudonymised, stable)", () => {
  const rec = {
    id: "D1",
    outcome: "competent",
    decidedBy: "A1",
    email: "x@y.z",
    internalNote: "weak learner",
    nested: { assessorName: "Asha", phone: "0700" },
  };
  const ps = (s: string) => `p-${s.length}`;
  const out = redactRecord(
    rec,
    ["learner_contact", "assessor_names", "internal_comments"],
    ps,
  ) as any;
  assert.equal(out.email, undefined);
  assert.equal(out.internalNote, undefined);
  assert.equal(out.decidedBy, "p-2");
  assert.equal(out.nested.assessorName, "p-4");
  assert.equal(out.nested.phone, undefined);
  assert.equal(out.outcome, "competent");
  assert.deepEqual(redactRecord(rec, [], ps), rec);
});

async function packaged(app: any, actor: any, tpl: string) {
  const r = await app.rt.call(
    "POE-OPS-001",
    { op: "request", portfolioId: "P1", template: tpl },
    actor,
  );
  await app.settle();
  const st = await app.rt.call("POE-OPS-001", { op: "status", exportId: r.exportId }, actor);
  assert.equal(st.export.status, "done", JSON.stringify(st.export));
  const bytes = await app.rt.blobs.readAll(st.export.blobKey);
  return {
    st,
    files: Object.fromEntries(
      readZip(bytes).map((f) => [f.name, Buffer.from(f.data).toString("utf8")]),
    ),
  };
}

test("exports use the approved template: its parts, its redactions, its notice, and the version is recorded on the job", async () => {
  const app = await boot();
  app.store.put(C.decision, "D1", {
    id: "D1",
    portfolioId: "P1",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: "2026-11-01T00:00:00Z",
    revision: 1,
    status: "final",
    hash: "x",
    prevHash: "y",
    email: "learner@example.test",
    internalNote: "private remark",
  });
  const tpl = {
    ...STARTERS.export_template,
    include: ["manifest", "decisions", "evidence_index", "authenticity_statement"],
    redact: ["internal_comments", "assessor_names", "learner_contact"],
    watermark: "Confidential: for verification only",
  };
  const vid = await goLive(app, "export_template", "ext-verifier", tpl, COORD, ADMIN);
  const A = who("ver1", "internal_verifier", "qa_officer");
  const { st, files } = await packaged(app, A, "ext-verifier");
  assert.equal(st.export.templateVersionId, vid);
  assert.ok(
    files["MANIFEST.json"] &&
      files["decisions.json"] &&
      files["evidence-index.json"] &&
      files["authenticity-statement.json"] &&
      files["EXPORT-NOTICE.txt"],
  );
  assert.ok(
    !Object.keys(files).some((n) => n.startsWith("evidence/")),
    "no evidence files were asked for",
  );
  assert.match(files["EXPORT-NOTICE.txt"], /Confidential: for verification only/);
  const d = JSON.parse(files["decisions.json"])[0];
  assert.equal(d.email, undefined);
  assert.equal(d.internalNote, undefined);
  assert.match(d.decidedBy, /^person-[0-9a-f]{8}$/);
  assert.ok(!files["decisions.json"].includes("A1"));
  const man = JSON.parse(files["MANIFEST.json"]);
  assert.ok(JSON.stringify(man).includes("decisions.json"));
});

test("an export that includes files carries them; one over the size limit fails with a clear reason; unknown templates are refused", async () => {
  const app = await boot();
  const A = who("ver1", "internal_verifier", "qa_officer");
  await goLive(
    app,
    "export_template",
    "with-files",
    {
      ...STARTERS.export_template,
      include: ["manifest", "decisions", "evidence_index", "evidence_files"],
    },
    COORD,
    ADMIN,
  );
  const { files } = await packaged(app, A, "with-files");
  assert.ok(Object.keys(files).some((n) => n.startsWith("evidence/E1_")));
  await assert.rejects(
    () =>
      app.rt.call(
        "POE-OPS-001",
        { op: "request", portfolioId: "P1", template: "does-not-exist" },
        A,
      ),
    /not available/,
  );
  const plain = await app.rt.call(
    "POE-OPS-001",
    { op: "request", portfolioId: "P1", template: "default" },
    A,
  );
  assert.ok(plain.exportId);
});

test("an export over the template's size limit fails with the size in the reason", async () => {
  const app = await boot();
  const A = who("ver1", "internal_verifier", "qa_officer");
  const tiny = {
    ...STARTERS.export_template,
    include: ["manifest", "decisions", "evidence_index", "evidence_files"],
    maxTotalMb: 1,
  };
  await goLive(app, "export_template", "tiny", tiny, COORD, ADMIN);
  const meta = app.rt.blobs.list()[0];
  assert.ok(meta);
  const real = app.rt.blobs.head.bind(app.rt.blobs);
  (app.rt.blobs as any).head = (k: string) => {
    const m = real(k);
    return m ? { ...m, sizeBytes: 5 * 1024 * 1024 } : m;
  };
  const r = await app.rt.call(
    "POE-OPS-001",
    { op: "request", portfolioId: "P1", template: "tiny" },
    A,
  );
  await app.settle();
  const st = await app.rt.call("POE-OPS-001", { op: "status", exportId: r.exportId }, A);
  assert.equal(st.export.status, "failed");
  assert.match(st.export.error, /5 MB, over this template's limit of 1 MB/);
});

test("a learner may only use templates meant for learners", async () => {
  const app = await boot();
  await goLive(app, "export_template", "ext-verifier", STARTERS.export_template, COORD, ADMIN);
  await goLive(
    app,
    "export_template",
    "my-copy",
    {
      ...STARTERS.export_template,
      id: "my-copy",
      name: "My copy",
      recipientKind: "learner",
      include: ["manifest", "evidence_index"],
      redact: ["internal_comments"],
    },
    COORD,
    ADMIN,
  );
  const L1 = who("L1", "student");
  await assert.rejects(
    () =>
      app.rt.call(
        "POE-OPS-001",
        { op: "request", portfolioId: "P1", template: "ext-verifier" },
        L1,
      ),
    /not for learners/,
  );
  assert.ok(
    (
      await app.rt.call(
        "POE-OPS-001",
        { op: "request", portfolioId: "P1", template: "my-copy" },
        L1,
      )
    ).exportId,
  );
});

test("a PDF export template cannot be approved because the packager cannot make one", async () => {
  const app = await boot();
  const v = app.settings.create(COORD, {
    kind: "export_template",
    name: "PDF pack",
    scope: "pdf",
    content: {
      ...STARTERS.export_template,
      format: "pdf",
      include: ["manifest", "decisions", "evidence_index"],
    },
  });
  await assert.rejects(
    () => app.settings.submit(COORD, v.id),
    (e: any) => /PDF export is not available/.test(e.problems.join()),
  );
});

/* ------------------------------------------------------------------ portfolio templates */

const template = {
  id: "carp",
  name: "Carpentry portfolio",
  programmeId: "PRG1",
  version: 1,
  sections: [
    {
      id: "practical",
      title: "Practical work",
      kind: "evidence",
      required: true,
      minItems: 2,
      criterionIds: ["C1", "C2"],
    },
    { id: "reflect", title: "Reflection", kind: "reflection", required: true, minItems: 1 },
    { id: "declaration", title: "Declaration", kind: "declaration", required: true },
  ],
};

test("a portfolio template adds its required sections to the readiness checks, only for portfolios created after it went live", async () => {
  const app = await boot();
  const L1 = who("L1", "student");
  const before = await bff(app, L1, "GET", "/submit/checklist");
  await goLive(app, "portfolio_template", "PRG1", template, COORD, ADMIN);
  const same = await bff(app, L1, "GET", "/submit/checklist");
  assert.deepEqual(
    same.body.blockers.map((b: any) => b.kind),
    before.body.blockers.map((b: any) => b.kind),
    "a portfolio created before the template is not moved to it",
  );
  const old = app.store.get<any>(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", {
    ...old,
    createdAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const now = await bff(app, L1, "GET", "/submit/checklist");
  const tb = now.body.blockers.filter((b: any) => b.kind === "template_section");
  assert.deepEqual(tb.map((b: any) => b.params.sectionId).sort(), ["practical", "reflect"]);
  assert.match(tb.find((b: any) => b.params.sectionId === "practical").params.why, /of 2 items/);
  assert.equal(now.body.ready, false);
});

test("template validation checks criteria against the programme's curriculum", async () => {
  const app = await boot();
  const bad = {
    ...template,
    sections: [
      { ...template.sections[0], criterionIds: ["C1", "NOPE"] },
      ...template.sections.slice(1),
    ],
  };
  const v = app.settings.create(COORD, {
    kind: "portfolio_template",
    scope: "PRG1",
    name: "Carpentry",
    content: bad,
  });
  await assert.rejects(
    () => app.settings.submit(COORD, v.id),
    (e: any) => /unknown criteria: NOPE/.test(e.problems.join()),
  );
});

test("deadline reminders use the extended date, so a learner with extra time is not nagged about the original one", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const day = 86_400_000;
  const p = app.store.get<any>(C.portfolio, "P1");
  const sys = who("sys", "system_admin");
  app.store.put(C.portfolio, "P1", {
    ...p,
    state: "active",
    dueAt: new Date(Date.parse(p.createdAt) + 10 * day).toISOString(),
  });
  clk.advance(11 * day);
  const overdue = await app.rt.call<any>("POE-AUTO-005", { mode: "sweep" }, sys);
  assert.ok(
    overdue.plans.some((x: any) => x.portfolioId === "P1" && x.kind === "overdue"),
    "without extra time the portfolio is one day overdue",
  );
  app.store.put("accommodation.grants", "ACG-1", {
    id: "ACG-1",
    portfolioId: "P1",
    learnerId: "L1",
    optionKey: "extra-time",
    kind: "extra_time",
    extraTimePct: 50,
    approvedBy: "c",
    approvedAt: "2026-01-01T00:00:00Z",
    settingVersionId: "v",
  });
  const after = await app.rt.call<any>("POE-AUTO-005", { mode: "sweep" }, sys);
  assert.equal(
    after.plans.filter((x: any) => x.portfolioId === "P1" && x.kind === "overdue").length,
    0,
    "with 50% extra time the due date is day 15",
  );
});

test("accommodation notices have a template and are really sent to the learner", async () => {
  const clk = makeClock("2026-11-02T08:00:00.000Z"); // 11:00 in Nairobi, outside quiet hours
  const app = await boot({ clock: clk.clock });
  const L1 = who("L1", "student");
  await goLive(app, "accommodations", "*", STARTERS.accommodations, COORD, ADMIN);
  const a = await bff(app, L1, "POST", "/accommodations/request", {
    optionKey: "alt-format",
    reason: "I use a screen reader for documents",
  });
  const b = await bff(app, L1, "POST", "/accommodations/request", {
    optionKey: "extra-time",
    reason: "Medical appointments weekly",
  });
  await bff(app, COORD, "POST", `/accommodations/requests/${a.body.id}/decide`, { approve: true });
  await bff(app, COORD, "POST", `/accommodations/requests/${b.body.id}/decide`, {
    approve: false,
    note: "Please bring the clinic letter",
  });
  const out = await app.rt.call<any>("POE-AUTO-021", {}, who("sys", "system_admin"));
  assert.equal(out.failed, 0, JSON.stringify(out));
  const rows = app.store
    .list<any>("notify.outbox", (n) => n.template.startsWith("accommodation."))
    .map((x) => x.doc);
  assert.equal(rows.length, 2);
  assert.ok(
    rows.every((r) => ["sent", "suppressed"].includes(r.status)),
    JSON.stringify(rows.map((r) => [r.template, r.status, r.lastError])),
  );
});

test("the learner requirements view lists every section with its state, and says so when no template applies", async () => {
  const app = await boot();
  const L1 = who("L1", "student");
  const none = await bff(app, L1, "GET", "/requirements");
  assert.equal(none.status, 200);
  assert.equal(none.body.hasTemplate, false);
  assert.deepEqual(none.body.sections, []);
  await goLive(app, "portfolio_template", "PRG1", template, COORD, ADMIN);
  const p = app.store.get<any>(C.portfolio, "P1");
  app.store.put(C.portfolio, "P1", {
    ...p,
    createdAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const r = await bff(app, L1, "GET", "/requirements");
  assert.equal(r.body.hasTemplate, true);
  assert.equal(r.body.template.name, "Carpentry portfolio");
  assert.deepEqual(
    r.body.sections.map((s: any) => s.id),
    ["practical", "reflect", "declaration"],
  );
  assert.equal(r.body.sections.find((s: any) => s.id === "practical").satisfied, false);
  assert.equal(r.body.requiredLeft >= 2, true);
  assert.equal(
    (await bff(app, who("t1", "trainer"), "GET", "/requirements")).status >= 400,
    true,
    "only learners have a portfolio of their own",
  );
});
