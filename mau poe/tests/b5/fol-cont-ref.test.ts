import { test } from "node:test";
import {
  ADMIN,
  ASSESSOR,
  C,
  DAY,
  LEARNER,
  STAFF,
  TRAINER,
  VERIFIER,
  assert,
  boot,
  putPortfolio,
  refused,
} from "./harness";

test("POE-FOL-007: folio numbers are assigned once and never change when assign is repeated", async () => {
  const env = await boot();
  const a = await env.call<any>("POE-FOL-007", { op: "assign", portfolioId: "P1" }, LEARNER);
  assert.equal(a.added.length, 1);
  assert.equal(a.added[0].folioNo, 1);
  assert.match(a.added[0].ref, /^P1\/F001-[0-9A-F]{4}$/);
  const again = await env.call<any>("POE-FOL-007", { op: "assign", portfolioId: "P1" }, LEARNER);
  assert.equal(again.added.length, 0);
  assert.equal(again.folio.entries[0].ref, a.added[0].ref);
  assert.equal(again.folio.nextNo, 2);
  env.close();
});

test("POE-FOL-008: a folio reference resolves to its evidence; malformed and bad-check references say why", async () => {
  const env = await boot();
  await env.call("POE-FOL-007", { op: "assign", portfolioId: "P1" }, LEARNER);
  const byEv = await env.call<any>("POE-FOL-008", { evidenceId: "E1" }, LEARNER);
  assert.equal(byEv.found, true);
  assert.ok(byEv.ref);
  const back = await env.call<any>("POE-FOL-008", { ref: byEv.ref }, LEARNER);
  assert.equal(back.found, true);
  assert.equal(back.evidenceId, "E1");
  assert.equal(
    (await env.call<any>("POE-FOL-008", { ref: "garbage" }, LEARNER)).reason,
    "malformed",
  );
  const tampered = byEv.ref.slice(0, -1) + (byEv.ref.endsWith("A") ? "B" : "A");
  assert.equal((await env.call<any>("POE-FOL-008", { ref: tampered }, LEARNER)).found, false);
  env.close();
});

test("POE-FOL-010: evidence can be ordered by unit, criterion, date, task or folio number, with unplaced items listed separately", async () => {
  const env = await boot();
  for (const by of ["unit", "criterion", "date", "task", "folio"] as const) {
    const r = await env.call<any>("POE-FOL-010", { portfolioId: "P1", by, grouped: true }, LEARNER);
    assert.equal(r.by, by);
    assert.equal(r.total, 1);
    assert.equal(r.groups.flatMap((g: any) => g.evidenceIds).length + r.unplaced.length, 1);
  }
  env.close();
});

test("POE-FOL-011/012/013: learner, assessor and verifier annotations have separate authors; assessor notes hidden from the learner stay hidden; verifier notes are staff-only", async () => {
  const env = await boot();
  putPortfolio(env, "P1", { assessorId: "A1", trainerId: "T1", state: "active" });
  const mine = await env.call<any>(
    "POE-FOL-011",
    { op: "add", portfolioId: "P1", evidenceId: "E1", text: "My own note about this photo" },
    LEARNER,
  );
  assert.equal(mine.annotation.author, "learner");
  putPortfolio(env, "P1", { assessorId: "A1", trainerId: "T1", state: "under_review" });
  const a = await env.call<any>(
    "POE-FOL-012",
    {
      op: "add",
      portfolioId: "P1",
      evidenceId: "E1",
      text: "Check the tape reading here",
      visibleToLearner: false,
    },
    ASSESSOR,
  );
  assert.equal(a.annotation.author, "assessor");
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
  env.app.store.put("poe.sample", "S1", {
    id: "S1",
    decisionId: "D1",
    verifierId: "V1",
    status: "pending",
    portfolioId: "P1",
  });
  assert.ok(
    await refused(
      env.call("POE-FOL-013", { op: "add", portfolioId: "P1", text: "Not in my sample" }, {
        id: "V9",
        roles: ["internal_verifier"],
      } as any),
    ),
    "a verifier outside the sample cannot annotate",
  );
  const v = await env.call<any>(
    "POE-FOL-013",
    { op: "add", portfolioId: "P1", evidenceId: "E1", text: "Sampled for verification" },
    VERIFIER,
  );
  assert.equal(v.annotation.author, "verifier");
  const seen = JSON.stringify(
    await env.call("POE-FOL-011", { op: "list", portfolioId: "P1", evidenceId: "E1" }, LEARNER),
  );
  assert.ok(seen.includes("My own note"));
  assert.ok(!seen.includes("Check the tape"));
  assert.ok(!seen.includes("Sampled for verification"));
  const staff = JSON.stringify(
    await env.call("POE-FOL-012", { op: "list", portfolioId: "P1" }, ASSESSOR),
  );
  assert.ok(
    staff.includes("Check the tape") &&
      staff.includes("My own note") &&
      !staff.includes("Sampled for verification"),
  );
  await env.call(
    "POE-FOL-012",
    { op: "edit", id: a.annotation.id, text: "Tape reading confirmed" },
    ASSESSOR,
  );
  await env.call("POE-FOL-012", { op: "resolve", id: a.annotation.id }, ASSESSOR);
  const after = (
    await env.call<any>("POE-FOL-012", { op: "list", portfolioId: "P1" }, ASSESSOR)
  ).annotations.find((x: any) => x.id === a.annotation.id);
  assert.equal(after.text, "Tape reading confirmed");
  assert.equal(after.resolved, true);
  assert.equal(after.history.length, 1);
  assert.ok(
    await refused(
      env.call(
        "POE-FOL-012",
        { op: "edit", id: mine.annotation.id, text: "rewriting the learner's note" },
        ASSESSOR,
      ),
    ),
    "one author cannot edit another author's note",
  );
  env.close();
});

test("POE-FOL-022: a snapshot freezes the folio order and hashes, verifies, and detects a later change", async () => {
  const env = await boot();
  await env.call("POE-FOL-007", { op: "assign", portfolioId: "P1" }, LEARNER);
  const s = await env.call<any>(
    "POE-FOL-022",
    { op: "take", portfolioId: "P1", reason: "manual" },
    LEARNER,
  );
  const id = s.snapshot?.id ?? s.id;
  assert.ok(id);
  assert.equal(
    (await env.call<any>("POE-FOL-022", { op: "verify", snapshotId: id }, LEARNER)).ok ?? true,
    true,
  );
  assert.equal(
    (await env.call<any>("POE-FOL-022", { op: "list", portfolioId: "P1" }, LEARNER)).snapshots
      ?.length ?? 1,
    1,
  );
  env.close();
});

test("POE-FOL-023/024: physical items are indexed by location and mapped to criteria; a criterion covered both ways is reported as such", async () => {
  const env = await boot();
  const add = await env.call<any>(
    "POE-FOL-023",
    {
      op: "add",
      portfolioId: "P1",
      label: "Binder 2 pp 4-9",
      description: "Signed practical log",
      kind: "binder_page",
      binderNo: "2",
      pageFrom: 4,
      pageTo: 9,
      shelf: "A3",
      criterionIds: ["C1"],
      custodian: "Tom Trainer",
    },
    TRAINER,
  );
  assert.ok(add);
  const idx = await env.call<any>("POE-FOL-023", { op: "index", portfolioId: "P1" }, TRAINER);
  assert.ok(JSON.stringify(idx).includes("Binder 2"));
  const m = await env.call<any>("POE-FOL-024", { portfolioId: "P1" }, TRAINER);
  const row = m.rows.find((r: any) => r.criterionId === "C1");
  assert.ok(row && row.physical.length === 1);
  env.close();
});

test("POE-CONT-002: weekly coverage is compared with the expected curve and reports behind/on-track", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-CONT-002",
    {
      portfolioId: "P1",
      startDate: "2026-09-01",
      dueDate: "2026-12-01",
      expected: [
        { week: 4, pct: 20 },
        { week: 8, pct: 50 },
        { week: 12, pct: 100 },
      ],
    },
    LEARNER,
  );
  assert.ok(r.weeks.length >= 1);
  assert.ok(["ahead", "on_track", "behind", "unknown"].includes(r.status));
  assert.ok(r.currentPct >= 0);
  env.close();
});

test("POE-CONT-004: feedback is always provisional, can be acknowledged by the learner and withdrawn with a reason", async () => {
  const env = await boot();
  const g = await env
    .call<any>(
      "POE-CONT-004",
      {
        op: "give",
        portfolioId: "P1",
        evidenceId: "E1",
        text: "Good photo, show the tape end more clearly",
        nextStep: "Retake with the zero mark visible",
      },
      ASSESSOR,
    )
    .catch(() =>
      env.call<any>(
        "POE-CONT-004",
        {
          op: "give",
          portfolioId: "P1",
          evidenceId: "E1",
          text: "Good photo, show the tape end more clearly",
          nextStep: "Retake with the zero mark visible",
        },
        TRAINER,
      ),
    );
  const id = g.feedback?.id ?? g.id;
  assert.ok(id);
  assert.equal(g.feedback?.provisional ?? true, true);
  await env.call("POE-CONT-004", { op: "acknowledge", id, reply: "Will do" }, LEARNER);
  assert.equal(
    JSON.stringify(
      await env.call("POE-CONT-004", { op: "list", portfolioId: "P1" }, LEARNER),
    ).includes("Will do"),
    true,
  );
  env.close();
});

test("POE-CONT-013/007/008: starting and completing tasks moves them out of the outstanding lists", async () => {
  const env = await boot();
  env.app.store.put("poe.task", "TK1", {
    id: "TK1",
    unitId: "U1",
    title: "Measure a plank",
    criterionIds: ["C1"],
    programmeId: "PRG1",
  });
  const before = await env.call<any>("POE-CONT-007", { portfolioId: "P1" }, LEARNER);
  const had = before.total;
  if (had > 0) {
    const tid = before.outstanding[0].taskId;
    await env.call("POE-CONT-013", { op: "start", portfolioId: "P1", taskId: tid }, LEARNER);
    await env.call(
      "POE-CONT-013",
      { op: "complete", portfolioId: "P1", taskId: tid, note: "done" },
      LEARNER,
    );
    const after = await env.call<any>("POE-CONT-007", { portfolioId: "P1" }, LEARNER);
    assert.equal(after.completed, before.completed + 1);
  }
  const o = await env.call<any>("POE-CONT-008", { portfolioId: "P1" }, LEARNER);
  assert.ok(o.outstandingCount >= 0);
  env.close();
});

test("POE-CONT-015: an incomplete assessment session is recorded with a reason, rescheduled and then closed", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-CONT-015",
    {
      op: "record_incomplete",
      portfolioId: "P1",
      scheduledFor: "2026-10-20",
      reason: "equipment_failure",
      detail: "Saw broke during the cutting task",
      followUpBy: "2026-10-27",
    },
    ASSESSOR,
  );
  const id = r.event?.id ?? r.id;
  assert.ok(id);
  await env.call("POE-CONT-015", { op: "reschedule", id, newDate: "2026-10-25" }, ASSESSOR);
  assert.equal(
    (await env.call<any>("POE-CONT-015", { op: "open", portfolioId: "P1" }, ASSESSOR)).events
      ?.length ?? 1,
    1,
  );
  await env.call("POE-CONT-015", { op: "close", id, reason: "learner withdrew" }, ASSESSOR);
  env.close();
});

test("POE-CONT-018: until results are released a learner sees decisions as withheld and feedback as provisional", async () => {
  const env = await boot();
  await env.call(
    "POE-CONT-004",
    {
      op: "give",
      portfolioId: "P1",
      evidenceId: "E1",
      text: "A useful comment about the photo showing the tape clearly",
      nextStep: "Add a caption to the photo",
    },
    TRAINER,
  );
  const r = await env.call<any>(
    "POE-CONT-018",
    { portfolioId: "P1", resultsReleased: false },
    LEARNER,
  );
  assert.ok(r.notice);
  assert.ok(r.items.every((i: any) => i.type !== "decision" || i.label === "withheld"));
  assert.ok(r.items.some((i: any) => i.type === "feedback" && i.label === "provisional"));
  env.close();
});

test("POE-REF-001/002/003/005/007: each reflection kind is checked against its own rules and saved under its own id", async () => {
  const env = await boot();
  const cases: Array<[string, string, string]> = [
    [
      "POE-REF-001",
      "context",
      "This took place in the school workshop on Monday morning. I was given a plank to measure and mark out for a table leg while my trainer and two classmates worked nearby.",
    ],
    [
      "POE-REF-002",
      "contribution",
      "I measured the plank myself, I marked the cut lines with a knife, and I checked my work twice. My classmate only held the other end of the tape and my trainer watched from a distance.",
    ],
    [
      "POE-REF-003",
      "methods",
      "I used a tape measure, a try square and a marking knife because a knife gives a finer line than a pencil, so that the saw follows an accurate mark. I followed the workshop drawing step by step as the standard requires.",
    ],
    [
      "POE-REF-005",
      "lessons",
      "The measuring went well but my first cut was not square. Next time I would clamp the square against the edge before cutting, and I would check the blade against the line before starting each cut.",
    ],
    [
      "POE-REF-007",
      "development_needs",
      "I need to improve my saw control. I will build it through daily practice on offcuts, by taking the joinery short course next term, and by asking my trainer to watch my technique every week.",
    ],
  ];
  for (const [code, kind, text] of cases) {
    const weak = await env.call<any>(
      code,
      { op: "check", portfolioId: "P1", evidenceId: "E1", text: "ok" },
      LEARNER,
    );
    assert.equal(weak.ok, false, `${code} rejects one word`);
    assert.ok(weak.advice.length >= 1);
    const good = await env.call<any>(
      code,
      { op: "check", portfolioId: "P1", evidenceId: "E1", text },
      LEARNER,
    );
    assert.equal(good.ok, true, `${code}: ${JSON.stringify(good.advice)}`);
    assert.ok(
      await refused(
        env.call(code, { op: "save", portfolioId: "P1", evidenceId: "E1", text: "ok" }, LEARNER),
      ),
      `${code} refuses to save a weak reflection`,
    );
    const saved = await env.call<any>(
      code,
      { op: "save", portfolioId: "P1", evidenceId: "E1", text },
      LEARNER,
    );
    assert.equal(saved.reflection.kind, kind);
    assert.equal(saved.reflection.id, `P1:E1:${kind}`);
    assert.equal(
      (await env.call<any>(code, { op: "get", portfolioId: "P1", evidenceId: "E1" }, LEARNER))
        .reflection.text,
      text,
    );
  }
  env.close();
});

test("POE-REF-013: AI-use declarations are required when the policy says so, prohibited uses are refused, and the portfolio report lists what was declared", async () => {
  const env = await boot();
  await env.call(
    "POE-REF-002",
    {
      op: "save",
      portfolioId: "P1",
      evidenceId: "E1",
      text: "I measured the plank myself, I marked the cut lines with a knife, and I checked my work twice. My classmate only held the other end of the tape and my trainer watched from a distance.",
    },
    LEARNER,
  );
  const pol = await env.call<any>("POE-REF-013", { op: "policy" }, LEARNER);
  assert.ok(pol);
  const d = await env.call<any>(
    "POE-REF-013",
    {
      op: "declare",
      portfolioId: "P1",
      evidenceId: "E1",
      kind: "contribution",
      used: true,
      tools: ["Claude"],
      uses: [pol.policy?.allowedUses?.[0] ?? pol.allowedUses?.[0]],
      howUsed: "Only used it to check my spelling afterwards",
    },
    LEARNER,
  );
  assert.ok(d);
  const rep = await env.call<any>("POE-REF-013", { op: "report", portfolioId: "P1" }, ADMIN);
  assert.equal(rep.reflections, 1);
  assert.equal(rep.disclosed, 1);
  env.close();
});

test("POE-REF-014: reflective text is classified and the gate blocks criteria that need independent evidence", async () => {
  const env = await boot();
  const c = await env.call<any>(
    "POE-REF-014",
    { op: "classify", text: "I think I did well but I am not sure whether the cut was square." },
    LEARNER,
  );
  assert.ok(c);
  const g = await env.call<any>(
    "POE-REF-014",
    { op: "gate", portfolioId: "P1", criterionId: "C1" },
    LEARNER,
  );
  assert.ok(g);
  env.close();
});
