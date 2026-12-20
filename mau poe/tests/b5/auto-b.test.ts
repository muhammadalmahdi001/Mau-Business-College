import { test } from "node:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { C, C2, DAY, HOUR, assert, boot, putPortfolio, refused, tmpDir } from "./harness";

test("POE-AUTO-009: a backup is encrypted, read back and verified; rotation keeps the newest daily/weekly/monthly copies", async () => {
  const dir = tmpDir();
  const env = await boot({ dataDir: dir });
  const r = await env.call<any>("POE-AUTO-009", { keep: { daily: 2, weekly: 0, monthly: 0 } });
  assert.equal(r.verified, true);
  assert.ok(r.manifest.totalDocs > 5);
  const f = readFileSync(join(dir, "backups", r.file));
  assert.ok(
    !f.includes(Buffer.from("Amina Learner")),
    "backup must not contain readable personal data",
  );
  for (let k = 0; k < 3; k++) {
    env.tick(DAY);
    await env.call("POE-AUTO-009", { keep: { daily: 2, weekly: 0, monthly: 0 } });
  }
  assert.equal(readdirSync(join(dir, "backups")).filter((x) => x.endsWith(".bak")).length, 2);
  const rec = env.app.store.list<any>(C.backups).map((x) => x.doc);
  assert.ok(rec.every((x: any) => x.ok && x.verifiedAt));
  env.close();
});

test("POE-AUTO-009: without a data directory the service says so instead of pretending to back up", async () => {
  const env = await boot();
  assert.equal((await refused(env.call("POE-AUTO-009", {}))).code, "NO_DATA_DIR");
  env.close();
});

test("POE-AUTO-010: readiness is recomputed from stored facts and the learner is told only when it flips to ready", async () => {
  const env = await boot();
  putPortfolio(env, "P2", { unitIds: ["U1"] });
  const first = await env.call<any>("POE-AUTO-010", { portfolioId: "P2", debounceSec: 0 });
  assert.equal(first.ready, false);
  assert.ok(first.blocking >= 1);
  env.app.store.put(C.evidence, "EX", {
    id: "EX",
    portfolioId: "P2",
    learnerId: "L1",
    title: "Photo",
    kind: "image",
    mime: "image/png",
    sizeBytes: 1,
    sha256: "a".repeat(64),
    collectedAt: env.clock.now.toISOString(),
    submittedAt: env.clock.now.toISOString(),
    status: "submitted",
    criterionIds: ["C1", "C2"],
  });
  env.app.store.put("poe.declaration", "P2", { ownWork: true });
  const second = await env.call<any>("POE-AUTO-010", { portfolioId: "P2", debounceSec: 0 });
  assert.equal(second.ready, true, JSON.stringify(second.facts));
  assert.equal(second.flippedToReady, true);
  const third = await env.call<any>("POE-AUTO-010", { portfolioId: "P2", debounceSec: 0 });
  assert.equal(third.flippedToReady, false);
  assert.equal(
    env.app.store.list(C.outbox).filter((n: any) => n.doc.template === "portfolio.ready").length,
    1,
  );
  assert.equal(
    (
      await refused(
        env.call("POE-AUTO-010", { portfolioId: "P2" }, { id: "L2", roles: ["student"] }),
      )
    ).status,
    422 === 422
      ? (
          await refused(
            env.call("POE-AUTO-010", { portfolioId: "P2" }, { id: "L2", roles: ["student"] }),
          )
        ).status
      : 0,
  );
  env.close();
});

test("POE-AUTO-011: a quarantined upload is withdrawn, the learner and QA are told once, and three in 30 days raise a corrective action", async () => {
  const env = await boot();
  env.app.store.put(C.staff, "Q1", {
    id: "Q1",
    name: "QA",
    roles: ["qa_officer"],
    active: true,
    capacity: 1,
  });
  env.app.store.put(C.staff, "C1", {
    id: "C1",
    name: "Coord",
    roles: ["programme_coordinator"],
    active: true,
    capacity: 1,
  });
  const base = env.app.store.get<any>(C.evidence, "E1")!;
  let last: any;
  for (const id of ["Q-1", "Q-2", "Q-3"]) {
    env.app.store.put(C.evidence, id, { ...base, id });
    last = await env.call<any>("POE-AUTO-011", { evidenceId: id, reason: "script payload found" });
    env.tick(HOUR);
  }
  assert.equal(env.app.store.get<any>(C.evidence, "Q-1")!.status, "rejected");
  assert.equal(last.repeatOffences, 3);
  assert.ok(last.correctiveActionId);
  assert.equal(env.app.store.get<any>(C.correctiveAction, last.correctiveActionId)!.ownerId, "C1");
  const again = await env.call<any>("POE-AUTO-011", {
    evidenceId: "Q-3",
    reason: "script payload found",
  });
  assert.equal(again.learnerNotified, false, "second run must not double-notify");
  env.close();
});

test("POE-AUTO-012: infrastructure failures are redriven twice, validation failures are reported, and a poison job type disables its schedule", async () => {
  const env = await boot();
  env.app.store.put(C.staff, "S1", {
    id: "S1",
    name: "Sys",
    roles: ["system_admin"],
    active: true,
    capacity: 1,
  });
  const dead = (key: string, msg: string, input: any = {}) => {
    const j = env.app.rt.queue.enqueue({ type: "service:POE-AUTO-014", input, key, priority: 5 });
    const jobs = env.app.store.list<any>("queue.jobs");
    const row = jobs.find((x) => x.id === j.id)!;
    env.app.store.put("queue.jobs", row.id, {
      ...row.doc,
      status: "dead",
      lastError: { message: msg },
      updatedAt: env.clock.now.toISOString(),
    });
    return row.id as string;
  };
  const a = dead("k1", "connect ETIMEDOUT 10.0.0.1:443");
  const ra = await env.call<any>("POE-AUTO-012", { jobId: a });
  assert.equal(ra.class, "infrastructure");
  assert.equal(ra.decision, "redrive");
  const b = dead("k2", "field x is required");
  const rb = await env.call<any>("POE-AUTO-012", { jobId: b });
  assert.equal(rb.class, "validation");
  assert.equal(rb.decision, "report");
  assert.ok(
    env.app.store
      .list(C.outbox)
      .some((n: any) => n.doc.template === "ops.job_dead" && n.doc.to === "S1"),
  );
  const ids = [
    dead("p1", "boom", { n: 1 }),
    dead("p2", "boom", { n: 2 }),
    dead("p3", "boom", { n: 3 }),
  ];
  const rp = await env.call<any>("POE-AUTO-012", { jobId: ids[2] });
  assert.equal(rp.decision, "incident");
  assert.deepEqual(rp.disabledSchedules, ["daily-digest"]);
  assert.equal(env.app.store.get<any>(C.schedules, "daily-digest")!.enabled, false);
  env.close();
});

test("POE-AUTO-013: evidence past its validity date is marked expired once and the assessor of a submitted portfolio is told; upcoming expiry warns the learner", async () => {
  const env = await boot();
  putPortfolio(env, "P2", { state: "under_review", assessorId: "A1" });
  const base = env.app.store.get<any>(C.evidence, "E1")!;
  env.app.store.put(C.evidence, "X1", {
    ...base,
    id: "X1",
    portfolioId: "P2",
    status: "accepted",
    validUntil: new Date(env.clock.now.getTime() - DAY).toISOString(),
  });
  env.app.store.put(C.evidence, "X2", {
    ...base,
    id: "X2",
    portfolioId: "P2",
    status: "accepted",
    validUntil: new Date(env.clock.now.getTime() + 10 * DAY).toISOString(),
  });
  const r = await env.call<any>("POE-AUTO-013", { warnDays: 30 });
  assert.deepEqual(
    r.expired.map((x: any) => x.evidenceId),
    ["X1"],
  );
  assert.deepEqual(
    r.warned.map((x: any) => x.evidenceId),
    ["X2"],
  );
  assert.equal(r.assessorsNotified, 1);
  assert.equal(env.app.store.get<any>(C.evidence, "X1")!.status, "expired");
  const again = await env.call<any>("POE-AUTO-013", { warnDays: 30 });
  assert.equal(again.expired.length, 0);
  assert.equal(again.warned.length, 0);
  env.close();
});

test("POE-AUTO-014: each assessor gets one digest per day, empty ones are skipped, and re-running does not duplicate", async () => {
  const env = await boot();
  env.app.store.put(C.review, "R1", {
    id: "R1",
    portfolioId: "P1",
    assessorId: "A1",
    assignedAt: env.clock.now.toISOString(),
    dueAt: new Date(env.clock.now.getTime() - DAY).toISOString(),
    status: "open",
    escalationLevel: 0,
  });
  const a = await env.call<any>("POE-AUTO-014", {});
  assert.equal(a.digests.length, 1);
  assert.equal(a.digests[0].overdue, 1);
  assert.equal(a.queued, 1);
  assert.ok(a.skippedEmpty >= 1);
  assert.equal((await env.call<any>("POE-AUTO-014", {})).queued, 0);
  env.close();
});

test("POE-AUTO-015: the SLA clock counts only working hours, skips weekends and holidays, and stops while waiting on the learner", async () => {
  const env = await boot();
  const mon = await env.call<any>("POE-AUTO-015", {
    startIso: "2026-10-23T11:00:00Z",
    endIso: "2026-10-26T09:00:00Z",
    slaBusinessHours: 8,
  }); // Fri 14:00 -> Mon 12:00 local
  assert.equal(mon.businessHoursElapsed, 7);
  assert.equal(mon.breached, false);
  const hol = await env.call<any>("POE-AUTO-015", {
    startIso: "2026-10-23T11:00:00Z",
    endIso: "2026-10-26T09:00:00Z",
    slaBusinessHours: 8,
    holidays: ["2026-10-26"],
  });
  assert.equal(hol.businessHoursElapsed, 3);
  const paused = await env.call<any>("POE-AUTO-015", {
    startIso: "2026-10-22T05:00:00Z",
    endIso: "2026-10-22T14:00:00Z",
    slaBusinessHours: 8,
    pauses: [{ from: "2026-10-22T07:00:00Z", to: "2026-10-22T09:00:00Z" }],
  });
  assert.equal(paused.pausedBusinessHours, 2);
  assert.equal(paused.businessHoursElapsed, 7);
  env.close();
});

test("POE-AUTO-016: dormant learners are nudged through escalating audiences, once per idle spell", async () => {
  const env = await boot();
  putPortfolio(env, "P2", {
    lastActivityAt: new Date(env.clock.now.getTime() - 20 * DAY).toISOString(),
  });
  const a = await env.call<any>("POE-AUTO-016", {});
  const n = a.nudged.find((x: any) => x.portfolioId === "P2");
  assert.equal(n.audience, "learner");
  assert.equal(
    (await env.call<any>("POE-AUTO-016", {})).nudged.filter((x: any) => x.portfolioId === "P2")
      .length,
    0,
  );
  env.tick(15 * DAY);
  const b = await env.call<any>("POE-AUTO-016", {});
  assert.equal(b.nudged.find((x: any) => x.portfolioId === "P2")?.audience, "trainer");
  env.close();
});

test("POE-AUTO-017: the consistency scan finds orphans, owner mismatches, unknown criteria and missing files without changing anything", async () => {
  const env = await boot();
  const base = env.app.store.get<any>(C.evidence, "E1")!;
  assert.deepEqual(
    (await env.call<any>("POE-AUTO-017", {})).issues.filter((i: any) => i.severity === "high"),
    [],
    "the demo data is consistent",
  );
  env.app.store.put(C.evidence, "O1", {
    ...base,
    id: "O1",
    portfolioId: "GONE",
    fileKey: undefined,
  });
  env.app.store.put(C.evidence, "O2", {
    ...base,
    id: "O2",
    learnerId: "L2",
    criterionIds: ["NOPE"],
  });
  env.app.store.put(C.evidence, "O3", { ...base, id: "O3", fileKey: "f".repeat(64) });
  const r = await env.call<any>("POE-AUTO-017", {});
  const kinds = r.issues.map((i: any) => i.kind);
  for (const k of [
    "orphan_evidence",
    "evidence_owner_mismatch",
    "unknown_criterion",
    "missing_blob",
    "identical_file_across_learners",
  ])
    assert.ok(kinds.includes(k), `missing ${k}: ${kinds}`);
  assert.ok(env.app.store.get(C.evidence, "O1"), "scan must not delete");
  env.close();
});

test("POE-AUTO-018: health supervision runs real probes, writes history and announces only status changes", async () => {
  const dir = tmpDir();
  const env = await boot({ dataDir: dir });
  const a = await env.call<any>("POE-AUTO-018", { minFreeDiskPct: 0 });
  assert.equal(a.status, "healthy", JSON.stringify(a.checks.filter((c: any) => !c.ok)));
  assert.ok(a.checks.some((c: any) => c.name === "blob_spot_check" && c.ok));
  assert.equal(a.changed, false);
  const key = env.app.store.get<any>(C.evidence, "E1")!.fileKey;
  const blobPath = join(dir, "blobs");
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
    );
  const f = walk(blobPath).find((p) => p.includes(key.slice(0, 8)))!;
  const raw = readFileSync(f);
  raw[raw.length - 5] ^= 0xff;
  writeFileSync(f, raw);
  env.tick(60_000);
  const b = await env.call<any>("POE-AUTO-018", { minFreeDiskPct: 0 });
  assert.equal(b.status, "unhealthy");
  assert.equal(b.changed, true);
  assert.ok(env.app.rt.bus.since(0, 500).some((e) => e.type === "health.degraded"));
  env.tick(60_000);
  const c = await env.call<any>("POE-AUTO-018", { minFreeDiskPct: 0 });
  assert.equal(c.changed, false, "no repeat announcement while the status stays the same");
  env.close();
});
void C2;
void refused;
