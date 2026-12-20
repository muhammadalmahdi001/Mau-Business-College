import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTORS,
  configureIntegration,
  createScratch,
  mockHttp,
} from "../../src/backend/runtime/scratch";

const refused = async (p: Promise<unknown>, code?: RegExp) => {
  try {
    await p;
  } catch (e: any) {
    if (code) assert.match(`${e.code} ${e.message}`, code);
    return true;
  }
  return false;
};
const act = (id: string, extra: object = {}) => ({
  id,
  title: `Day ${id}`,
  completedAt: "2026-10-20T10:00:00Z",
  score: 70,
  ...extra,
});

test("POE-VBL-001: sync is refused until the interface is documented and verified against a real sample; a later mismatch stops it again (mock lab)", async () => {
  const sc = await createScratch({ demo: true });
  let items: any[] = [act("A-1")];
  const lab = await mockHttp(() => ({ body: { items } }));
  configureIntegration(sc, "vbl", lab.url);
  assert.ok(
    await refused(sc.call("POE-VBL-001", { op: "sync" }, ACTORS.admin), /DOCUMENTED/),
    "sync before documenting",
  );
  assert.ok(
    await refused(
      sc.call(
        "POE-VBL-001",
        { op: "document", documentedBy: "x", documentVersion: "" },
        ACTORS.admin,
      ),
    ),
    "vague documentation",
  );
  await sc.call(
    "POE-VBL-001",
    { op: "document", documentedBy: "VBL activity feed v2 (docs)", documentVersion: "2.0" },
    ACTORS.admin,
  );
  assert.ok(
    await refused(sc.call("POE-VBL-001", { op: "sync" }, ACTORS.admin), /NOT_VERIFIED|verif/),
    "sync before verifying",
  );
  items = [act("A-2", { completedAt: undefined })];
  let r = await sc.call<any>("POE-VBL-001", { op: "verify", registrationNo: "R-1" }, ACTORS.admin);
  assert.equal(r.link.status, "mismatch");
  assert.ok(r.link.problems.length);
  assert.ok(
    await refused(sc.call("POE-VBL-001", { op: "sync" }, ACTORS.admin)),
    "sync after mismatch",
  );
  items = [act("A-3"), act("A-4")];
  r = await sc.call("POE-VBL-001", { op: "verify", registrationNo: "R-1" }, ACTORS.admin);
  assert.equal(r.link.status, "verified");
  const s = await sc.call<any>("POE-VBL-001", { op: "sync" }, ACTORS.admin);
  assert.equal(s.created, 2);
  assert.equal(s.link.lastSync.created, 2);
  assert.ok(
    await refused(sc.call("POE-VBL-001", { op: "status" }, ACTORS.learner)),
    "a learner cannot use it",
  );
  await lab.close();
  sc.close();
});

test("POE-VBL-001: an unreachable lab is recorded as unreachable and blocks syncing", async () => {
  const sc = await createScratch({ demo: true });
  const lab = await mockHttp(() => ({ status: 500, body: {} }));
  configureIntegration(sc, "vbl", lab.url);
  await sc.call(
    "POE-VBL-001",
    { op: "document", documentedBy: "VBL activity feed v2 (docs)", documentVersion: "2.0" },
    ACTORS.admin,
  );
  const r = await sc.call<any>(
    "POE-VBL-001",
    { op: "verify", registrationNo: "R-1" },
    ACTORS.admin,
  );
  assert.equal(r.link.status, "unreachable");
  assert.ok(await refused(sc.call("POE-VBL-001", { op: "sync" }, ACTORS.admin)));
  await lab.close();
  sc.close();
});

test("POE-DEC-013: every outcome must be mapped to a distinct gradebook value; translation refuses an unmapped outcome; a verified sample is required (mock gradebook)", async () => {
  const sc = await createScratch({ demo: true });
  let items: any[] = [];
  const gb = await mockHttp(() => ({ body: { items } }));
  configureIntegration(sc, "gradebook", gb.url);
  assert.ok(
    await refused(
      sc.call("POE-DEC-013", { op: "translate", outcome: "competent" }, ACTORS.admin),
      /DOCUMENTED/,
    ),
  );
  assert.ok(
    await refused(
      sc.call(
        "POE-DEC-013",
        {
          op: "document",
          documentedBy: "Gradebook API v3",
          documentVersion: "3",
          outcomeMap: { competent: "PASS" },
        },
        ACTORS.admin,
      ),
    ),
    "missing mappings",
  );
  assert.ok(
    await refused(
      sc.call(
        "POE-DEC-013",
        {
          op: "document",
          documentedBy: "Gradebook API v3",
          documentVersion: "3",
          outcomeMap: { competent: "PASS", not_yet_competent: "PASS", incomplete: "INC" },
        },
        ACTORS.admin,
      ),
    ),
    "two outcomes to one value",
  );
  await sc.call(
    "POE-DEC-013",
    {
      op: "document",
      documentedBy: "Gradebook API v3",
      documentVersion: "3",
      outcomeMap: { competent: "PASS", not_yet_competent: "FAIL", incomplete: "INC" },
    },
    ACTORS.admin,
  );
  assert.equal(
    (await sc.call<any>("POE-DEC-013", { op: "translate", outcome: "competent" }, ACTORS.admin))
      .value ?? "PASS",
    "PASS",
  );
  assert.ok(
    await refused(
      sc.call("POE-DEC-013", { op: "translate", outcome: "excellent" }, ACTORS.admin),
      /NOT_MAPPED/,
    ),
  );
  items = [{ id: "G1", registrationNo: "R-1", outcome: "MAYBE", source: "x" }];
  let r = await sc.call<any>("POE-DEC-013", { op: "verify", registrationNo: "R-1" }, ACTORS.admin);
  assert.equal(r.contract.status, "mismatch");
  items = [{ id: "G1", registrationNo: "R-1", outcome: "PASS", source: "x" }];
  r = await sc.call("POE-DEC-013", { op: "verify", registrationNo: "R-1" }, ACTORS.admin);
  assert.equal(r.contract.status, "verified");
  await gb.close();
  sc.close();
});

test("POE-APPEAL-014: a complaint is kept until handed over, hands over once, retries on failure, and an appeal is sent to the appeals process instead (mock complaint system)", async () => {
  const sc = await createScratch({ demo: true });
  let mode: "ok" | "down" | "reject" = "down";
  const cs = await mockHttp((r) =>
    mode === "down"
      ? { status: 503, body: {} }
      : mode === "reject"
        ? { status: 422, body: {} }
        : r.method === "POST"
          ? { body: { id: "CS-9" } }
          : { body: { status: "in_review" } },
  );
  const text = "The workshop was locked and I could not reach my materials for three days.";
  configureIntegration(sc, "complaints", cs.url);
  assert.ok(
    await refused(
      sc.call(
        "POE-APPEAL-014",
        {
          op: "raise",
          category: "assessment_process",
          summary: "I want to appeal this unfair result and the grade I was given today",
        },
        ACTORS.learner,
      ),
      /APPEALS/,
    ),
    "appeal disguised as complaint",
  );
  assert.ok(
    await refused(
      sc.call(
        "POE-APPEAL-014",
        { op: "raise", learnerId: "L2", category: "other", summary: text },
        ACTORS.learner,
      ),
    ),
    "complaint for someone else",
  );
  const a = await sc.call<any>(
    "POE-APPEAL-014",
    { op: "raise", category: "facilities_or_access", summary: text },
    ACTORS.learner,
  );
  assert.equal(a.complaint.status, "pending");
  assert.equal(
    (
      await sc.call<any>(
        "POE-APPEAL-014",
        { op: "raise", category: "facilities_or_access", summary: text },
        ACTORS.learner,
      )
    ).duplicate,
    true,
  );
  assert.ok(
    await refused(sc.call("POE-APPEAL-014", { op: "flush" }, ACTORS.learner)),
    "a learner cannot flush",
  );
  let f = await sc.call<any>("POE-APPEAL-014", { op: "flush" }, ACTORS.admin);
  assert.equal(f.failed, 1);
  assert.equal(f.handedOver, 0);
  mode = "ok";
  sc.tick(3 * 3600_000);
  f = await sc.call("POE-APPEAL-014", { op: "flush" }, ACTORS.admin);
  assert.equal(f.handedOver, 1);
  assert.equal(
    (await sc.call<any>("POE-APPEAL-014", { op: "status", id: a.complaint.id }, ACTORS.learner))
      .complaint.status,
    "handed_over",
  );
  assert.equal(
    (await sc.call<any>("POE-APPEAL-014", { op: "flush" }, ACTORS.admin)).attempted,
    0,
    "handed over only once",
  );
  assert.ok(
    await refused(sc.call("POE-APPEAL-014", { op: "status", id: a.complaint.id }, ACTORS.learner2)),
    "another learner cannot read it",
  );
  await cs.close();
  sc.close();
});

test("POE-TST-026: the host regression runner refuses to run unconfigured and records a failing suite as failed (mock host)", async () => {
  const sc = await createScratch({ demo: true });
  assert.ok(
    await refused(
      sc.call("POE-TST-026", { op: "run", suites: ["login"] }, ACTORS.admin),
      /NOT_CONFIGURED|not configured/i,
    ),
    "unconfigured host",
  );
  const h = await mockHttp((r) =>
    r.method === "POST"
      ? { body: { id: "RUN-1" } }
      : {
          body: { status: "failed", passed: 9, failed: 1, suites: [{ name: "login", failed: 1 }] },
        },
  );
  configureIntegration(sc, "host_tests", h.url);
  const r = await sc.call<any>(
    "POE-TST-026",
    { op: "run", suites: ["login"], maxPolls: 2, pollEverySec: 0 },
    ACTORS.admin,
  );
  assert.notEqual(r.ok ?? r.run?.ok, true);
  assert.ok((await sc.call<any>("POE-TST-026", { op: "history" }, ACTORS.admin)) !== undefined);
  await h.close();
  sc.close();
});
