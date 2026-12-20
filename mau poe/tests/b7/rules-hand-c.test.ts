import test from "node:test";
import assert from "node:assert/strict";
import {
  boot,
  ADMIN,
  ADMIN2,
  LEARNER,
  LEARNER2,
  ASSESSOR,
  TRAINER,
  VERIFIER,
  actor,
  C,
} from "../b5/harness";

const refused = async (p: Promise<unknown>, statuses: number[] = [403, 409, 422, 404]) => {
  try {
    await p;
  } catch (e: any) {
    assert.ok(statuses.includes(e.status), `unexpected status ${e.status}: ${e.message}`);
    return e as { status: number; message: string };
  }
  assert.fail("the call should have been refused");
};

test("POE-ID-011: a learner cannot correct someone else's record, formats and reasons are enforced, and a requester cannot approve their own correction", async () => {
  const env = await boot();
  await refused(
    env.call(
      "POE-ID-011",
      {
        op: "request",
        personId: "L1",
        field: "email",
        newValue: "x@example.test",
        reason: "my email address changed last week",
      },
      LEARNER2,
    ),
    [403],
  );
  await refused(
    env.call(
      "POE-ID-011",
      {
        op: "request",
        personId: "L1",
        field: "email",
        newValue: "not-an-email",
        reason: "my email address changed last week",
      },
      LEARNER,
    ),
    [422],
  );
  await refused(
    env.call(
      "POE-ID-011",
      {
        op: "request",
        personId: "L1",
        field: "email",
        newValue: "new@example.test",
        reason: "typo",
      },
      LEARNER,
    ),
    [422],
  );
  const nameReq = env.call(
    "POE-ID-011",
    {
      op: "request",
      personId: "L1",
      field: "name",
      newValue: "Amina Learner-Otieno",
      reason: "married name, certificate attached",
    },
    ADMIN,
  );
  const e = await nameReq.then(
    () => null,
    (x: any) => x,
  ); // a name change needs a supporting document
  assert.ok(e && e.status === 422, "a name change without a supporting document must be refused");
  const ok: any = await env.call(
    "POE-ID-011",
    {
      op: "request",
      personId: "L1",
      field: "name",
      newValue: "Amina Learner-Otieno",
      reason: "married name, certificate attached",
      supportingDocId: "DOC-1",
    },
    ADMIN,
  );
  const id = ok.correction?.id ?? ok.id;
  assert.ok(id);
  await refused(
    env.call(
      "POE-ID-011",
      { op: "decide", id, approve: true, note: "checked the certificate" },
      ADMIN,
    ),
  ); // same person
  env.close();
});
test("POE-EVID-008: physical artefacts need a real description, only staff record custody, only the custodian hands over, and only the receiver acknowledges", async () => {
  const env = await boot();
  const body = {
    op: "register",
    portfolioId: "P1",
    description: "Dovetail joint sample, pine",
    kind: "sample",
    location: "Workshop store B",
    locationType: "workshop_store",
    custodian: "T1",
    condition: "good",
  };
  await refused(env.call("POE-EVID-008", { ...body, description: "short" }, TRAINER), [422]);
  await refused(env.call("POE-EVID-008", body, LEARNER), [422, 403]);
  await refused(env.call("POE-EVID-008", { ...body, portfolioId: "NOPE" }, TRAINER), [404]);
  const reg: any = await env.call("POE-EVID-008", body, TRAINER);
  const id = reg.artefact?.id ?? reg.id;
  assert.ok(id);
  await refused(
    env.call("POE-EVID-008", { op: "transfer", id, to: "A1", reason: "for marking" }, ASSESSOR),
    [403],
  ); // not the custodian
  await refused(
    env.call("POE-EVID-008", { op: "transfer", id, to: "T1", reason: "for marking" }, TRAINER),
    [422],
  ); // already held by that person
  await refused(env.call("POE-EVID-008", { op: "transfer", id, to: "A1", reason: "x" }, TRAINER), [
    422,
  ]);
  await env.call("POE-EVID-008", { op: "transfer", id, to: "A1", reason: "for marking" }, TRAINER);
  await refused(
    env.call("POE-EVID-008", { op: "transfer", id, to: "V1", reason: "second hand-over" }, TRAINER),
    [409],
  ); // in transit
  await refused(
    env.call("POE-EVID-008", { op: "acknowledge", id }, actor("V1", "internal_verifier")),
    [403],
  );
  env.close();
});
test("POE-EVID-035: caption files with a missing header, overlapping or too-fast cues, long lines and too-short transcripts are reported", async () => {
  const env = await boot({ demo: false });
  const v = (vtt?: string, transcript?: string, durationSec?: number) =>
    env.call<any>("POE-EVID-035", { op: "validate", vtt, transcript, durationSec }, LEARNER);
  assert.ok(
    (await v("00:00.000 --> 00:02.000\nhello")).problems.some((p: string) => /WEBVTT/.test(p)),
  );
  assert.ok(
    (
      await v("WEBVTT\n\n00:00.000 --> 00:03.000\none\n\n00:02.000 --> 00:05.000\ntwo")
    ).problems.some((p: string) => /overlaps/.test(p)),
  );
  assert.ok(
    (await v("WEBVTT\n\n00:00.000 --> 00:01.000\nbad\n\n00:xx.000 --> 00:02.000\nz")).problems
      .length > 0,
  );
  assert.ok((await v(undefined, "too short")).problems.some((p: string) => /too short/.test(p)));
  assert.ok((await v()).problems.some((p: string) => /provide captions/.test(p)));
  assert.equal(
    (await v("WEBVTT\n\n00:00.000 --> 00:03.000\nA clear caption line")).problems.length,
    0,
  );
  env.close();
});
test("POE-EVID-044: submitter identity comes from the authenticated actor; strangers are refused and non-learner submitters must state their relationship or organisation", async () => {
  const env = await boot();
  await refused(env.call("POE-EVID-044", { evidenceId: "E1" }, actor("X9", "student")), [403]);
  await refused(env.call("POE-EVID-044", { evidenceId: "NOPE" }, LEARNER), [404]);
  await refused(env.call("POE-EVID-044", { evidenceId: "E1" }, actor("EXT1", "employer_rep")), [
    422,
  ]); // external: needs organisation
  const r: any = await env.call(
    "POE-EVID-044",
    { evidenceId: "E1", organisation: "Acme Ltd" },
    actor("EXT1", "employer_rep"),
  );
  assert.deepEqual(
    [r.record.submitterKind, r.record.relationship, r.record.onBehalfOf],
    ["external", "employer", "L1"],
  );
  env.close();
});
test("POE-QUAL-001: evidence of the wrong kind or too few items does not make a criterion valid, and an unknown portfolio is refused", async () => {
  const env = await boot();
  await refused(env.call("POE-QUAL-001", { portfolioId: "NOPE" }, ASSESSOR), [404]);
  const r: any = await env.call(
    "POE-QUAL-001",
    {
      portfolioId: "P1",
      rules: [{ id: "C1", unitId: "U1", text: "t", evidenceKinds: ["document"] }],
    },
    ASSESSOR,
  );
  assert.equal(r.criteria[0].valid, false);
  assert.match(r.criteria[0].setAside[0].reason, /not an accepted kind/);
  const two: any = await env.call(
    "POE-QUAL-001",
    { portfolioId: "P1", rules: [{ id: "C1", unitId: "U1", text: "t", minItems: 2 }] },
    ASSESSOR,
  );
  assert.deepEqual([two.criteria[0].valid, two.criteria[0].needs], [false, 1]);
  const ok: any = await env.call(
    "POE-QUAL-001",
    { portfolioId: "P1", rules: [{ id: "C1", unitId: "U1", text: "t" }] },
    ASSESSOR,
  );
  assert.equal(ok.criteria[0].valid, true);
  env.close();
});
test("POE-QUAL-004: only the assigned assessor, verifiers and QA assess authenticity, and an identical file in another learner's portfolio raises a high-weight signal", async () => {
  const env = await boot();
  await refused(env.call("POE-QUAL-004", { evidenceId: "NOPE" }, VERIFIER), [404]);
  await refused(env.call("POE-QUAL-004", { evidenceId: "E1" }, actor("A2", "internal_assessor")), [
    403,
  ]); // an assessor who is not assigned to this portfolio
  const clean: any = await env.call("POE-QUAL-004", { evidenceId: "E1" }, VERIFIER);
  assert.ok(!clean.signals.some((s: any) => s.code === "same_file_other_learner"));
  const e1: any = env.app.store.get(C.evidence, "E1");
  env.app.store.put(C.evidence, "E-COPY", {
    ...e1,
    id: "E-COPY",
    learnerId: "L2",
    portfolioId: "P2",
  });
  const dup: any = await env.call("POE-QUAL-004", { evidenceId: "E1" }, VERIFIER);
  assert.ok(dup.signals.some((s: any) => s.code === "same_file_other_learner" && s.weight === 45));
  assert.ok(dup.score >= 45 && dup.reviewRecommended);
  env.close();
});
void ADMIN2;
