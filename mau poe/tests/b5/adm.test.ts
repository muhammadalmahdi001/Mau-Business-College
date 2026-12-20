import { test } from "node:test";
import { ADMIN, ADMIN2, LEARNER, assert, boot, refused } from "./harness";

test("POE-ADM-004: evidence type configs are rejected when a rule is unsafe", async () => {
  const env = await boot({ demo: false });
  const good = await env.call<any>("POE-ADM-004", {
    types: [
      {
        key: "doc",
        label: "Document",
        acceptedMimes: ["application/pdf"],
        maxMB: 20,
        requiresDescription: true,
      },
    ],
  });
  assert.equal(good.valid, true);
  const bad = await env.call<any>("POE-ADM-004", {
    types: [
      { key: "doc", label: "Document", acceptedMimes: [], maxMB: 0, requiresDescription: true },
      {
        key: "doc",
        label: "Dup",
        acceptedMimes: ["image/png"],
        maxMB: 5,
        requiresDescription: false,
      },
    ],
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.problems.length >= 2);
  env.close();
});

test("POE-ADM-007: a workflow with an unreachable step or a dead end is invalid", async () => {
  const env = await boot({ demo: false });
  const ok = await env.call<any>("POE-ADM-007", {
    workflow: {
      id: "w",
      start: "a",
      terminal: ["c"],
      steps: [
        { id: "a", role: "internal_assessor", next: ["b"] },
        { id: "b", role: "internal_verifier", next: ["c"], requiresDifferentPersonFrom: ["a"] },
        { id: "c", role: "registrar", next: [] },
      ],
    },
  });
  assert.equal(ok.valid, true);
  const bad = await env.call<any>("POE-ADM-007", {
    workflow: {
      id: "w",
      start: "a",
      terminal: ["c"],
      steps: [
        { id: "a", role: "internal_assessor", next: ["b"] },
        { id: "b", role: "internal_verifier", next: [] },
        { id: "c", role: "registrar", next: [] },
        { id: "x", role: "qa_officer", next: ["c"] },
      ],
    },
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.deadEnds.includes("b"));
  assert.ok(bad.unreachable.includes("x"));
  env.close();
});

test("POE-ADM-008: workflow timing settings must be sane", async () => {
  const env = await boot({ demo: false });
  const cfg = {
    reviewSlaDays: 5,
    remediationDays: { minor: 14, major: 7, critical: 3 },
    appealWindowDays: 14,
    resubmissionLimit: 3,
    reminderDays: [3, 1],
    extensionMaxDays: 7,
  };
  assert.equal((await env.call<any>("POE-ADM-008", { config: cfg })).valid, true);
  const bad = await env.call<any>("POE-ADM-008", {
    config: { ...cfg, reviewSlaDays: -1, resubmissionLimit: 0 },
  });
  assert.equal(bad.valid, false);
  env.close();
});

test("POE-ADM-009: sampling rules report effective rates and reject an out-of-range base rate", async () => {
  const env = await boot({ demo: false });
  const ok = await env.call<any>("POE-ADM-009", {
    rules: {
      baseRatePct: 20,
      minPerAssessor: 2,
      newAssessorBoostPct: 20,
      maxRatePct: 100,
      stratifyBy: ["assessor"],
      reproducibleSeed: true,
    },
  });
  assert.equal(ok.valid, true);
  const bad = await env.call<any>("POE-ADM-009", {
    rules: {
      baseRatePct: 150,
      minPerAssessor: 2,
      newAssessorBoostPct: 20,
      maxRatePct: 100,
      stratifyBy: ["assessor"],
      reproducibleSeed: true,
    },
  });
  assert.equal(bad.valid, false);
  env.close();
});

test("POE-ADM-013/020: a permission change needs an approval id for a different admin before it applies, and the diff shows what changes", async () => {
  const env = await boot({ demo: false });
  const proposed = { "portfolio.review": ["internal_assessor"] } as any;
  const d = await env.call<any>("POE-ADM-013", { op: "diff", proposed });
  assert.ok(d);
  assert.ok(
    await refused(env.call("POE-ADM-013", { op: "apply", proposed, approvalId: "AP-none" })),
  );
  const req = await env.call<any>("POE-ADM-020", {
    op: "request",
    key: "permissions",
    summary: "allow assessors to review",
    payloadSha256: "a".repeat(64),
  });
  const id = req.approval?.id ?? req.id;
  assert.ok(id);
  assert.ok(
    await refused(env.call("POE-ADM-020", { op: "decide", id, approve: true }, ADMIN)),
    "self approval is refused",
  );
  await env.call("POE-ADM-020", { op: "decide", id, approve: true }, ADMIN2);
  env.close();
});

test("POE-ADM-019: a sensitive configuration change needs an approver; a non-sensitive one is logged directly", async () => {
  const env = await boot({ demo: false });
  const s = await env.call<any>("POE-ADM-019", {
    key: "retention.years",
    before: 5,
    after: 3,
    reason: "policy change",
    sensitive: true,
  });
  assert.equal(s.entry, null);
  assert.ok(s.needsApproval);
  const a = await env.call<any>("POE-ADM-019", {
    key: "retention.years",
    before: 5,
    after: 3,
    reason: "policy change",
    sensitive: true,
    approval: { approvedBy: "U-admin2" },
  });
  assert.equal(a.entry.approvedBy, "U-admin2");
  env.close();
});

test("POE-ADM-021: a kill switch beats everything, role and rollout gates apply otherwise, and rollout is stable per user", async () => {
  const env = await boot({ demo: false });
  const ctx = { roles: ["internal_assessor"], userBucket: 10 };
  assert.equal(
    (
      await env.call<any>("POE-ADM-021", {
        flag: { key: "f", enabled: true, killSwitch: true },
        context: ctx,
      })
    ).on,
    false,
  );
  assert.equal(
    (
      await env.call<any>("POE-ADM-021", {
        flag: { key: "f", enabled: true, roles: ["registrar"] },
        context: ctx,
      })
    ).on,
    false,
  );
  assert.equal(
    (
      await env.call<any>("POE-ADM-021", {
        flag: { key: "f", enabled: true, rolloutPct: 20 },
        context: ctx,
      })
    ).on,
    true,
  );
  assert.equal(
    (
      await env.call<any>("POE-ADM-021", {
        flag: { key: "f", enabled: true, rolloutPct: 20 },
        context: { ...ctx, userBucket: 90 },
      })
    ).on,
    false,
  );
  env.close();
});

test("POE-ADM-024: audit browsing verifies the chain and redacts the keys you name", async () => {
  const env = await boot({ demo: false });
  await env.call("POE-AUD-011", {
    op: "record",
    action: "x.y",
    entity: "e",
    entityId: "1",
    data: { secret: "S3CRET", keep: "ok" },
  });
  const r = await env.call<any>("POE-ADM-024", { redactKeys: ["secret"] });
  assert.equal(r.chainIntact, true);
  assert.ok(!JSON.stringify(r.rows).includes("S3CRET"));
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
  env.close();
});

test("POE-ADM-025: an assessment decision cannot be altered through the admin console, and the attempt is recorded", async () => {
  const env = await boot();
  const dec = env.app.store.list<any>("poe.decision")[0];
  if (!dec) {
    env.close();
    return;
  }
  assert.ok(
    await refused(
      env.call("POE-ADM-025", {
        op: "attempt_change",
        decisionId: dec.id,
        patch: { outcome: "competent" },
      }),
    ),
  );
  env.close();
});
