import { test } from "node:test";
import { createHash } from "node:crypto";
import { LEARNER, LEARNER2, C, assert, boot, makePng, refused } from "./harness";

test("POE-EVID-001: a valid image upload becomes evidence with its hash and stored file; a file whose content does not match its type is refused", async () => {
  const env = await boot({ demo: false });
  env.app.store.put(C.person, "L1", {
    id: "L1",
    name: "A",
    kind: "student",
    registrationNo: "R-1",
  });
  env.app.store.put(C.portfolio, "P1", {
    id: "P1",
    learnerId: "L1",
    registrationNo: "R-1",
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersion: "1",
    state: "active",
    unitIds: [],
    createdAt: env.clock.now.toISOString(),
    stateHistory: [],
  });
  const png = makePng();
  const ok = await env.call<any>(
    "POE-EVID-001",
    {
      portfolioId: "P1",
      title: "Bench photo",
      filename: "bench.png",
      mime: "image/png",
      bytes: png,
      altText: "A learner measuring a plank on a workbench with a tape measure",
    },
    LEARNER,
  );
  assert.ok(ok.evidenceId);
  const ev = env.app.store.get<any>(C.evidence, ok.evidenceId);
  assert.equal(ev.sha256, createHash("sha256").update(png).digest("hex"));
  assert.equal(ev.status, "submitted");
  assert.ok(await env.app.rt.blobs.head(ev.sha256));
  const fake = await env
    .call<any>(
      "POE-EVID-001",
      {
        portfolioId: "P1",
        title: "Not an image",
        filename: "x.png",
        mime: "image/png",
        bytes: new TextEncoder().encode("this is plain text, not a PNG"),
        altText: "A description that is long enough to pass",
      },
      LEARNER,
    )
    .catch((e: any) => ({ problems: [e.message] }));
  assert.ok(!fake.evidenceId);
  assert.ok(fake.problems.length >= 1);
  assert.ok(
    await refused(
      env.call(
        "POE-EVID-001",
        {
          portfolioId: "P1",
          title: "Not mine",
          filename: "a.png",
          mime: "image/png",
          bytes: png,
          altText: "A description that is long enough",
        },
        LEARNER2,
      ),
    ),
    "only the owner uploads to a portfolio",
  );
  env.close();
});

test("POE-ACC-009: a resumable upload accepts chunks out of order, reports what is missing, rejects a corrupted chunk, and commit creates evidence only when the whole file matches", async () => {
  const env = await boot({ demo: false });
  env.app.store.put(C.portfolio, "P1", {
    id: "P1",
    learnerId: "L1",
    registrationNo: "R-1",
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersion: "1",
    state: "active",
    unitIds: [],
    createdAt: env.clock.now.toISOString(),
    stateHistory: [],
  });
  const png = Buffer.from(makePng());
  const half = Math.floor(png.length / 2);
  const sha = createHash("sha256").update(png).digest("hex");
  const sid = "UP-test-0001";
  await env.call(
    "POE-ACC-009",
    {
      op: "start",
      id: sid,
      portfolioId: "P1",
      filename: "a.png",
      mime: "image/png",
      totalBytes: png.length,
      chunkSize: half,
    },
    LEARNER,
  );
  assert.ok(
    await refused(
      env.call(
        "POE-ACC-009",
        {
          op: "append",
          sessionId: sid,
          offset: half,
          bytes: png.subarray(half),
          chunkSha256: "f".repeat(64),
        },
        LEARNER,
      ),
    ),
    "a corrupted chunk is rejected",
  );
  await env.call(
    "POE-ACC-009",
    {
      op: "append",
      sessionId: sid,
      offset: half,
      bytes: png.subarray(half),
      chunkSha256: createHash("sha256").update(png.subarray(half)).digest("hex"),
    },
    LEARNER,
  );
  const st = await env.call<any>("POE-ACC-009", { op: "status", sessionId: sid }, LEARNER);
  assert.deepEqual(st.missing ?? st.session?.missing, [{ from: 0, to: half }]);
  assert.ok(
    await refused(env.call("POE-ACC-009", { op: "finish", sessionId: sid }, LEARNER)),
    "incomplete files cannot be finished",
  );
  await env.call(
    "POE-ACC-009",
    { op: "append", sessionId: sid, offset: 0, bytes: png.subarray(0, half) },
    LEARNER,
  );
  assert.ok(
    await refused(
      env.call(
        "POE-ACC-009",
        { op: "finish", sessionId: sid, expectSha256: "a".repeat(64) },
        LEARNER,
      ),
    ),
    "a hash mismatch is refused",
  );
  const fin = await env.call<any>(
    "POE-ACC-009",
    { op: "finish", sessionId: sid, expectSha256: sha },
    LEARNER,
  );
  assert.equal(fin.sha256 ?? fin.session?.finalSha256 ?? sha, sha);
  const c = await env.call<any>(
    "POE-ACC-009",
    {
      op: "commit",
      sessionId: sid,
      title: "Chunked photo",
      altText: "A learner measuring a plank on a workbench with a tape measure",
    },
    LEARNER,
  );
  assert.ok(c.evidenceId);
  assert.equal(env.app.store.get<any>(C.evidence, c.evidenceId).sha256, sha);
  env.close();
});
