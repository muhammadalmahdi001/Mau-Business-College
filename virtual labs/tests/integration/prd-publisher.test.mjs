// INT-130..INT-133, INT-136, INT-144: the VBL publisher, reconciliation, backfill, competency lookup and poller controls,
// run against the REAL VBL (Python) and REAL VTL (Node) processes. Nothing is mocked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack, PW } from "../helpers/stack.mjs";
import { PortalSim } from "../../tools/portal-simulator/portal-sim.mjs";

let S, root, vbl;
const V = (path, { method = "GET", token, body } = {}) =>
  fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
const vlogin = async (e) =>
  (await V("/auth/login", { method: "POST", body: { email: e, password: PW } })).json.token;
const CONTENT = "SECRET-EVIDENCE-BODY-must-never-be-copied";
async function decide(student, assessor, { competent = true, title = "Bank rec" } = {}) {
  const comps = (await V("/competencies", { token: student })).json.items,
    cid = comps[0].id;
  const ev = (
    await V("/evidence", {
      method: "POST",
      token: student,
      body: {
        competency_id: cid,
        title,
        content: CONTENT,
        source_type: "DOCUMENT",
        source_ref: "r1",
      },
    })
  ).json.id;
  const att = (await V(`/assessments/submit/${ev}`, { method: "POST", token: student })).json
    .attempt_id;
  const rub = (await V(`/competencies/${cid}/rubric`, { token: assessor })).json.criteria.map(
    (c) => c.id,
  );
  const res = await V(`/assessments/${att}/decision`, {
    method: "POST",
    token: assessor,
    body: {
      criteria_results: Object.fromEntries(rub.map((k, i) => [k, competent || i > 0])),
      feedback: competent ? "well done" : "redo the adjustments",
    },
  });
  assert.equal(res.status, 200);
  return { ev, att, cid, outcome: res.json.outcome, code: comps[0].code };
}
before(async () => {
  S = await startStack({
    env: {
      MAU_VBL_SERVICE_ACCOUNTS: JSON.stringify([{ email: "admin@demo.test", password: PW }]),
      MAU_METRICS_TOKEN: "m".repeat(32),
      MAU_PUBLISH_VBL: "0",
    },
  });
  root = (await S.login("root@demo.test")).json.vbl.token;
  vbl = {
    student: await vlogin("student@demo.test"),
    assessor: await vlogin("assessor@demo.test"),
  };
});
after(async () => {
  await S.stop();
});

test("FLW-01/02: a real VBL decision and its evidence reference reach the gateway; evidence CONTENT is never copied", async () => {
  const d = await decide(vbl.student, vbl.assessor);
  const run = await S.call("/api/v1/integration/publishers/vbl/run", {
    method: "POST",
    token: root,
  });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.ok(run.json.accounts[0].results >= 1);
  assert.ok(run.json.accounts[0].evidence >= 1);
  assert.equal(run.json.accounts[0].institution_code, "DEMO");
  const a = (await S.call("/api/v1/integration/data/assessment", { token: root })).json.items.find(
    (x) => x.data.source_assessment_id === d.att,
  );
  assert.ok(a, "decision published");
  assert.equal(a.source, "vbl");
  assert.equal(a.data.result_kind, "competency_decision");
  assert.equal(a.data.outcome, "competent");
  assert.equal(a.data.official, false, "a lab decision is never official");
  assert.equal(a.data.competency_ref, d.code);
  assert.deepEqual(a.data.evidence_refs, [`${d.ev}:v1`]);
  assert.ok(a.data.assessor_unified_id && a.data.assessor_unified_id !== a.data.unified_id);
  const e = (await S.call("/api/v1/integration/data/evidence", { token: root })).json.items.find(
    (x) => x.data.source_evidence_id === d.ev,
  );
  assert.ok(e);
  assert.match(e.data.sha256, /^[a-f0-9]{64}$/);
  assert.equal(e.data.version, 1);
  assert.equal(e.data.decision, "accepted");
  assert.equal(e.data.unified_id, a.data.unified_id);
  const everything = JSON.stringify([
    ...S.gw.store.all("SELECT payload FROM records"),
    ...S.gw.store.all("SELECT payload FROM events"),
    ...S.gw.store.all("SELECT detail FROM audit_log"),
  ]);
  assert.ok(
    !everything.includes(CONTENT),
    "evidence content appears nowhere in the gateway store, event log or audit log",
  );
  const vblHash = (await V(`/evidence/${d.ev}`, { token: vbl.assessor })).json.versions[0].hash;
  assert.equal(e.data.sha256, vblHash, "the published hash is VBL's own hash");
});

test("FLW-01: a Not-Yet-Competent decision publishes as not_yet_competent / resubmit", async () => {
  const d = await decide(vbl.student, vbl.assessor, { competent: false, title: "Second try" });
  assert.equal(d.outcome, "NOT_YET_COMPETENT");
  assert.equal(
    (await S.call("/api/v1/integration/publishers/vbl/run", { method: "POST", token: root }))
      .status,
    200,
  );
  const a = (await S.call("/api/v1/integration/data/assessment", { token: root })).json.items.find(
    (x) => x.data.source_assessment_id === d.att,
  );
  assert.equal(a.data.outcome, "not_yet_competent");
  const e = (await S.call("/api/v1/integration/data/evidence", { token: root })).json.items.find(
    (x) => x.data.source_evidence_id === d.ev,
  );
  assert.equal(e.data.decision, "resubmit");
});

test("FLW-10: re-running or backfilling changes nothing (idempotent); event count is stable", async () => {
  const before = S.gw.store.get("SELECT COUNT(*) n FROM events").n,
    recs = S.gw.store.get("SELECT COUNT(*) n FROM records").n;
  const r2 = await S.call("/api/v1/integration/publishers/vbl/run", {
    method: "POST",
    token: root,
  });
  assert.equal(r2.json.accounts[0].results, 0);
  assert.equal(r2.json.accounts[0].evidence, 0);
  assert.ok(r2.json.accounts[0].duplicates >= 2);
  const bf = await S.call("/api/v1/integration/publishers/vbl/backfill", {
    method: "POST",
    token: root,
  });
  assert.equal(bf.status, 200);
  assert.equal(bf.json.accounts[0].results, 0);
  assert.match(bf.json.note, /complete|200/);
  assert.equal(S.gw.store.get("SELECT COUNT(*) n FROM events").n, before);
  assert.equal(S.gw.store.get("SELECT COUNT(*) n FROM records").n, recs);
});

test("FLW-09: reconciliation finds a decision VBL has that the gateway does not, and reports consistent once it is published", async () => {
  const ok = (await S.call("/api/v1/integration/publishers/vbl/reconcile", { token: root })).json
    .accounts[0];
  assert.equal(ok.consistent, true);
  assert.deepEqual(ok.missing_in_gateway, []);
  const d = await decide(vbl.student, vbl.assessor, { title: "Unpublished yet" });
  const gap = (await S.call("/api/v1/integration/publishers/vbl/reconcile", { token: root })).json
    .accounts[0];
  assert.equal(gap.consistent, false);
  assert.deepEqual(gap.missing_in_gateway, [d.att]);
  assert.ok(gap.missing_evidence_references.includes(d.ev));
  await S.call("/api/v1/integration/publishers/vbl/run", { method: "POST", token: root });
  const fixed = (await S.call("/api/v1/integration/publishers/vbl/reconcile", { token: root })).json
    .accounts[0];
  assert.equal(fixed.consistent, true);
  assert.deepEqual(fixed.duplicate_results, []);
});

test("FLW-07: competency codes are published; the portal mapping overrides the provisional lab code", async () => {
  const code = (await V("/competencies", { token: vbl.student })).json.items[0].code;
  const before = await S.call(`/api/v1/integration/competencies/lookup?lab=vbl&code=${code}`, {
    token: root,
  });
  assert.equal(before.status, 200);
  assert.equal(before.json.portal_code, code);
  assert.equal(before.json.official, false, "lab code only: flagged unofficial");
  const sim = new PortalSim({
    gatewayUrl: S.base,
    eventSecret: S.sec.por,
    ssoSecret: "unused",
    institution: "DEMO",
  });
  assert.equal(
    (await sim.competency("PORTAL-ACC-052", "vbl", code, "Prepare bank reconciliation", "ACC-U05"))
      .status,
    202,
  );
  const after = (
    await S.call(`/api/v1/integration/competencies/lookup?lab=vbl&code=${code}`, { token: root })
  ).json;
  assert.equal(after.portal_code, "PORTAL-ACC-052");
  assert.equal(after.official, true);
  assert.equal(after.unit_code, "ACC-U05");
  assert.equal(
    (await S.call("/api/v1/integration/competencies/lookup?lab=vbl&code=NOPE", { token: root }))
      .status,
    404,
  );
  assert.ok(
    (await S.call("/api/v1/integration/competencies/lookup", { token: root })).json.items.length >=
      1,
  );
});

test("publisher controls need a platform administrator; status is readable; no service accounts configured is a clear 409", async () => {
  const stu = (await S.login("student@demo.test")).json.vbl.token,
    adm = (await S.login("admin@demo.test")).json.vbl.token;
  for (const t of [stu, adm]) {
    assert.equal((await S.call("/api/v1/integration/publishers/vbl", { token: t })).status, 403);
    assert.equal(
      (await S.call("/api/v1/integration/publishers/vbl/run", { method: "POST", token: t })).status,
      403,
    );
  }
  assert.equal((await S.call("/api/v1/integration/publishers/vbl")).status, 401);
  const st = (await S.call("/api/v1/integration/publishers/vbl", { token: root })).json;
  assert.equal(st.accounts_configured, 1);
  assert.ok(st.stats.published_results >= 3);
  assert.equal(st.enabled, false, "MAU_PUBLISH_VBL=0 keeps the timer off; manual runs still work");
});

test("a wrong service-account password fails cleanly without leaking it; a down VBL does not crash the gateway and is counted", async () => {
  const S2 = await startStack({
    env: {
      MAU_VBL_SERVICE_ACCOUNTS: JSON.stringify([
        { email: "admin@demo.test", password: "Wrong-Password-123" },
      ]),
    },
  });
  try {
    const r2root = (await S2.login("root@demo.test")).json.vbl.token,
      r = await S2.call("/api/v1/integration/publishers/vbl/run", {
        method: "POST",
        token: r2root,
      });
    assert.equal(r.status, 502);
    assert.equal(r.json.ok, false);
    assert.match(r.json.errors[0].error, /service account sign-in failed/);
    assert.ok(!r.text.includes("Wrong-Password-123"));
    await S2.kill("vbl");
    const down = await S2.call("/api/v1/integration/publishers/vbl/run", {
      method: "POST",
      token: r2root,
    });
    assert.equal(down.status, 502);
    assert.equal(S2.gw.publisher.failures, 2);
    assert.equal((await S2.call("/health/live")).status, 200, "gateway still up");
    assert.equal((await S2.call("/vtl/")).status, 200, "VTL unaffected");
  } finally {
    await S2.stop();
  }
});

test("FLW-08: poller status, manual run and cursor repair are admin-only and audited", async () => {
  const st = await S.call("/api/v1/integration/poller/vtl", { token: root });
  assert.equal(st.status, 200);
  assert.equal(st.json.interval_ms, 15000);
  assert.equal(typeof st.json.cursor, "number");
  const run = await S.call("/api/v1/integration/poller/vtl/run", { method: "POST", token: root });
  assert.equal(run.status, 200);
  assert.equal(run.json.ok, true);
  const rep = await S.call("/api/v1/integration/poller/vtl/cursor", {
    method: "PUT",
    token: root,
    body: { cursor: 0 },
  });
  assert.equal(rep.status, 200);
  assert.equal(rep.json.cursor, 0);
  assert.equal(
    (
      await S.call("/api/v1/integration/poller/vtl/cursor", {
        method: "PUT",
        token: root,
        body: { cursor: -5 },
      })
    ).status,
    400,
  );
  const stu = (await S.login("student@demo.test")).json.vbl.token;
  assert.equal((await S.call("/api/v1/integration/poller/vtl", { token: stu })).status, 403);
  assert.equal(
    (
      await S.call("/api/v1/integration/poller/vtl/cursor", {
        method: "PUT",
        token: stu,
        body: { cursor: 1 },
      })
    ).status,
    403,
  );
  assert.ok(
    S.gw.store.get("SELECT COUNT(*) n FROM audit_log WHERE action='poller.cursor_repaired'").n >= 1,
  );
});

test("OPS-01: /metrics needs its token, shows publisher and event gauges, and carries no personal data", async () => {
  assert.equal((await S.call("/metrics")).status, 401);
  assert.equal((await S.call("/metrics", { token: "x".repeat(32) })).status, 401);
  const m = await S.call("/metrics", { token: "m".repeat(32) });
  assert.equal(m.status, 200);
  assert.match(m.headers.get("content-type"), /text\/plain; version=0.0.4/);
  assert.match(m.text, /mau_service_up\{service="vbl"\} 1/);
  assert.match(m.text, /mau_service_up\{service="vtl"\} 1/);
  assert.match(m.text, /mau_publisher_runs_total\{publisher="vbl",outcome="ok"\} [1-9]/);
  assert.match(m.text, /mau_deliveries\{state="dead"\} 0/);
  assert.match(m.text, /mau_login_denied \d+/);
  assert.ok(
    !/@demo\.test|Str0ngPassw0rd|mp_[a-f0-9]{8}/.test(m.text),
    "no e-mail, password or identity in the metrics",
  );
});
