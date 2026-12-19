import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { reg, mkStore } from "./helpers.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
import { signRequest } from "../core/portal.mjs";
void signRequest;
const mk = () => {
  const st = mkStore();
  return { st, c: makeCtx(st, reg, { id: "system", name: "system", role: "admin" }) };
};
const run = async (id, over, c) => reg.get(id).run(coerce(reg.get(id), over || {}), c);
const sub = (
  st,
  learner,
  task,
  content,
  at = new Date().toISOString(),
  sha = "sha" + Math.abs([...content].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7)),
) =>
  st.scope(`ws:${learner}`).put(`svc:EVL-004:${task}`, { versions: [{ v: 1, sha, content, at }] });
const long = (w) => "network subnet " + Array.from({ length: 60 }, (_, k) => w + k).join(" ");
test("AUT-104 outbox dispatcher: dry-run prepares only PENDING messages and leaves them PENDING", async () => {
  const { c } = mk();
  c.shared.put("outbox:msg:M1", { id: "M1", status: "PENDING", payload: { a: 1 }, signature: "x" });
  c.shared.put("outbox:msg:M2", { id: "M2", status: "SENT", payload: {}, signature: "x" });
  const r = await run("AUT-104", {}, c);
  assert.equal(r.mode, "DRY-RUN");
  assert.equal(r.pending, 1);
  assert.equal(r.messages[0].id, "M1");
  assert.match(r.messages[0].status, /DRY-RUN/);
  assert.equal(c.shared.get("outbox:msg:M1").status, "PENDING");
});
test("AUT-104 unreachable portal keeps the message PENDING and counts an attempt (at-least-once)", async () => {
  const { c } = mk();
  c.shared.put("outbox:msg:M1", { id: "M1", status: "PENDING", payload: {}, signature: "x" });
  const r = await run("AUT-104", { portalUrl: "http://127.0.0.1:9", timeoutMs: 500 }, c);
  assert.equal(r.failed, 1);
  assert.equal(r.sent, 0);
  assert.equal(c.shared.get("outbox:msg:M1").status, "PENDING");
  assert.equal(c.shared.get("outbox:msg:M1").attempts, 1);
});
test("AUT-105 provisioning: create, idempotent re-run, deactivate removed, reactivate returning", async () => {
  const { c, st } = mk();
  const roster = [
    { id: "a1", name: "A", role: "student", cohort: "C1" },
    { id: "b2", role: "student" },
  ];
  const r1 = await run("AUT-105", { roster }, c);
  assert.deepEqual(r1.created, ["a1", "b2"]);
  assert.equal(st.scope("ws:a1").get("profile").cohort, "C1");
  assert.equal(st.scope("ws:b2").get("profile").cohort, "UNASSIGNED");
  assert.deepEqual((await run("AUT-105", { roster }, c)).created, []);
  const r3 = await run("AUT-105", { roster: [roster[0]] }, c);
  assert.deepEqual(r3.deactivated, ["b2"]);
  assert.equal(r3.totalActive, 1);
  const r4 = await run("AUT-105", { roster }, c);
  assert.deepEqual(r4.reactivated, ["b2"]);
  await assert.rejects(run("AUT-105", { roster: [{ id: "bad id!" }] }, c), /invalid user id/);
});
test("AUT-106 reminders: staged once per learner, submitted learners skipped, overdue stage", async () => {
  const { c, st } = mk();
  sub(st, "done", "T1", "x");
  st.scope("ws:late").put("profile", {});
  const soon = new Date(Date.now() + 1.5 * 864e5).toISOString(),
    past = new Date(Date.now() - 864e5).toISOString();
  const input = {
    deadlines: [
      { taskId: "T1", due: soon },
      { taskId: "T2", due: past },
    ],
    learners: ["done", "late"],
  };
  const r = await run("AUT-106", input, c);
  const q = r.queued.map((x) => `${x.learner}:${x.taskId}:${x.stage}`).sort();
  assert.deepEqual(q, ["done:T2:overdue", "late:T1:T-2", "late:T2:overdue"]);
  assert.equal(r.alreadySubmittedSkipped, 1);
  assert.deepEqual((await run("AUT-106", input, c)).queued, []);
});
test("AUT-108 plagiarism screening: copied pair flagged once, independent pair not", async () => {
  const { c, st } = mk();
  sub(st, "p", "T", long("alpha"));
  sub(st, "q", "T", long("alpha") + " extra");
  sub(st, "r", "T", Array.from({ length: 60 }, (_, k) => "zeta" + k * 7).join(" "));
  const a = await run("AUT-108", {}, c);
  assert.equal(a.pairsCompared, 3);
  assert.equal(a.flags.length, 1);
  assert.deepEqual(a.flags[0].learners.sort(), ["p", "q"]);
  assert.equal(a.flags[0].newFlag, true);
  assert.ok(a.flags[0].containmentPct > 90);
  assert.equal((await run("AUT-108", {}, c)).flags[0].newFlag, false);
});
test("AUT-109 auto-feedback: one point per failed check, band text, once per graded version", async () => {
  const { c, st } = mk();
  sub(st, "s1", "T", "too short todo");
  await run("AUT-102", {}, c);
  const r = await run("AUT-109", {}, c);
  assert.equal(r.feedbackCreated, 1);
  const fb = st.scope("ws:s1").get("feedback")[0];
  assert.match(fb.summary, /Substantial work needed|Getting there/);
  assert.ok(fb.points.some((p) => /too short/.test(p)));
  assert.ok(fb.points.some((p) => /placeholder text "todo"/.test(p)));
  assert.ok(fb.points.some((p) => /never mentions "network"/.test(p)));
  assert.equal((await run("AUT-109", {}, c)).feedbackCreated, 0);
});
test("AUT-102 grades a stored submission once per version with score = passed/total", async () => {
  const { c, st } = mk();
  sub(st, "s2", "T", long("w"));
  const r = await run("AUT-102", {}, c);
  assert.equal(r.newlyGraded, 1);
  assert.equal(r.results[0].score, 100);
  assert.equal((await run("AUT-102", {}, c)).newlyGraded, 0);
});
test("AUT-110 at-risk: no submissions + overdue reminders + low grade add up and flag", async () => {
  const { c, st } = mk();
  st.scope("ws:ghost").put("profile", {});
  c.shared.put("reminder:ghost:T:overdue", {
    stage: "overdue",
    queuedAt: new Date().toISOString(),
  });
  const r = await run("AUT-110", {}, c);
  const g = r.learners.find((x) => x.learner === "ghost");
  assert.equal(g.riskScore, 45);
  assert.equal(g.atRisk, true);
  assert.deepEqual(g.reasons, ["no submissions yet", "1 overdue task reminders"]);
  sub(st, "ok", "T", long("w"));
  await run("AUT-102", {}, c);
  assert.equal((await run("AUT-110", {}, c)).learners.find((x) => x.learner === "ok").riskScore, 0);
});
test("AUT-111 retention: dry-run deletes nothing; live run removes only expired records and keeps learner evidence", async () => {
  const { c, st } = mk();
  const old = new Date(Date.now() - 200 * 864e5).toISOString(),
    fresh = new Date().toISOString();
  c.shared.put("reminder:a:T:T-7", { queuedAt: old });
  c.shared.put("reminder:b:T:T-7", { queuedAt: fresh });
  sub(st, "a", "T", "evidence");
  const d = await run("AUT-111", { dryRun: "yes" }, c);
  assert.equal(d.wouldRemoveOrRemoved.reminders, 1);
  assert.ok(c.shared.get("reminder:a:T:T-7"));
  const l = await run("AUT-111", { dryRun: "no" }, c);
  assert.equal(l.total, 1);
  assert.equal(c.shared.get("reminder:a:T:T-7"), undefined);
  assert.ok(c.shared.get("reminder:b:T:T-7"));
  assert.ok(st.scope("ws:a").get("svc:EVL-004:T"));
  await assert.rejects(run("AUT-111", { retentionDays: { reminders: 0 } }, c), /must be >= 1/);
});
test("AUT-112 watchdog: fresh store is OK/never-run; a failing job makes it CRITICAL", async () => {
  const { c } = mk();
  const a = await run("AUT-112", {}, c);
  assert.ok(a.jobs.every((j) => j.status === "never run yet"));
  assert.equal(a.status, "OK");
  assert.equal(a.auditChain.ok, true);
  c.sys.put("job:AUT-102", {
    runs: 5,
    failures: 4,
    lastError: "boom",
    lastRunAt: new Date().toISOString(),
  });
  const b = await run("AUT-112", {}, c);
  assert.equal(b.status, "CRITICAL");
  assert.match(b.jobs.find((j) => j.job === "AUT-102").status, /FAILING x4: boom/);
});
test("AUT-113 backup: manifest verifies, corruption is detected, restore refuses a damaged snapshot, prune keeps newest", async () => {
  const { c, st } = mk();
  st.scope("ws:z").put("k", { v: 1 });
  st.flush?.();
  const b = await run("AUT-113", { action: "backup" }, c);
  assert.ok(b.files >= 1);
  assert.equal((await run("AUT-113", { action: "verify" }, c)).intact, true);
  const dir = path.join(st.dir, "_backups", b.created),
    victim = fs.readdirSync(dir).find((x) => x.endsWith(".json") && x !== "manifest.json");
  fs.appendFileSync(path.join(dir, victim), " ");
  const v = await run("AUT-113", { action: "verify" }, c);
  assert.equal(v.intact, false);
  assert.match(v.problems[0].problem, /hash mismatch/);
  await assert.rejects(
    run("AUT-113", { action: "restore", confirmRestore: "yes" }, c),
    /damaged snapshot/,
  );
  fs.mkdirSync(path.join(st.dir, "_backups", "snap-0000-old"));
  fs.writeFileSync(path.join(st.dir, "_backups", "snap-0000-old", "manifest.json"), '{"files":[]}');
  const p = await run("AUT-113", { action: "prune", keep: 1 }, c);
  assert.equal(p.kept, 1);
  assert.deepEqual(p.deleted, ["snap-0000-old"]);
});
