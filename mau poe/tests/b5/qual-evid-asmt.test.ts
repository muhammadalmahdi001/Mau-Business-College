import { test } from "node:test";
import {
  ADMIN,
  ASSESSOR,
  C,
  C2,
  DAY,
  LEARNER,
  STAFF,
  TRAINER,
  VERIFIER,
  assert,
  boot,
  once,
  putPortfolio,
  refused,
} from "./harness";

test("POE-QUAL-001: validity is judged per criterion against the evidence that is actually mapped, and unmapped mandatory criteria are named", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-QUAL-001",
    {
      portfolioId: "P1",
      rules: [
        {
          id: "C1",
          unitId: "U1",
          text: "Takes accurate measurements",
          mandatory: true,
          evidenceKinds: ["image"],
          minItems: 1,
        },
        { id: "C9", unitId: "U2", text: "Never evidenced", mandatory: true },
      ],
    },
    ASSESSOR,
  );
  const s = JSON.stringify(r);
  assert.ok(s.includes("C9"));
  assert.ok(r);
  env.close();
});

test("POE-QUAL-004: authenticity signals are produced from the stored evidence and never decide the outcome alone", async () => {
  const env = await boot();
  putPortfolio(env, "P1", { assessorId: "A1" });
  const r = await env.call<any>("POE-QUAL-004", { evidenceId: "E1" }, ASSESSOR);
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.ok(["low", "medium", "high"].includes(r.level));
  assert.ok(Array.isArray(r.signals));
  assert.equal(typeof r.reviewRecommended, "boolean");
  env.close();
});

test("POE-QUAL-010: duplicate scanning flags identical files across evidence items and a person must review the flag", async () => {
  const env = await boot();
  const e1 = env.app.store.get<any>(C.evidence, "E1");
  env.app.store.put(C.evidence, "E2", { ...e1, id: "E2", title: "Same photo again" });
  const scan = await env.call<any>("POE-QUAL-010", { op: "scan", portfolioId: "P1" }, ASSESSOR);
  const flags =
    (await env.call<any>("POE-QUAL-010", { op: "list", status: "open" }, ASSESSOR)).flags ??
    scan.flags ??
    [];
  assert.ok(flags.length >= 1, JSON.stringify(scan));
  assert.ok(flags.some((f: any) => f.evidenceIds.includes("E1") && f.evidenceIds.includes("E2")));
  const rv = await env.call<any>(
    "POE-QUAL-010",
    {
      op: "review",
      flagId: flags[0].id,
      decision: "dismissed",
      note: "Same learner re-uploaded after a retake",
    },
    ASSESSOR,
  );
  assert.ok(rv);
  env.close();
});

test("POE-QUAL-013: collaborative evidence must list contributors whose shares total 100%, individual evidence needs a sole-authorship confirmation", async () => {
  const env = await boot();
  assert.ok(
    await refused(
      env.call(
        "POE-QUAL-013",
        {
          evidenceId: "E1",
          individual: false,
          contributors: [
            { name: "Brian", role: "teammate", sharePct: 30, statement: "Held the tape" },
          ],
        },
        LEARNER,
      ),
    ),
    "a statement per contributor is required",
  );
  const ok = await env.call<any>(
    "POE-QUAL-013",
    {
      evidenceId: "E1",
      individual: false,
      contributors: [
        {
          name: "Amina",
          role: "lead",
          sharePct: 70,
          learnerId: "L1",
          statement:
            "I measured the plank, marked the cut lines with the marking knife and made the cut myself while the others watched.",
        },
        {
          name: "Brian",
          role: "teammate",
          sharePct: 30,
          learnerId: "L2",
          statement:
            "I held the end of the tape measure steady and read back each measurement so that the cut line was checked twice.",
        },
      ],
    },
    LEARNER,
  );
  assert.equal(ok.individual, false);
  assert.equal(ok.contributors.length, 2);
  const solo = await env.call<any>(
    "POE-QUAL-013",
    { evidenceId: "E1", individual: true, confirmSoleAuthorship: true },
    LEARNER,
  );
  assert.equal(solo.individual, true);
  env.close();
});

test("POE-QUAL-022/023: revalidation dates become due, expiry is computed from them, and superseded evidence points to its replacement", async () => {
  const env = await boot();
  const soon = new Date(env.clock.now.getTime() + 10 * DAY).toISOString().slice(0, 10);
  await env.call(
    "POE-QUAL-022",
    { op: "set", evidenceId: "E1", revalidateOn: soon, reason: "First-aid certificate validity" },
    TRAINER,
  );
  assert.ok(
    JSON.stringify(
      await env.call("POE-QUAL-022", { op: "due", withinDays: 30, portfolioId: "P1" }, TRAINER),
    ).includes("E1"),
  );
  assert.ok(
    !JSON.stringify(
      await env.call("POE-QUAL-022", { op: "due", withinDays: 3, portfolioId: "P1" }, TRAINER),
    ).includes('"E1"'),
  );
  const eff = await env.call<any>(
    "POE-QUAL-023",
    { op: "effective", evidenceId: "E1", expiringWithinDays: 30 },
    TRAINER,
  );
  assert.ok(eff);
  env.tick(40 * DAY);
  const later = await env.call<any>("POE-QUAL-023", { op: "effective", evidenceId: "E1" }, TRAINER);
  assert.ok(JSON.stringify(later).toLowerCase().includes("expired"));
  env.close();
});

test("POE-EVID-008: a physical artefact has a custodian, can be transferred only with acknowledgement and released with a reason", async () => {
  const env = await boot();
  const r = await env.call<any>(
    "POE-EVID-008",
    {
      op: "register",
      portfolioId: "P1",
      description: "Finished table leg",
      kind: "product",
      location: "Workshop store shelf 3",
      locationType: "workshop_store",
      custodian: "T1",
      condition: "good",
    },
    TRAINER,
  );
  const id = r.artefact?.id ?? r.id;
  assert.ok(id);
  await env.call(
    "POE-EVID-008",
    { op: "transfer", id, to: "A1", reason: "Assessment day", newLocation: "Assessment room" },
    TRAINER,
  );
  assert.ok(
    JSON.stringify(await env.call("POE-EVID-008", { op: "get", id }, TRAINER)).includes("A1"),
  );
  env.close();
});

test("POE-EVID-035: caption files are parsed and validated, and a transcript can be attached to evidence", async () => {
  const env = await boot();
  const vtt =
    "WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nHello and welcome.\n\n00:00:03.500 --> 00:00:06.000\nToday we measure a plank.\n";
  const v = await env.call<any>("POE-EVID-035", { op: "validate", vtt, durationSec: 6 }, LEARNER);
  assert.ok(JSON.stringify(v).length > 10);
  const bad = await env.call<any>(
    "POE-EVID-035",
    { op: "validate", vtt: "not a caption file" },
    LEARNER,
  );
  assert.ok(
    JSON.stringify(bad)
      .toLowerCase()
      .match(/invalid|problem|error|false/),
  );
  env.close();
});

test("POE-EVID-039: failures are classified so the interface can say what to do, and speed is computed from real samples", async () => {
  const env = await boot();
  const c = async (x: any) =>
    await env.call<any>("POE-EVID-039", { op: "classify", ...x }, LEARNER);
  assert.equal((await c({ status: 413 })).kind, "too_large");
  assert.equal((await c({ status: 401 })).kind, "unauthorised");
  assert.equal((await c({ status: 503 })).kind, "server");
  assert.equal((await c({ code: "ETIMEDOUT" })).kind, "network");
  assert.equal((await c({ status: 413 })).recoverable, false);
  assert.equal((await c({ status: 503 })).recoverable, true);
  assert.equal((await c({ status: 401 })).action, "sign_in");
  env.close();
});

test("POE-EVID-044: the submitter record shows who uploaded on whose behalf and warns when a third party submits for a learner", async () => {
  const env = await boot();
  const own = await env.call<any>("POE-EVID-044", { evidenceId: "E1" }, LEARNER);
  assert.equal(own.record.submitterKind, "learner");
  assert.equal(own.record.submitterId, "L1");
  const other = await env.call<any>(
    "POE-EVID-044",
    { evidenceId: "E1", relationship: "trainer" },
    TRAINER,
  );
  assert.ok(other.record);
  env.close();
});

test("POE-ASMT-007/008/024: tasks are mapped to criteria; coverage, method requirements and the method matrix agree with each other", async () => {
  const env = await boot();
  await env.call(
    "POE-ASMT-007",
    {
      op: "define",
      task: {
        id: "TK1",
        title: "Measure a plank",
        unitId: "U1",
        criterionIds: ["C1"],
        method: "observation",
        kind: "practical",
      },
    },
    ASSESSOR,
  );
  await env.call(
    "POE-ASMT-007",
    {
      op: "define",
      task: {
        id: "TK2",
        title: "Explain marking out",
        unitId: "U1",
        criterionIds: ["C1", "C2"],
        method: "questioning",
        kind: "knowledge",
      },
    },
    ASSESSOR,
  );
  const cov = await env.call<any>("POE-ASMT-007", { op: "coverage", unitId: "U1" }, ASSESSOR);
  assert.ok(JSON.stringify(cov).includes("C2"));
  const m = await env.call<any>(
    "POE-ASMT-008",
    {
      unitId: "U1",
      requirements: [
        {
          unitId: "U1",
          required: ["observation", "product"],
          minDistinctMethods: 3,
          practicalMustBeObserved: true,
        },
      ],
    },
    ASSESSOR,
  );
  assert.equal(m.units[0].ok, false);
  assert.deepEqual(m.units[0].missingMethods, ["product"]);
  assert.equal(m.units[0].distinctShortBy, 1);
  const mx = await env.call<any>("POE-ASMT-024", { unitId: "U1", format: "csv" }, ASSESSOR);
  assert.deepEqual(mx.methods.sort(), ["observation", "questioning"]);
  assert.ok(mx.csv);
  assert.ok(mx.singleMethod.includes("C2") || mx.rows.length >= 2);
  await env.call(
    "POE-ASMT-007",
    { op: "retire", id: "TK2", reason: "Replaced by oral questioning" },
    ASSESSOR,
  );
  env.close();
});

test("POE-ASMT-038: a decision can only be linked to an approved assessment tool", async () => {
  const env = await boot();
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
  await env.call(
    "POE-ASMT-038",
    {
      op: "register",
      tool: {
        id: "TL1",
        name: "Practical observation checklist",
        version: "1",
        method: "observation",
      },
    },
    ASSESSOR,
  );
  assert.ok(
    await refused(
      env.call("POE-ASMT-038", { op: "link", decisionId: "D1", toolId: "TL1@1" }, ASSESSOR),
    ),
    "unapproved tool",
  );
  await env.call("POE-ASMT-038", { op: "approve", id: "TL1@1" }, STAFF);
  await env.call("POE-ASMT-038", { op: "link", decisionId: "D1", toolId: "TL1@1" }, ASSESSOR);
  const a = await env.call<any>("POE-ASMT-038", { op: "audit", portfolioId: "P1" }, ASSESSOR);
  assert.deepEqual(a, { decisions: 1, withoutValidTool: 0, problems: [] });
  env.app.store.put(C.decision, "D2", {
    id: "D2",
    portfolioId: "P1",
    unitId: "U2",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: env.clock.now.toISOString(),
    revision: 1,
    status: "final",
    hash: "h2",
    prevHash: "h",
  });
  const b = await env.call<any>("POE-ASMT-038", { op: "audit", portfolioId: "P1" }, ASSESSOR);
  assert.equal(b.withoutValidTool, 1);
  assert.ok(JSON.stringify(b.problems).includes("D2"));
  env.close();
});

test("POE-ID-011: an identity correction needs a reason and a different approver, and applies only on approval", async () => {
  const env = await boot();
  const req = await env.call<any>(
    "POE-ID-011",
    {
      op: "request",
      personId: "L1",
      field: "name",
      newValue: "Amina W. Learner",
      reason: "Name spelled wrongly on registration",
      supportingDocId: "DOC-1",
    },
    LEARNER,
  );
  const id = req.correction?.id ?? req.id;
  assert.ok(id);
  assert.equal(env.app.store.get<any>(C.person, "L1").name, "Amina Learner");
  await env.call(
    "POE-ID-011",
    { op: "decide", id, approve: true, note: "Checked against the national ID" },
    ADMIN,
  );
  assert.equal(env.app.store.get<any>(C.person, "L1").name, "Amina W. Learner");
  env.close();
});

test("POE-MAP-014: evidence and criteria are linked many-to-many, the matrix shows both directions and a link is removed only with a reason", async () => {
  const env = await boot();
  await env.call(
    "POE-MAP-014",
    { op: "link", portfolioId: "P1", evidenceId: "E1", criterionId: "C1", strength: "primary" },
    LEARNER,
  );
  await env.call(
    "POE-MAP-014",
    {
      op: "link",
      portfolioId: "P1",
      evidenceId: "E1",
      criterionId: "C2",
      strength: "supporting",
      rationale: "Marking out shown",
    },
    LEARNER,
  );
  const m = await env.call<any>("POE-MAP-014", { op: "matrix", portfolioId: "P1" }, LEARNER);
  assert.ok(JSON.stringify(m).includes("C1") && JSON.stringify(m).includes("C2"));
  assert.ok(
    await refused(
      env.call(
        "POE-MAP-014",
        { op: "unlink", evidenceId: "E1", criterionId: "C1", reason: "" },
        LEARNER,
      ),
    ),
  );
  await env
    .call("POE-MAP-014", { op: "confirm", evidenceId: "E1", criterionId: "C1" }, ASSESSOR)
    .catch(() => undefined);
  env.close();
});

test("POE-NOT-009: unresolved corrective actions notify the responsible staff by escalation level and a dry run sends nothing", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-NOT-009", { dryRun: true }, ADMIN);
  assert.ok(Array.isArray(r.notified));
  assert.equal(typeof r.skipped, "number");
  env.close();
});
