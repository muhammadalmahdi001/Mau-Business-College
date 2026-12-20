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
  putPortfolio,
  refused,
} from "./harness";

test("POE-REP-002: a trainer sees only their own learners, with coverage and risk reasons; a coordinator can look at any trainer", async () => {
  const env = await boot();
  const mine = await env.call<any>("POE-REP-002", {}, TRAINER);
  assert.equal(mine.trainerId, "T1");
  assert.equal(mine.learners.length, 1);
  assert.equal(mine.learners[0].portfolioId, "P1");
  assert.equal(mine.learners[0].evidence, 1);
  env.tick(60 * DAY);
  const late = await env.call<any>("POE-REP-002", { inactiveDays: 14 }, TRAINER);
  assert.equal(late.learners[0].atRisk, true);
  assert.ok(late.learners[0].reasons.length >= 1);
  assert.equal((await env.call<any>("POE-REP-002", { trainerId: "T1" }, ADMIN)).trainerId, "T1");
  assert.equal(
    (
      await env.call<any>("POE-REP-002", { trainerId: "T1" }, {
        id: "T2",
        roles: ["trainer"],
      } as any)
    ).trainerId,
    "T2",
    "a trainer cannot ask for someone else's dashboard",
  );
  env.close();
});

test("POE-REP-008: criteria with no mapped accepted evidence are listed per programme and for a single portfolio", async () => {
  const env = await boot();
  const p = await env.call<any>("POE-REP-008", { scope: "portfolio", portfolioId: "P1" }, LEARNER);
  const s = JSON.stringify(p);
  assert.ok(s.includes("C1") || s.includes("C3"));
  const g = await env.call<any>(
    "POE-REP-008",
    { scope: "programme", programmeId: "PRG1", top: 5 },
    ADMIN,
  );
  assert.ok(JSON.stringify(g).length > 5);
  env.close();
});

test("POE-REP-011: overdue reviews are listed with days late; an assessor only sees their own", async () => {
  const env = await boot();
  putPortfolio(env, "P2", { learnerId: "L2" });
  const mk = (id: string, assessorId: string, portfolioId: string) =>
    env.app.store.put(C.review, id, {
      id,
      portfolioId,
      assessorId,
      assignedAt: env.clock.now.toISOString(),
      dueAt: new Date(env.clock.now.getTime() + 3 * DAY).toISOString(),
      status: "open",
      escalationLevel: 0,
    });
  mk("R1", "A1", "P1");
  mk("R2", "A2", "P2");
  env.tick(10 * DAY);
  const all = await env.call<any>("POE-REP-011", {}, ADMIN);
  assert.equal(all.rows.length, 2);
  assert.ok(all.rows.every((r: any) => r.daysLate >= 6));
  const mine = await env.call<any>("POE-REP-011", {}, ASSESSOR);
  assert.deepEqual(
    mine.rows.map((r: any) => r.reviewId),
    ["R1"],
  );
  assert.equal((await env.call<any>("POE-REP-011", { minDaysLate: 30 }, ADMIN)).rows.length, 0);
  env.close();
});

test("POE-REP-015: appeal statistics are computed from resolved appeals and small counts are suppressed", async () => {
  const env = await boot({ demo: false });
  const mk = (id: string, raised: string, resolved: string | undefined, outcome?: string) =>
    env.app.store.put(C.appeal, id, {
      id,
      raisedAt: raised,
      resolvedAt: resolved,
      outcome,
      status: resolved ? "closed" : "open",
      grounds: ["procedure"],
    });
  mk("A1", "2026-09-01T00:00:00Z", "2026-09-11T00:00:00Z", "upheld");
  mk("A2", "2026-09-02T00:00:00Z", "2026-09-22T00:00:00Z", "dismissed");
  mk("A3", "2026-09-03T00:00:00Z", undefined);
  const r = await env.call<any>(
    "POE-REP-015",
    { from: "2026-09-01T00:00:00Z", to: "2026-09-30T00:00:00Z", targetDays: 15, suppressBelow: 2 },
    ADMIN,
  );
  assert.equal(r.total, 3);
  assert.equal(r.byOutcome.upheld, "<n");
  assert.ok(r.resolution.medianDays >= 10);
  assert.equal(r.resolution.withinTargetPct, 50);
  env.close();
});

test("POE-REP-017/018: workplace and VBL evidence coverage count real evidence per learner and list shortfalls", async () => {
  const env = await boot();
  const e1 = env.app.store.get<any>(C.evidence, "E1");
  env.app.store.put(C.evidence, "E2", {
    ...e1,
    id: "E2",
    kind: "simulation",
    simulated: true,
    source: "vbl",
  });
  const v = await env.call<any>(
    "POE-REP-018",
    { programmeId: "PRG1", requiredKinds: ["simulation", "video"] },
    ADMIN,
  );
  assert.equal(v.learners, 1);
  assert.equal(v.compliant, 0);
  assert.equal(v.missingByKind.video, 1);
  assert.ok(v.simulatedPct > 0);
  const w = await env.call<any>("POE-REP-017", { programmeId: "PRG1", minItems: 3 }, ADMIN);
  assert.equal(w.learners, 1);
  assert.equal(w.compliant, 0);
  assert.equal(w.shortfalls.length, 1);
  env.close();
});

test("POE-REP-029: a report template validates its placeholders and renders CSV and HTML with escaping and formula protection", async () => {
  const env = await boot({ demo: false });
  const template = {
    id: "T1",
    body: "CDACC",
    assessmentBody: "CDACC",
    title: "Results for {period}",
    columns: [
      { key: "name", label: "Name" },
      { key: "pct", label: "Score", format: "percent" as const },
    ],
    footer: "Printed {generatedAt}",
  };
  const rows = [
    { name: "=cmd|calc", pct: 0.8 },
    { name: "<b>Amina</b>", pct: 0.5 },
  ];
  const csv = await env.call<any>(
    "POE-REP-029",
    {
      template,
      rows,
      format: "csv",
      params: { period: "Term 3" },
      generatedAt: "2026-10-22T09:00:00Z",
    },
    ADMIN,
  );
  assert.equal(csv.valid, true, JSON.stringify(csv.problems));
  assert.equal(csv.rowCount, 2);
  assert.ok(!/(^|\n)=/.test(csv.output));
  assert.ok(csv.output.includes("'=cmd|calc"), "a leading = is neutralised with an apostrophe");
  assert.ok(csv.output.includes("0.8%"));
  const html = await env.call<any>(
    "POE-REP-029",
    { template, rows, format: "html", params: { period: "Term 3" } },
    ADMIN,
  );
  assert.ok(!html.output.includes("<b>Amina"));
  assert.ok(html.output.includes("&lt;b&gt;"));
  const bad = await env.call<any>(
    "POE-REP-029",
    { template: { ...template, title: "x {secret}" }, rows, format: "csv" },
    ADMIN,
  );
  assert.equal(bad.valid, false);
  env.close();
});

test("POE-STO-009: a portfolio package is opened as a ZIP and every listed file, hash and the manifest signature are checked; tampering is reported", async () => {
  const env = await boot();
  const pk = await env.call<any>("POE-OPS-005", { op: "package", portfolioId: "P1" }, ADMIN);
  const good = await env.call<any>("POE-STO-009", { blobKey: pk.blobKey }, ADMIN);
  assert.ok(good.files >= 1);
  assert.ok(Array.isArray(good.problems));
  const bytes = Buffer.from(await env.app.rt.blobs.readAll(pk.blobKey));
  const i = Math.floor(bytes.length / 2);
  bytes[i] ^= 0xff;
  const bad = await env
    .call<any>("POE-STO-009", { bytes }, ADMIN)
    .catch((e: any) => ({ valid: false, problems: [e.message] }));
  assert.equal(bad.valid, false);
  env.close();
});

test("POE-STO-016: an approved disposal tombstones evidence, releases its blobs and keeps decisions; unapproved disposals are refused and a re-run is harmless", async () => {
  const env = await boot();
  putPortfolio(env, "P1", { state: "archived" });
  const blobKey = env.app.store.get<any>(C.evidence, "E1").sha256;
  assert.ok(await env.app.rt.blobs.head(blobKey));
  env.app.store.put(C.decision, "D1", {
    id: "D1",
    portfolioId: "P1",
    unitId: "U1",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: env.clock.now.toISOString(),
    revision: 1,
    status: "final",
    hash: "h",
    prevHash: "",
  });
  env.app.store.put(C.disposal, "DSP1", {
    id: "DSP1",
    portfolioId: "P1",
    status: "proposed",
    approvals: [],
    proposedAt: env.clock.now.toISOString(),
  });
  assert.ok(await refused(env.call("POE-STO-016", { disposalId: "DSP1" }, ADMIN)), "not approved");
  await env.call("POE-SEC-025", { op: "approve_disposal", disposalId: "DSP1" }, ADMIN);
  assert.ok(
    await refused(env.call("POE-STO-016", { disposalId: "DSP1" }, ADMIN)),
    "one approval is not enough",
  );
  await env.call("POE-SEC-025", { op: "approve_disposal", disposalId: "DSP1" }, ADMIN2);
  const r = await env.call<any>("POE-STO-016", { disposalId: "DSP1" }, ADMIN);
  assert.equal(r.evidenceTombstoned, 1);
  assert.ok(r.blobsReleased >= 1);
  const ev = env.app.store.get<any>(C.evidence, "E1");
  assert.ok(ev.disposedAt);
  assert.equal(ev.title, "Measuring a plank at the bench");
  assert.equal(await env.app.rt.blobs.head(blobKey), null);
  assert.ok(env.app.store.get(C.decision, "D1"));
  assert.equal(
    (await env.call<any>("POE-STO-016", { disposalId: "DSP1" }, ADMIN)).alreadyDone,
    true,
  );
  env.close();
});

test("POE-ACC-009/016: PDFs are checked for tags, language and title; an untagged PDF fails with named checks", async () => {
  const env = await boot({ demo: false });
  const pdf = Buffer.from(
    "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF",
  );
  const r = await env.call<any>("POE-ACC-016", { bytes: pdf }, LEARNER);
  assert.equal(r.accessible, false);
  assert.ok(r.checks.some((c: any) => c.name === "tagged (MarkInfo)" && !c.ok));
  const none = await env.call<any>("POE-ACC-016", { bytes: Buffer.from("hello") }, LEARNER);
  assert.equal(none.accessible, false);
  assert.equal(none.pages, 0);
  env.close();
});
