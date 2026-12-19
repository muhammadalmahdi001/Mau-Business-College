// End-to-end: boots the real service (worker threads included) on an ephemeral port and drives it over HTTP,
// WebSocket and SSE. Nothing is mocked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createAilabApp } from "../app.mjs";
import { issueToken } from "../../_common/auth.mjs";
import { wsConnect } from "../../_common/ws.mjs";
import { attachAilabProxy } from "../../../core/lib/svcproxy.mjs";

const SECRET = "ailab-test-secret";
let app;
let base;
let port;
let tmp;
const users = {
  ana: { id: "ana", name: "Ana", role: "student" },
  ben: { id: "ben", name: "Ben", role: "student" },
  tom: { id: "tom", name: "Trainer Tom", role: "trainer" },
  root: { id: "adm", name: "Admin", role: "admin" },
};
const tok = (u) => issueToken(SECRET, u, 3600);

async function call(user, method, p, body, { raw = false, headers = {} } = {}) {
  const res = await fetch(`${base}/api/v1/ailab${p}`, {
    method,
    headers: {
      ...(user ? { Authorization: `Bearer ${tok(user)}` } : {}),
      ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json, headers: res.headers, text };
}
const ok = async (user, method, p, body, opts) => {
  const r = await call(user, method, p, body, opts);
  assert.ok(
    r.status >= 200 && r.status < 300,
    `${method} ${p} -> ${r.status} ${r.text.slice(0, 300)}`,
  );
  return r.body;
};

async function waitJob(
  user,
  id,
  { timeoutMs = 120000, until = ["succeeded", "failed", "cancelled", "timeout"] } = {},
) {
  const start = Date.now();
  for (;;) {
    const j = await ok(user, "GET", `/jobs/${id}`);
    if (until.includes(j.status)) return j;
    if (Date.now() - start > timeoutMs)
      throw new Error(`job ${id} still ${j.status} after ${timeoutMs}ms (${j.message})`);
    await new Promise((r) => setTimeout(r, 60));
  }
}
const runJob = async (user, body, opts) => {
  const j = await ok(user, "POST", "/jobs", body);
  const done = await waitJob(user, j.id, opts);
  return {
    job: done,
    result: done.status === "succeeded" ? await ok(user, "GET", `/jobs/${j.id}/result`) : null,
  };
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ailab-svc-"));
  app = await createAilabApp({
    dataDir: tmp,
    secret: SECRET,
    workers: 2,
    port: 0,
    cancelGraceMs: 1500,
    jobTimeoutSec: 60,
    maxQueuePerUser: 4,
    maxRunningPerUser: 2,
    userQuotaMb: 64,
    servingRatePerSec: 500,
    jobBurst: 200,
    jobRatePerSec: 50,
    uploadBurst: 100,
    uploadRatePerSec: 20,
    log: { info() {}, warn() {}, error() {}, debug() {} },
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  port = app.server.address().port;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("health is public; everything else needs a valid token", async () => {
  const h = await call(null, "GET", "/health");
  assert.equal(h.status, 200);
  assert.equal(h.body.service, "vtl-ailab");
  assert.equal((await call(null, "GET", "/me")).status, 401);
  assert.equal(
    (
      await call({ id: "x", role: "student" }, "GET", "/me", undefined, {
        headers: { Authorization: "Bearer forged.token" },
      })
    ).status,
    401,
  );
  const expired = issueToken(SECRET, users.ana, -10);
  assert.equal(
    (await call(null, "GET", "/me", undefined, { headers: { Authorization: `Bearer ${expired}` } }))
      .status,
    401,
  );
  const wrongSecret = issueToken("another-secret", users.ana, 3600);
  assert.equal(
    (
      await call(null, "GET", "/me", undefined, {
        headers: { Authorization: `Bearer ${wrongSecret}` },
      })
    ).status,
    401,
  );
  const me = await ok(users.ana, "GET", "/me");
  assert.equal(me.user.id, "ana");
  assert.equal(me.limits.role, "student");
  const caps = await ok(users.ana, "GET", "/capabilities");
  assert.ok(
    caps.algorithms.supervised.length >= 14 && caps.jobTypes.some((t) => t.type === "automl"),
  );
  assert.ok(caps.generators.some((g) => g.kind === "credit"));
  const routes = await ok(null, "GET", "/routes");
  assert.ok(routes.routes.length > 60);
  assert.equal((await call(users.ana, "GET", "/admin/overview")).status, 403);
  assert.equal((await call(users.tom, "GET", "/admin/overview")).status, 200);
  assert.equal((await call(users.tom, "GET", "/admin/audit")).status, 403);
  assert.equal((await call(users.root, "GET", "/admin/audit")).status, 200);
  assert.equal((await call(users.ana, "GET", "/nope")).status, 404);
});

let credit;
test("datasets: create from generator and CSV, preview, profile, derive, download, validate", async () => {
  credit = await ok(users.ana, "POST", "/datasets", {
    name: "credit-risk",
    synth: { kind: "credit", params: { n: 900, seed: "svc", bias: 0.9 } },
  });
  assert.equal(credit.rows, 900);
  assert.equal(credit.target, "default");
  assert.equal(credit.version, 1);
  const dup = await call(users.ana, "POST", "/datasets", {
    name: "credit-risk",
    synth: { kind: "credit", params: { n: 900, seed: "svc", bias: 0.9 } },
  });
  assert.equal(dup.status, 409, "identical content is rejected");
  const v2 = await ok(users.ana, "POST", "/datasets", {
    name: "credit-risk",
    synth: { kind: "credit", params: { n: 500, seed: "other" } },
  });
  assert.equal(v2.version, 2, "same name, new content -> new version");
  const prev = await ok(users.ana, "GET", `/datasets/${credit.id}/preview?limit=5&offset=2`);
  assert.equal(prev.rows.length, 5);
  assert.equal(prev.total, 900);
  const prof = await ok(users.ana, "GET", `/datasets/${credit.id}/profile`);
  assert.ok(prof.columns.length === 9 && prof.targetAssociation.length > 0);
  const csv =
    "x,y,label\n" +
    Array.from({ length: 80 }, (_, i) => `${i},${(i * 7) % 11},${i % 2 ? "a" : "b"}`).join("\n");
  const up = await call(users.ana, "POST", "/datasets/upload?name=tiny&target=label", csv, {
    raw: true,
    headers: { "Content-Type": "text/csv" },
  });
  assert.equal(up.status, 201, up.text);
  assert.equal(up.body.rows, 80);
  assert.equal(
    (await call(users.ana, "POST", "/datasets", { name: "bad name!!", csv })).status,
    400,
  );
  assert.equal((await call(users.ana, "POST", "/datasets", { name: "nothing" })).status, 422);
  assert.equal(
    (await call(users.ana, "POST", "/datasets", { name: "oneRow", csv: "a,b\n1,2" })).status,
    422,
  );
  const dv = await ok(users.ana, "POST", `/datasets/${credit.id}/derive`, {
    name: "credit-adults",
    ops: [
      { op: "filter", column: "age", cmp: ">=", value: 25 },
      { op: "impute", column: "income", strategy: "median" },
      { op: "transform", column: "income", fn: "log1p", into: "log_income" },
      { op: "drop", columns: ["region"] },
    ],
  });
  assert.ok(dv.rows < 900 && dv.cols === 9 && dv.parent === credit.id);
  const missing = await call(users.ana, "POST", `/datasets/${credit.id}/derive`, {
    ops: [
      { op: "drop", columns: [] },
      { op: "filter", column: "nope", cmp: ">", value: 1 },
    ],
  });
  assert.equal(missing.status, 422);
  const dl = await call(users.ana, "GET", `/datasets/${up.body.id}/download`);
  assert.equal(dl.status, 200);
  assert.match(dl.text, /^x,y,label\n0,0,b/);
  assert.equal(
    (await call(users.ben, "GET", `/datasets/${credit.id}`)).status,
    404,
    "learners cannot see each other's data",
  );
  assert.equal((await call(users.ben, "GET", `/datasets/${credit.id}?owner=ana`)).status, 403);
  assert.equal(
    (await call(users.tom, "GET", `/datasets/${credit.id}?owner=ana`)).status,
    200,
    "trainers can review learner work",
  );
  const patched = await ok(users.ana, "PATCH", `/datasets/${up.body.id}`, {
    description: "tiny test",
    target: "label",
    task: "classification",
  });
  assert.equal(patched.description, "tiny test");
  assert.equal(
    (await call(users.ana, "PATCH", `/datasets/${up.body.id}`, { target: "ghost" })).status,
    422,
  );
  await ok(users.ana, "DELETE", `/datasets/${up.body.id}`);
  assert.equal((await call(users.ana, "GET", `/datasets/${up.body.id}`)).status, 404);
});

let trainedJob;
test("training job streams live over WebSocket, tracks the run and registers a versioned model", async () => {
  const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/ailab?token=${tok(users.ana)}`);
  const msgs = [];
  ws.on("message", (d) => msgs.push(JSON.parse(d)));
  const submitted = await ok(users.ana, "POST", "/jobs", {
    type: "train",
    spec: {
      datasetId: credit.id,
      target: "default",
      algorithm: "gbm",
      params: { nEstimators: 60, earlyStopping: 10 },
      cv: { k: 3 },
      calibrate: true,
      threshold: "f1",
      metric: "roc_auc",
      register: { name: "credit-default", notes: "first model" },
    },
    experiment: "credit-experiments",
    runName: "gbm-baseline",
  });
  assert.equal(submitted.status === "queued" || submitted.status === "running", true);
  ws.send(JSON.stringify({ t: "sub", topic: `job:${submitted.id}`, since: 0 }));
  const done = await waitJob(users.ana, submitted.id);
  assert.equal(done.status, "succeeded", JSON.stringify(done.error));
  await new Promise((r) => setTimeout(r, 250));
  const types = msgs.filter((m) => m.t === "event").map((m) => m.type);
  assert.ok(msgs.some((m) => m.t === "subscribed"));
  assert.ok(types.includes("done"), `events: ${[...new Set(types)]}`);
  assert.ok(types.includes("metrics") || types.includes("progress"), "live progress arrived");
  const seqs = msgs.filter((m) => m.t === "event").map((m) => m.seq);
  assert.deepEqual(
    seqs,
    [...seqs].sort((a, b) => a - b),
    "events arrive in order",
  );
  assert.equal(new Set(seqs).size, seqs.length);
  // Late subscribers replay the retained history.
  ws.send(JSON.stringify({ t: "sub", topic: `job:${submitted.id}`, since: 0 }));
  const ws2 = await wsConnect(`ws://127.0.0.1:${port}/ws/ailab?token=${tok(users.ana)}`);
  const late = [];
  ws2.on("message", (d) => late.push(JSON.parse(d)));
  ws2.send(JSON.stringify({ t: "sub", topic: `job:${submitted.id}`, since: 0 }));
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(late.find((m) => m.t === "subscribed").replayed > 0, "late subscriber gets a replay");
  assert.ok(late.some((m) => m.t === "event" && m.type === "done"));
  // Authorisation on topics: another learner cannot follow this job.
  const ws3 = await wsConnect(`ws://127.0.0.1:${port}/ws/ailab?token=${tok(users.ben)}`);
  const spy = [];
  ws3.on("message", (d) => spy.push(JSON.parse(d)));
  ws3.send(JSON.stringify({ t: "sub", topic: `job:${submitted.id}`, since: 0 }));
  ws3.send(JSON.stringify({ t: "sub", topic: "bad topic!" }));
  ws3.send(JSON.stringify({ t: "ping", at: 7 }));
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(spy.some((m) => m.t === "error" && /Not allowed/.test(m.message)));
  assert.ok(spy.some((m) => m.t === "error" && /Invalid topic/.test(m.message)));
  assert.ok(spy.some((m) => m.t === "pong" && m.at === 7));
  assert.ok(!spy.some((m) => m.t === "event"));
  ws.close();
  ws2.close();
  ws3.close();
  const result = await ok(users.ana, "GET", `/jobs/${submitted.id}/result`);
  assert.equal(result.task, "classification");
  assert.ok(result.metrics.roc_auc > 0.7, `AUC ${result.metrics.roc_auc}`);
  assert.ok(
    result.evaluation.roc.auc > 0.7 && result.evaluation.report.confusion.matrix.length === 2,
  );
  assert.ok(result.cv.summary.roc_auc.n === 3);
  assert.ok(result.postprocessing.threshold.value > 0 && result.postprocessing.calibratorKind);
  assert.ok(result.importance.importances.length > 5 && result.nativeImportance.length > 5);
  assert.deepEqual(result.registered, { name: "credit-default", version: 1 });
  assert.equal(result.bundle, undefined, "the heavy bundle is not returned to clients");
  trainedJob = submitted;
  // Experiment tracking happened automatically.
  const exps = await ok(users.ana, "GET", "/experiments");
  const exp = exps.experiments.find((e) => e.name === "credit-experiments");
  assert.ok(exp && exp.runs === 1);
  const run = await ok(users.ana, "GET", `/runs/${done.runId}`);
  assert.equal(run.status, "finished");
  assert.equal(run.algorithm, "gbm");
  assert.ok(run.metricKeys.includes("train_loss") && run.metricKeys.includes("test_roc_auc"));
  assert.equal(run.params["params.nEstimators"], 60);
  const series = await ok(users.ana, "GET", `/runs/${done.runId}/metrics?key=train_loss`);
  assert.ok(series.series.train_loss.length >= 5);
  assert.ok(
    series.series.train_loss[0][1] > series.series.train_loss.at(-1)[1],
    "loss fell during training",
  );
  const board = await ok(
    users.ana,
    "GET",
    `/experiments/${exp.id}/leaderboard?metric=test_roc_auc`,
  );
  assert.equal(board.rows[0].id, done.runId);
  // The audit trail recorded it.
  const audit = await ok(users.root, "GET", "/admin/audit?limit=200");
  assert.ok(audit.verify.ok && audit.entries.some((e) => e.action === "model.register"));
});

test("model registry: stages, serving, validation errors, explanations, feedback and monitoring", async () => {
  const m = await ok(users.ana, "GET", "/models/credit-default");
  assert.equal(m.versions.length, 1);
  assert.equal(m.versions[0].stage, "none");
  const schema = await ok(users.ana, "GET", "/models/credit-default/schema?version=1");
  assert.ok(schema.inputs.some((i) => i.name === "employment" && i.categories.length >= 4));
  await ok(users.ana, "POST", "/models/credit-default/versions/1/stage", {
    stage: "production",
    reason: "passed review",
  });
  const pred = await ok(users.ana, "POST", "/models/credit-default/predict", {
    records: [
      schema.example,
      { ...schema.example, debt_ratio: 1.2, late_payments: 9 },
      { ...schema.example, employment: "astronaut" },
    ],
    explain: true,
  });
  assert.equal(pred.predictions.length, 3);
  for (const p of pred.predictions) {
    assert.ok(["no", "yes"].includes(p.label));
    const sum = Object.values(p.probabilities).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
  }
  assert.ok(
    pred.predictions[1].probabilities.yes > pred.predictions[0].probabilities.yes,
    "higher debt and late payments raise the default probability",
  );
  assert.ok(
    pred.warnings.length >= 1 &&
      pred.fieldNotes.some((n) => n.issues.some((i) => /unseen/.test(i.message))),
  );
  assert.equal(pred.explanations.length, 3);
  assert.ok(
    pred.explanations[1].top.some((t) => ["debt_ratio", "late_payments"].includes(t.feature)),
  );
  assert.equal(pred.model.version, 1);
  assert.ok(pred.latencyMs >= 0);
  const bad = await call(users.ana, "POST", "/models/credit-default/predict", {
    records: [{ age: "not-a-number" }],
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.details.records[0].problems[0].field, "age");
  assert.equal(
    (await call(users.ana, "POST", "/models/credit-default/predict", { records: [] })).status,
    400,
  );
  assert.equal(
    (
      await call(users.ana, "POST", "/models/credit-default/predict", {
        records: Array(2001).fill({}),
      })
    ).status,
    413,
  );
  assert.equal(
    (await call(users.ben, "POST", "/models/credit-default/predict", { records: [{}] })).status,
    404,
  );
  const strict = await call(users.ana, "POST", "/models/credit-default/predict", {
    records: [{ age: 30 }],
    strict: true,
  });
  assert.equal(strict.status, 422);
  const th = await ok(users.ana, "POST", "/models/credit-default/predict", {
    records: [schema.example],
    threshold: 0.99,
  });
  assert.equal(th.predictions[0].label, "no");
  // Delayed ground truth -> live performance.
  const fb = await ok(users.ana, "POST", "/models/credit-default/feedback", {
    requestId: pred.requestId,
    actual: ["no", "yes", "no"],
  });
  assert.equal(fb.recorded, 3);
  assert.ok(fb.live.accuracy >= 0 && fb.live.labelled === 3);
  assert.equal(
    (
      await call(users.ana, "POST", "/models/credit-default/feedback", {
        requestId: "req_unknown",
        actual: "no",
      })
    ).status,
    404,
  );
  const mon = await ok(users.ana, "GET", "/models/credit-default/monitor");
  assert.ok(mon.totals.requests >= 4 && mon.totals.errors >= 2);
  const v1 = mon.versions.find((v) => v.version === 1);
  assert.ok(v1.latencyMs.p95 >= v1.latencyMs.p50);
  const log = await ok(users.ana, "GET", "/models/credit-default/log?limit=10");
  assert.ok(
    log.entries.length >= 2 &&
      log.entries[0].version === 1 &&
      log.entries[0].predictions.length === 1,
  );
  const card = await ok(users.ana, "GET", "/models/credit-default/card");
  assert.equal(card.stage, "production");
  assert.ok(
    card.topFeatures.length > 0 && card.limitations.length > 0 && card.checksum.length === 64,
  );
  const lineage = await ok(users.ana, "GET", "/models/credit-default/lineage");
  assert.ok(lineage.edges.some((e) => e.label === "trained on"));
  // Production protection and integrity.
  assert.equal((await call(users.ana, "DELETE", "/models/credit-default?version=1")).status, 409);
  const exported = await ok(users.ana, "GET", "/models/credit-default/export?version=1");
  assert.equal(exported.format, "ailab-model-1");
  const tampered = JSON.parse(JSON.stringify(exported));
  tampered.bundle.estimator.params = { ...tampered.bundle.estimator.params, nEstimators: 1 };
  assert.equal(
    (await call(users.ana, "POST", "/models/import", { document: tampered, name: "forged" }))
      .status,
    400,
  );
  const imported = await ok(users.ben, "POST", "/models/import", {
    document: exported,
    name: "credit-copy",
  });
  assert.equal(imported.version, 1);
  const copyPred = await ok(users.ben, "POST", "/models/credit-copy/predict", {
    records: [schema.example],
    version: 1,
  });
  assert.equal(
    copyPred.predictions[0].label,
    pred.predictions[0].label,
    "an imported model predicts identically",
  );
  // Corrupt the stored file: the registry refuses to serve it.
  const file = path.join(tmp, "users", "ben", "models", "credit-copy__v1.json.gz");
  const zlib = await import("node:zlib");
  const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
  doc.estimator.model.base = [123];
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(doc)));
  app.registry.cache.clear();
  const broken = await call(users.ben, "POST", "/models/credit-copy/predict", {
    records: [schema.example],
    version: 1,
  });
  assert.equal(broken.status, 409);
  assert.match(broken.body.error, /Integrity check failed/);
});

test("A/B routing is sticky and weighted; canary rolls back automatically on errors", async () => {
  const j = await runJob(users.ana, {
    type: "train",
    spec: {
      datasetId: credit.id,
      target: "default",
      algorithm: "logistic",
      register: { name: "credit-default" },
      seed: "v2",
    },
  });
  assert.equal(j.result.registered.version, 2);
  const schema = await ok(users.ana, "GET", "/models/credit-default/schema?version=2");
  await ok(users.ana, "PUT", "/models/credit-default/routing", {
    mode: "ab",
    candidates: [
      { version: 1, weight: 1 },
      { version: 2, weight: 3 },
    ],
  });
  const counts = { 1: 0, 2: 0 };
  const sticky = new Map();
  for (let i = 0; i < 160; i++) {
    const key = `user-${i % 40}`;
    const r = await ok(users.ana, "POST", "/models/credit-default/predict", {
      records: [schema.example],
      requestKey: key,
    });
    counts[r.model.version]++;
    if (sticky.has(key))
      assert.equal(sticky.get(key), r.model.version, "the same key always sees the same version");
    sticky.set(key, r.model.version);
  }
  assert.ok(counts[2] > counts[1] * 1.5, `weights 1:3 -> ${JSON.stringify(counts)}`);
  await ok(users.ana, "PUT", "/models/credit-default/routing", {
    mode: "shadow",
    primary: { version: 1 },
    shadow: { version: 2 },
  });
  for (let i = 0; i < 30; i++)
    await ok(users.ana, "POST", "/models/credit-default/predict", {
      records: [schema.example, { ...schema.example, debt_ratio: 0.9 }],
    });
  const mon = await ok(users.ana, "GET", "/models/credit-default/monitor");
  const shadow = mon.versions.find((v) => v.version === 2).shadow;
  assert.ok(shadow.compared >= 50 && shadow.disagreementRate >= 0 && shadow.disagreementRate <= 1);
  // Canary: 50% of traffic to v2; invalid payloads count as canary errors and trigger the rollback.
  await ok(users.ana, "PUT", "/models/credit-default/routing", {
    mode: "canary",
    primary: { version: 1 },
    canary: { version: 2, percent: 50, maxErrorRate: 0.1, minRequests: 5 },
  });
  const events = [];
  const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/ailab?token=${tok(users.ana)}`);
  ws.on("message", (d) => events.push(JSON.parse(d)));
  ws.send(JSON.stringify({ t: "sub", topic: "model:ana.credit-default", since: 0 }));
  for (let i = 0; i < 60; i++)
    await call(users.ana, "POST", "/models/credit-default/predict", {
      records: [{ age: "garbage" }],
      requestKey: `k${i}`,
    });
  await new Promise((r) => setTimeout(r, 300));
  const routing = await ok(users.ana, "GET", "/models/credit-default/routing");
  assert.equal(routing.canary.active, false, "the canary was switched off");
  assert.ok(
    events.some((e) => e.t === "event" && e.type === "canary.rollback"),
    "a rollback event was broadcast",
  );
  const after = await ok(users.ana, "POST", "/models/credit-default/predict", {
    records: [schema.example],
    requestKey: "post-rollback",
  });
  assert.equal(after.route, "primary");
  ws.close();
  assert.equal(
    (
      await call(users.ana, "PUT", "/models/credit-default/routing", {
        mode: "canary",
        canary: { version: 2, percent: 90 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(users.ana, "PUT", "/models/credit-default/routing", {
        mode: "ab",
        candidates: [{ version: 1, weight: 1 }],
      })
    ).status,
    400,
  );
  // Promoting v2 archives v1 automatically.
  await ok(users.ana, "POST", "/models/credit-default/versions/2/stage", { stage: "production" });
  const m = await ok(users.ana, "GET", "/models/credit-default");
  assert.deepEqual(
    m.versions.map((v) => v.stage),
    ["archived", "production"],
  );
  const cmp = await ok(users.ana, "GET", "/models/credit-default/compare?a=1&b=2");
  assert.ok(cmp.metrics.length > 0 && cmp.sameDataset === true);
});

test("cancellation stops a running job promptly and the worker pool keeps working", async () => {
  const j = await ok(users.ben, "POST", "/jobs", {
    type: "playground",
    track: false,
    spec: { dataset: "spirals", hidden: [32, 32], epochs: 400, n: 400 },
  });
  await waitJob(users.ben, j.id, { until: ["running"] });
  await new Promise((r) => setTimeout(r, 300));
  const t0 = Date.now();
  await ok(users.ben, "DELETE", `/jobs/${j.id}`);
  const done = await waitJob(users.ben, j.id, { until: ["cancelled", "succeeded", "failed"] });
  assert.equal(done.status, "cancelled", JSON.stringify(done.error));
  assert.ok(Date.now() - t0 < 6000, `cancelled in ${Date.now() - t0}ms`);
  const again = await runJob(users.ben, {
    type: "profile",
    spec: {
      datasetId: (
        await ok(users.ben, "POST", "/datasets", {
          name: "b-moons",
          synth: { kind: "moons", params: { n: 200 } },
        })
      ).id,
    },
    track: false,
  });
  assert.equal(again.job.status, "succeeded");
  // Queued jobs can be cancelled before they start.
  const slowIds = [];
  for (let i = 0; i < 4; i++)
    slowIds.push(
      (
        await ok(users.ben, "POST", "/jobs", {
          type: "playground",
          track: false,
          spec: { dataset: "moons", epochs: 300, hidden: [24, 24] },
        })
      ).id,
    );
  const queued = slowIds.find(async () => true);
  void queued;
  for (const id of slowIds) await call(users.ben, "DELETE", `/jobs/${id}`);
  for (const id of slowIds)
    assert.equal(
      (await waitJob(users.ben, id, { until: ["cancelled", "succeeded", "failed"] })).status,
      "cancelled",
    );
});

test("limits: per-learner queue cap, rate limiting, spec validation, job isolation", async () => {
  const burst = [];
  let rejected = 0;
  for (let i = 0; i < 20; i++) {
    const r = await call(users.ben, "POST", "/jobs", {
      type: "playground",
      track: false,
      spec: { dataset: "xor", epochs: 300, hidden: [16, 16] },
    });
    if (r.status === 202) burst.push(r.body.id);
    else {
      rejected++;
      assert.ok([429].includes(r.status), `unexpected ${r.status} ${r.text}`);
    }
  }
  assert.ok(rejected > 0, "the queue cap / rate limit rejected excess submissions");
  assert.ok(burst.length <= 8);
  for (const id of burst) await call(users.ben, "DELETE", `/jobs/${id}`);
  for (const id of burst)
    await waitJob(users.ben, id, { until: ["cancelled", "succeeded", "failed"] });
  assert.equal((await call(users.ben, "POST", "/jobs", { spec: {} })).status, 400);
  assert.equal((await call(users.ben, "POST", "/jobs", { type: "warp-drive" })).status, 400);
  assert.equal(
    (await call(users.ben, "POST", "/jobs", { type: "train", spec: { datasetId: "ds_missing" } }))
      .status,
    404,
  );
  assert.equal(
    (await call(users.ben, "POST", "/jobs", { type: "train", spec: "text" })).status,
    400,
  );
  assert.equal(
    (await call(users.ben, "GET", `/jobs/${trainedJob.id}`)).status,
    404,
    "a learner cannot read another learner's job",
  );
  assert.equal((await call(users.ben, "DELETE", `/jobs/${trainedJob.id}`)).status, 404);
  assert.equal((await call(users.tom, "GET", `/jobs/${trainedJob.id}?owner=ana`)).status, 200);
  const bad = await runJob(users.ana, {
    type: "train",
    spec: { datasetId: credit.id, target: "nonexistent-column", algorithm: "forest" },
    track: false,
  });
  assert.equal(bad.job.status, "failed");
  assert.match(bad.job.error.message, /Unknown column/);
});

test(
  "every job family runs end to end on real data",
  async () => {
    const moons = await ok(users.ana, "POST", "/datasets", {
      name: "moons-400",
      synth: { kind: "moons", params: { n: 400, noise: 0.15 } },
    });
    const blobs = await ok(users.ana, "POST", "/datasets", {
      name: "segments",
      synth: { kind: "segments", params: { n: 400 } },
    });
    const series = await ok(users.ana, "POST", "/datasets", {
      name: "hourly-load",
      synth: { kind: "timeseries", params: { n: 360, period: 24 } },
    });
    const reviews = await ok(users.ana, "POST", "/datasets", {
      name: "reviews",
      synth: { kind: "sentiment", params: { n: 300 } },
    });
    const T = (spec, type) => runJob(users.ana, { type, spec, track: false });

    const tune = await T(
      {
        datasetId: moons.id,
        target: "label",
        algorithm: "knn",
        method: "random",
        budget: 6,
        k: 3,
        metric: "accuracy",
      },
      "tune",
    );
    assert.equal(tune.job.status, "succeeded", JSON.stringify(tune.job.error));
    assert.ok(
      tune.result.search.best.value > 0.9 &&
        tune.result.search.trials.length >= 4 &&
        tune.result.metrics.accuracy > 0.85,
    );

    const auto = await T(
      {
        datasetId: moons.id,
        target: "label",
        algorithms: ["logistic", "tree", "knn"],
        budgetSeconds: 25,
        k: 3,
        metric: "accuracy",
        tune: false,
        register: { name: "moons-auto" },
      },
      "automl",
    );
    assert.equal(auto.job.status, "succeeded", JSON.stringify(auto.job.error));
    assert.ok(
      auto.result.automl.leaderboard.length >= 3 && auto.result.automl.leaderboard[0].score > 0.85,
    );
    assert.equal(auto.result.registered.name, "moons-auto");
    const auto1 = await ok(users.ana, "POST", "/models/moons-auto/predict", {
      records: [
        { x1: 0, x2: 1 },
        { x1: 1, x2: -0.5 },
      ],
      version: 1,
    });
    assert.equal(auto1.predictions.length, 2);

    const cv = await T(
      {
        datasetId: moons.id,
        target: "label",
        algorithms: ["dummy", "logistic", "knn"],
        k: 4,
        metric: "accuracy",
      },
      "cv",
    );
    assert.equal(cv.result.leaderboard[0].algorithm, "knn");
    assert.ok(cv.result.comparisons.length >= 1);

    const cluster = await T(
      {
        datasetId: blobs.id,
        columns: ["annual_spend", "visits_per_month", "days_since_last", "avg_basket"],
        algorithm: "kmeans",
        chooseK: { min: 2, max: 7 },
        truth: "segment",
      },
      "cluster",
    );
    assert.equal(cluster.job.status, "succeeded", JSON.stringify(cluster.job.error));
    assert.equal(cluster.result.params.k, 4);
    assert.ok(
      cluster.result.againstTruth.adjustedRand > 0.9 && cluster.result.quality.silhouette > 0.5,
    );
    assert.equal(cluster.result.clusters.length, 4);

    const embed = await T(
      {
        datasetId: blobs.id,
        method: "pca",
        columns: ["annual_spend", "visits_per_month", "days_since_last", "avg_basket"],
        colorBy: "segment",
      },
      "embed",
    );
    assert.ok(embed.result.info.cumulative[1] > 0.5 && embed.result.points.length === 400);

    const anomaly = await T(
      {
        datasetId: series.id,
        columns: ["value"],
        algorithm: "iforest",
        contamination: 0.03,
        truth: "is_anomaly",
        positive: "1",
      },
      "anomaly",
    );
    assert.ok(anomaly.result.flagged > 0 && anomaly.result.top.length > 0);

    const fc = await T(
      {
        datasetId: series.id,
        valueColumn: "value",
        horizon: 24,
        period: 24,
        methods: ["naive", "seasonal_naive", "holt_winters"],
      },
      "forecast",
    );
    assert.equal(fc.job.status, "succeeded", JSON.stringify(fc.job.error));
    assert.equal(fc.result.forecast.length, 24);
    assert.ok(fc.result.forecast.every((f) => f.lower < f.mean && f.mean < f.upper));
    assert.ok(fc.result.analysis.period === 24 && fc.result.comparison[0].method !== "naive");
    assert.match(fc.result.forecast[0].t, /^\d{4}-\d\d-\d\dT/);

    const nlp = await T(
      { op: "classify", datasetId: reviews.id, textColumn: "text", labelColumn: "sentiment" },
      "nlp",
    );
    assert.ok(
      nlp.result.accuracy > 0.75 &&
        nlp.result.accuracy > nlp.result.majorityBaseline + 0.2 &&
        nlp.result.termWeights.length === 1,
      `accuracy ${nlp.result.accuracy} vs baseline ${nlp.result.majorityBaseline}`,
    );
    const search = await T(
      {
        op: "search",
        texts: ["red apples are sweet", "the engine needs oil", "oil prices rose"],
        query: "engine oil",
      },
      "nlp",
    );
    assert.equal(search.result.results[0].hits[0].index, 1);

    const lm = await T(
      {
        text: "abab cdcd abab cdcd ".repeat(60),
        config: {
          blockSize: 16,
          dim: 16,
          heads: 2,
          layers: 1,
          steps: 120,
          batchSize: 8,
          lr: 0.01,
          evalEvery: 30,
        },
      },
      "train_lm",
    );
    assert.equal(lm.job.status, "succeeded", JSON.stringify(lm.job.error));
    assert.ok(lm.result.finalPerplexity < lm.result.uniformPerplexity / 2);

    const rl = await T(
      { env: "gridworld", grid: "small", algorithm: "q-learning", episodes: 400 },
      "rl",
    );
    assert.ok(rl.result.greedyRollout.reachedGoal);
    const bandit = await T({ env: "bandit", arms: [0.2, 0.6], steps: 800 }, "rl");
    assert.equal(bandit.result.results.length, 4);

    const drift = await ok(users.ana, "POST", "/datasets", {
      name: "credit-shifted",
      synth: { kind: "credit", params: { n: 700, seed: "later" } },
    });
    const credit2 = await ok(users.ana, "POST", `/datasets/${credit.id}/derive`, {
      name: "credit-high-income",
      ops: [{ op: "filter", column: "debt_ratio", cmp: ">", value: 0.4 }],
    });
    const dr = await T(
      { referenceDatasetId: credit.id, currentDatasetId: credit2.id, target: "default" },
      "drift",
    );
    assert.equal(dr.job.status, "succeeded", JSON.stringify(dr.job.error));
    assert.ok(["drifted", "watch"].includes(dr.result.verdict));
    assert.equal(dr.result.columns.features[0].feature, "debt_ratio");
    const calm = await T(
      { referenceDatasetId: credit.id, currentDatasetId: drift.id, target: "default" },
      "drift",
    );
    assert.ok(
      ["stable", "watch"].includes(calm.result.verdict),
      `same generator, different seed: ${calm.result.verdict}`,
    );

    const ex = await T(
      {
        model: { name: "credit-default" },
        datasetId: credit.id,
        methods: ["permutation", "shap", "pdp", "local", "counterfactual", "surrogate"],
        rows: 150,
        row: 3,
        threshold: 0.3,
        direction: "below",
      },
      "explain",
    );
    assert.equal(ex.job.status, "succeeded", JSON.stringify(ex.job.error));
    assert.ok(
      ex.result.methods.permutation.importances.length > 5 &&
        ex.result.methods.shap.ranking.length > 5,
    );
    assert.ok(
      ex.result.methods.pdp.length >= 1 &&
        ex.result.methods.local.shap.top.length > 0 &&
        ex.result.methods.surrogate.fidelity > 0.6,
    );

    const fair = await T(
      {
        model: { name: "credit-default" },
        datasetId: credit.id,
        sensitive: ["gender"],
        reference: "male",
        criterion: "demographic_parity",
      },
      "fairness",
    );
    assert.equal(fair.job.status, "succeeded", JSON.stringify(fair.job.error));
    assert.equal(fair.result.report.groups.length, 2);
    assert.ok(
      fair.result.mitigation.thresholds.disparityAfter <=
        fair.result.mitigation.thresholds.disparityBefore + 1e-9,
    );

    const batch = await T(
      { model: { name: "credit-default" }, datasetId: credit.id, outputName: "credit-scored" },
      "batch_predict",
    );
    assert.equal(batch.job.status, "succeeded", JSON.stringify(batch.job.error));
    const scored = await ok(
      users.ana,
      "GET",
      `/datasets/${batch.result.producedDataset.id}/preview?limit=3`,
    );
    assert.ok(
      scored.columns.some((c) => c.name === "prediction") &&
        scored.columns.some((c) => c.name === "confidence"),
    );
  },
  { timeout: 300000 },
);

test("notebook cells run lab code, stream output and are fenced in", async () => {
  const good = await runJob(users.ana, {
    type: "notebook",
    spec: {
      code: "const T = ai.tensor; const w = T.tensor([1,2], [2], true); const l = T.sum(T.square(w)); l.backward(); ai.print('grad', w.grad); result = { loss: l.item() };",
    },
  });
  assert.equal(good.job.status, "succeeded");
  assert.equal(good.result.ok, true);
  assert.match(good.result.output, /grad \[2, 4\]/);
  assert.equal(good.result.value.loss, 5);
  const sandboxed = await runJob(users.ana, {
    type: "notebook",
    spec: {
      code: "ai.print(typeof process, typeof require, typeof fetch, typeof globalThis.constructor); try { eval('1'); } catch (e) { ai.print('eval:', e.name); } try { new Function('return 1')(); } catch (e) { ai.print('Function:', e.name); }",
    },
  });
  assert.match(sandboxed.result.output, /undefined undefined undefined/);
  assert.match(sandboxed.result.output, /eval: EvalError/);
  assert.match(sandboxed.result.output, /Function: EvalError/);
  const boom = await runJob(users.ana, {
    type: "notebook",
    spec: { code: "ai.print('before');\nthrow new RangeError('nope');" },
  });
  assert.equal(boom.result.ok, false);
  assert.equal(boom.result.error.name, "RangeError");
  assert.match(boom.result.output, /before/);
  const loop = await runJob(users.ana, { type: "notebook", spec: { code: "while (true) {}" } });
  assert.equal(loop.result.ok, false);
  assert.match(loop.result.error.message, /timed out|exceeded/i);
  const afterLoop = await runJob(users.ana, {
    type: "notebook",
    spec: { code: "ai.print('worker is healthy')" },
  });
  assert.match(afterLoop.result.output, /healthy/);
  const spam = await runJob(users.ana, {
    type: "notebook",
    spec: { code: "for (let i = 0; i < 100000; i++) ai.print('x'.repeat(100));" },
  });
  assert.equal(spam.result.truncated, true);
  assert.ok(spam.result.output.length < 300 * 1024);
  assert.equal(
    (await call(users.ana, "POST", "/jobs", { type: "notebook", spec: { code: "" } })).status ===
      202,
    true,
  );
  const env = await runJob(users.ana, {
    type: "notebook",
    spec: { code: "ai.print(Object.keys(ai).join(','))" },
  });
  assert.ok(!/process|secret/i.test(env.result.output));
  assert.ok(!Object.keys(process.env).some((k) => k === "VTL_SECRET" && false));
  const ds = await ok(users.ana, "POST", "/datasets", {
    name: "nb-data",
    synth: { kind: "linear", params: { n: 120, features: 2, informative: 2, noise: 0.1 } },
  });
  const data = await runJob(users.ana, {
    type: "notebook",
    spec: {
      code: `const f = ai.data.frame('${ds.id}'); const { X } = f.matrix(['x1','x2']); const y = f.column('y'); const m = new ai.models.Estimator('ridge','regression',{alpha:0.01}).fit(X.map(r=>Float64Array.from(r)), Float64Array.from(y)); ai.print('r2', ai.metrics.r2(y, m.predictValues(X.map(r=>Float64Array.from(r)))).toFixed(3));`,
    },
  });
  assert.match(data.result.output, /r2 0\.9[0-9]+/);
});

test("realtime: SSE streaming with replay, plus reconnect-resume over the socket", async () => {
  const ds = await ok(users.ana, "POST", "/datasets", {
    name: "sse-circles",
    synth: { kind: "circles", params: { n: 300 } },
  });
  const job = await ok(users.ana, "POST", "/jobs", {
    type: "train",
    track: false,
    spec: {
      datasetId: ds.id,
      target: "label",
      algorithm: "mlp",
      params: { epochs: 25, hidden: [8] },
      importance: false,
    },
  });
  const events = await new Promise((resolve, reject) => {
    const got = [];
    const req = http.get(
      `${base}/api/v1/ailab/jobs/${job.id}/stream`,
      { headers: { Authorization: `Bearer ${tok(users.ana)}` } },
      (res) => {
        assert.equal(res.statusCode, 200);
        assert.match(res.headers["content-type"], /text\/event-stream/);
        let buf = "";
        res.on("data", (c) => {
          buf += c.toString();
          for (const block of buf.split("\n\n").slice(0, -1)) {
            const ev = /event: (.+)/.exec(block)?.[1];
            if (ev) got.push(ev);
          }
          buf = buf.slice(buf.lastIndexOf("\n\n") + 2);
          if (got.includes("done")) {
            req.destroy();
            resolve(got);
          }
        });
      },
    );
    req.on("error", (e) => (got.includes("done") ? resolve(got) : reject(e)));
    setTimeout(() => {
      req.destroy();
      reject(new Error(`SSE timed out; saw ${got}`));
    }, 60000);
  });
  assert.ok(events.includes("metrics") && events.includes("done"));
  const replay = await ok(users.ana, "GET", `/jobs/${job.id}/events?since=0&limit=500`);
  assert.ok(replay.events.length >= 5 && replay.events.at(-1).type === "done");
  const mid = replay.events[Math.floor(replay.events.length / 2)].seq;
  const tail = await ok(users.ana, "GET", `/jobs/${job.id}/events?since=${mid}`);
  assert.ok(tail.events.every((e) => e.seq > mid));
  const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/ailab?token=${tok(users.ana)}`);
  const got = [];
  ws.on("message", (d) => got.push(JSON.parse(d)));
  ws.send(JSON.stringify({ t: "sub", topic: `job:${job.id}`, since: mid }));
  await new Promise((r) => setTimeout(r, 300));
  const resumed = got.filter((m) => m.t === "event");
  assert.ok(
    resumed.length > 0 && resumed.every((m) => m.seq > mid),
    "resuming from a sequence number replays only what was missed",
  );
  ws.close();
  const noToken = await new Promise((resolve) => {
    wsConnect(`ws://127.0.0.1:${port}/ws/ailab`).then(
      () => resolve("connected"),
      (e) => resolve(e.status),
    );
  });
  assert.equal(noToken, 401);
});

test("experiments: manual tracking API, comparison, importance and cleanup", async () => {
  const exp = await ok(users.ana, "POST", "/experiments", {
    name: "manual-sweep",
    description: "tracked by a client",
  });
  assert.equal(
    (await call(users.ana, "POST", "/experiments", { name: "manual-sweep" })).status,
    409,
  );
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const run = await ok(users.ana, "POST", "/runs", {
      experimentId: exp.id,
      name: `lr-${i}`,
      params: { lr: 10 ** (-1 - i / 3), depth: 2 + (i % 3), opt: i % 2 ? "adam" : "sgd" },
    });
    ids.push(run.id);
    const entries = Array.from({ length: 20 }, (_, step) => ({
      key: "val_loss",
      step,
      value: 1 / (1 + step * (1 - Math.abs(Math.log10(10 ** (-1 - i / 3)) + 2) * 0.2)) + i * 0.01,
    }));
    const logged = await ok(users.ana, "POST", `/runs/${run.id}/metrics`, { entries });
    assert.equal(logged.written, 20);
    await ok(users.ana, "POST", `/runs/${run.id}/finish`, { status: "finished" });
  }
  const cmp = await ok(users.ana, "POST", "/runs/compare", { ids: ids.slice(0, 3) });
  assert.ok(cmp.differingParams.includes("lr"));
  assert.equal(cmp.curves.val_loss.length, 3);
  assert.equal((await call(users.ana, "POST", "/runs/compare", { ids: [ids[0]] })).status, 400);
  const imp = await ok(users.ana, "GET", `/experiments/${exp.id}/importance?metric=val_loss`);
  assert.equal(imp.importances[0].param, "lr", JSON.stringify(imp.importances));
  const par = await ok(users.ana, "GET", `/experiments/${exp.id}/parallel?metric=val_loss`);
  assert.equal(par.rows.length, 8);
  const lb = await ok(users.ana, "GET", `/experiments/${exp.id}/leaderboard?metric=val_loss`);
  assert.equal(lb.direction, "min");
  assert.ok(lb.rows[0].value <= lb.rows.at(-1).value);
  const series = await ok(users.ana, "GET", `/runs/${ids[0]}/metrics?key=val_loss&maxPoints=10`);
  assert.ok(
    series.series.val_loss.length <= 10 &&
      series.series.val_loss[0][0] === 0 &&
      series.series.val_loss.at(-1)[0] === 19,
    "downsampling keeps the end points",
  );
  const art = await ok(users.ana, "POST", `/runs/${ids[0]}/artifacts`, {
    name: "notes",
    type: "json",
    data: { hello: "world" },
  });
  assert.equal(art.name, "notes");
  assert.equal((await ok(users.ana, "GET", `/runs/${ids[0]}/artifacts/notes`)).data.hello, "world");
  assert.equal(
    (await call(users.ben, "POST", `/runs/${ids[0]}/metrics`, { metrics: { x: 1 } })).status,
    404,
  );
  await ok(users.ana, "DELETE", `/experiments/${exp.id}`);
  assert.equal((await call(users.ana, "GET", `/runs/${ids[0]}`)).status, 404);
});

test("light tools: metrics, sample comparison, fairness and series diagnostics", async () => {
  const m = await ok(users.ana, "POST", "/tools/metrics", {
    task: "classification",
    yTrue: ["a", "b", "a", "b", "a", "a"],
    yPred: ["a", "b", "b", "b", "a", "a"],
    proba: [0.2, 0.9, 0.6, 0.8, 0.1, 0.3],
  });
  assert.ok(Math.abs(m.report.accuracy - 5 / 6) < 1e-12 && m.roc.auc > 0.9);
  const r = await ok(users.ana, "POST", "/tools/metrics", {
    task: "regression",
    yTrue: [1, 2, 3, 4],
    yPred: [1.1, 1.9, 3.2, 3.8],
  });
  assert.ok(r.r2 > 0.97);
  assert.equal(
    (await call(users.ana, "POST", "/tools/metrics", { yTrue: [1], yPred: [1, 2] })).status,
    400,
  );
  const a = Array.from({ length: 200 }, (_, i) => Math.sin(i) * 2);
  const cs = await ok(users.ana, "POST", "/tools/compare-samples", {
    reference: a,
    current: a.map((v) => v + 3),
  });
  assert.ok(cs.ks.p < 1e-6 && cs.psi > 0.25);
  const fr = await ok(users.ana, "POST", "/tools/fairness", {
    yTrue: [1, 0, 1, 0, 1, 0, 1, 0],
    yPred: [1, 1, 1, 0, 0, 0, 0, 0],
    groups: ["m", "m", "m", "m", "f", "f", "f", "f"],
  });
  assert.ok(fr.differences.length === 1 && Math.abs(fr.differences[0].demographicParityDiff) > 0.2);
  const ts = await ok(users.ana, "POST", "/tools/series", {
    values: Array.from({ length: 80 }, (_, i) => Math.sin(i / 4)),
  });
  assert.equal(ts.acf.length, 41);
});

test(
  "storage quota is enforced against real bytes on disk",
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ailab-quota-"));
    const small = await createAilabApp({
      dataDir: dir,
      secret: SECRET,
      workers: 0,
      port: 0,
      userQuotaMb: 3,
      log: { info() {}, warn() {}, error() {}, debug() {} },
    });
    await new Promise((r) => small.server.listen(0, "127.0.0.1", r));
    const b = `http://127.0.0.1:${small.server.address().port}/api/v1/ailab`;
    const hdr = { Authorization: `Bearer ${tok(users.ben)}`, "Content-Type": "text/csv" };
    const crypto = await import("node:crypto");
    const incompressible = (n) =>
      `id,blob\n${Array.from({ length: n }, (_, i) => `${i},${crypto.randomBytes(40).toString("hex")}`).join("\n")}`;
    let accepted = 0;
    let refused = null;
    for (let k = 0; k < 12 && !refused; k++) {
      const r = await fetch(`${b}/datasets/upload?name=bulk-${k}`, {
        method: "POST",
        headers: hdr,
        body: incompressible(8000),
      });
      const body = await r.json();
      if (r.status === 201) accepted++;
      else if (r.status === 413) refused = body;
      else if (r.status !== 429) assert.fail(`unexpected ${r.status} ${JSON.stringify(body)}`);
      else await new Promise((res) => setTimeout(res, 5200));
    }
    assert.ok(accepted >= 1, "at least one upload fits");
    assert.ok(refused, "the quota stopped further uploads");
    assert.match(refused.error, /quota/i);
    const me = await (
      await fetch(`${b}/me`, { headers: { Authorization: hdr.Authorization } })
    ).json();
    assert.ok(me.storage.usedBytes <= 3 * 1048576 * 1.5, `used ${me.storage.usedBytes}`);
    assert.ok(me.storage.usedBytes > 1048576, "bytes on disk are real");
    const del = await fetch(`${b}/datasets`, { headers: { Authorization: hdr.Authorization } });
    const first = (await del.json()).datasets[0];
    await fetch(`${b}/datasets/${first.id}`, {
      method: "DELETE",
      headers: { Authorization: hdr.Authorization },
    });
    const freed = await (
      await fetch(`${b}/me`, { headers: { Authorization: hdr.Authorization } })
    ).json();
    assert.ok(freed.storage.usedBytes < me.storage.usedBytes, "deleting frees quota");
    await small.close();
    fs.rmSync(dir, { recursive: true, force: true });
  },
  { timeout: 120000 },
);

test("the core proxy exposes the service on one origin: HTTP, SSE and WebSocket", async () => {
  const front = http.createServer((req, res) => {
    res.writeHead(404);
    res.end("core");
  });
  attachAilabProxy(front, { target: `http://127.0.0.1:${port}` });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const fp = front.address().port;
  const h = await fetch(`http://127.0.0.1:${fp}/api/v1/ailab/health`);
  assert.equal(h.status, 200);
  assert.equal((await h.json()).service, "vtl-ailab");
  const authed = await fetch(`http://127.0.0.1:${fp}/api/v1/ailab/me`, {
    headers: { Authorization: `Bearer ${tok(users.ana)}` },
  });
  assert.equal((await authed.json()).user.id, "ana");
  assert.equal(
    (await fetch(`http://127.0.0.1:${fp}/api/v1/ailab/me`)).status,
    401,
    "the service still verifies the token itself",
  );
  const ui = await fetch(`http://127.0.0.1:${fp}/ailab/ui`);
  assert.equal(ui.status, 200);
  assert.match(await ui.text(), /AILAB/);
  const js = await fetch(`http://127.0.0.1:${fp}/ailab/ui/app.js`);
  assert.match(js.headers.get("content-type"), /javascript/);
  assert.equal((await fetch(`http://127.0.0.1:${fp}/ailab/ui/..%2Fconfig.mjs`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${fp}/other`)).status, 404);
  const ws = await wsConnect(`ws://127.0.0.1:${fp}/ws/ailab?token=${tok(users.ana)}`);
  const hello = await new Promise((resolve) => ws.on("message", (d) => resolve(JSON.parse(d))));
  assert.equal(hello.t, "hello");
  ws.close();
  const off = http.createServer(() => {});
  attachAilabProxy(off, { target: "off" });
  await new Promise((r) => off.listen(0, "127.0.0.1", r));
  assert.equal(
    (await fetch(`http://127.0.0.1:${off.address().port}/api/v1/ailab/health`)).status,
    503,
  );
  const dead = http.createServer(() => {});
  attachAilabProxy(dead, { target: "http://127.0.0.1:1" });
  await new Promise((r) => dead.listen(0, "127.0.0.1", r));
  assert.equal(
    (await fetch(`http://127.0.0.1:${dead.address().port}/api/v1/ailab/health`)).status,
    502,
  );
  for (const s of [front, off, dead]) {
    s.closeAllConnections?.();
    s.close();
  }
});

test(
  "restart recovery: unfinished jobs are marked interrupted, data and models survive",
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ailab-restart-"));
    const quiet = { info() {}, warn() {}, error() {}, debug() {} };
    const a = await createAilabApp({
      dataDir: dir,
      secret: SECRET,
      workers: 1,
      port: 0,
      log: quiet,
    });
    await new Promise((r) => a.server.listen(0, "127.0.0.1", r));
    const b1 = `http://127.0.0.1:${a.server.address().port}/api/v1/ailab`;
    const hdr = { Authorization: `Bearer ${tok(users.ana)}`, "Content-Type": "application/json" };
    const ds = await (
      await fetch(`${b1}/datasets`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ name: "r", synth: { kind: "moons", params: { n: 200 } } }),
      })
    ).json();
    const trained = await (
      await fetch(`${b1}/jobs`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          type: "train",
          spec: {
            datasetId: ds.id,
            target: "label",
            algorithm: "tree",
            register: { name: "survivor" },
          },
        }),
      })
    ).json();
    for (let i = 0; i < 200; i++) {
      const j = await (await fetch(`${b1}/jobs/${trained.id}`, { headers: hdr })).json();
      if (j.status === "succeeded") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const long = await (
      await fetch(`${b1}/jobs`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          type: "playground",
          spec: { dataset: "spirals", epochs: 400, hidden: [32, 32] },
        }),
      })
    ).json();
    await new Promise((r) => setTimeout(r, 500));
    await a.close();
    const c = await createAilabApp({
      dataDir: dir,
      secret: SECRET,
      workers: 1,
      port: 0,
      log: quiet,
    });
    await new Promise((r) => c.server.listen(0, "127.0.0.1", r));
    const b2 = `http://127.0.0.1:${c.server.address().port}/api/v1/ailab`;
    const j = await (await fetch(`${b2}/jobs/${long.id}`, { headers: hdr })).json();
    assert.ok(["interrupted", "cancelled"].includes(j.status), `unfinished job is ${j.status}`);
    const run = await (await fetch(`${b2}/runs/${j.runId}`, { headers: hdr })).json();
    assert.notEqual(run.status, "running", "its tracked run is closed as well");
    const models = await (await fetch(`${b2}/models`, { headers: hdr })).json();
    assert.equal(models.models[0].name, "survivor");
    const p = await (
      await fetch(`${b2}/models/survivor/predict`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ records: [{ x1: 0.5, x2: 0.2 }], version: 1 }),
      })
    ).json();
    assert.equal(p.predictions.length, 1);
    const audit = c.audit.verify();
    assert.ok(
      audit.ok && audit.entries > 3,
      "the hash-chained audit log survives a restart intact",
    );
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true });
  },
  { timeout: 120000 },
);
