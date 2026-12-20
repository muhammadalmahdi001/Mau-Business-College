import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTORS,
  configureIntegration,
  createScratch,
  mockHttp,
} from "../../src/backend/runtime/scratch";
import { readFileSync } from "node:fs";

const refused = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch {
    return true;
  }
  return false;
};
const CSV =
  "Code,Namespace,Feature,Box,Status,Service file,Allowed roles,Passing tests,UI components,Note,Batch\nPOE-CORE-010,CORE,Portfolio status,G,BUILT,x,,5,,,4\nPOE-X-001,X,Planned,,UNBUILT,,,0,,,\nPOE-Y-001,Y,Untested,G,BUILT,x,,0,,,4\n";
const FILES = [
  { path: "src/notify/mailer.ts", text: "nodemailer sendMail" },
  { path: "src/gradebook/index.ts", text: "export const gradebook = 1" },
];

test("POE-DOC-009: the configuration document lists what the code reads, and the check notices a setting added or removed", async () => {
  const sc = await createScratch({ demo: true });
  const g = await sc.call<any>(
    "POE-DOC-009",
    {
      op: "generate",
      files: [
        {
          path: "src/a.ts",
          text: "const x = process.env.POE_NEW_SETTING; callIntegration(rt, 'sis', {})",
        },
      ],
    },
    ACTORS.admin,
  );
  assert.deepEqual(g.items.map((x: any) => x.name).sort(), ["POE_NEW_SETTING", "sis"]);
  assert.match(g.markdown, /`POE_NEW_SETTING`/);
  const files = [{ path: "src/a.ts", text: "process.env.A_ONE; process.env.A_TWO" }];
  const doc = (await sc.call<any>("POE-DOC-009", { op: "generate", files }, ACTORS.admin)).markdown;
  assert.equal(
    (await sc.call<any>("POE-DOC-009", { op: "check", files, current: doc }, ACTORS.admin))
      .upToDate,
    true,
  );
  const drift = await sc.call<any>(
    "POE-DOC-009",
    {
      op: "check",
      files: [{ path: "src/a.ts", text: "process.env.A_ONE; process.env.A_THREE" }],
      current: doc,
    },
    ACTORS.admin,
  );
  assert.deepEqual(
    [drift.undocumented, drift.stale, drift.upToDate],
    [["A_THREE"], ["A_TWO"], false],
  );
  assert.equal(
    (await sc.call<any>("POE-DOC-009", { op: "check", files, current: "" }, ACTORS.admin)).upToDate,
    false,
    "no document is not up to date",
  );
  assert.ok(
    await refused(sc.call("POE-DOC-009", { op: "generate" }, ACTORS.learner)),
    "learner refused",
  );
  const shipped = readFileSync("docs/CONFIGURATION.md", "utf8");
  assert.match(shipped, /POE_SECRET/);
  sc.close();
});

test("POE-DOC-011: a mapping needs a second reviewer, and the trace flags unbuilt, untested, missing and unreviewed features", async () => {
  const sc = await createScratch({ demo: true });
  const none = await sc.call<any>("POE-DOC-011", { op: "trace", registerCsv: CSV }, ACTORS.admin);
  assert.equal(none.ok, false, "nothing mapped is not ok");
  assert.ok(
    await refused(
      sc.call(
        "POE-DOC-011",
        { op: "map", standardId: "S1", requirement: "R1", featureCodes: ["bad"] },
        ACTORS.admin,
      ),
    ),
    "bad code",
  );
  const m = await sc.call<any>(
    "POE-DOC-011",
    {
      op: "map",
      standardId: "S1",
      requirement: "Keep records 5 years",
      featureCodes: ["POE-CORE-010", "POE-X-001", "POE-Y-001", "POE-NO-999"],
    },
    ACTORS.admin,
  );
  const key = m.mapped.requirementKey;
  assert.ok(
    await refused(sc.call("POE-DOC-011", { op: "review", requirementKey: key }, ACTORS.admin)),
    "the recorder cannot review their own mapping",
  );
  let t = await sc.call<any>("POE-DOC-011", { op: "trace", registerCsv: CSV }, ACTORS.admin);
  const text = t.problems.map((p: any) => p.problem).join("|");
  assert.match(text, /POE-X-001 is UNBUILT/);
  assert.match(text, /POE-Y-001 has no passing test/);
  assert.match(text, /POE-NO-999 is not in the feature register/);
  assert.match(text, /not reviewed/);
  await sc.call("POE-DOC-011", { op: "review", requirementKey: key }, ACTORS.admin2);
  t = await sc.call("POE-DOC-011", { op: "trace", registerCsv: CSV }, ACTORS.admin);
  assert.ok(!t.problems.some((p: any) => /not reviewed/.test(p.problem)));
  await sc.call(
    "POE-DOC-011",
    { op: "map", standardId: "S2", requirement: "Other", featureCodes: ["POE-CORE-010"] },
    ACTORS.admin,
  );
  const again = await sc.call<any>(
    "POE-DOC-011",
    {
      op: "map",
      standardId: "S1",
      requirement: "Keep records 5 years",
      featureCodes: ["POE-CORE-010"],
    },
    ACTORS.admin,
  );
  assert.equal(again.mapped.reviewedBy, null, "changing a reviewed mapping clears the review");
  const s = await sc.call<any>(
    "POE-DOC-011",
    {
      op: "trace",
      registerCsv: CSV,
      standards: [
        {
          id: "S3",
          requirementId: "Q",
          verificationStatus: "unverified",
          implementationMapping: [],
        },
      ],
    },
    ACTORS.admin,
  );
  assert.match(JSON.stringify(s.problems), /S3.*unverified/);
  sc.close();
});

test("POE-DOC-012: sources record the edition read; review flags age, superseded-but-cited, and uncited references", async () => {
  const sc = await createScratch({ demo: true });
  const rec = (o: object) =>
    sc.call<any>(
      "POE-DOC-012",
      {
        op: "record",
        title: "Standard",
        publisher: "Body",
        edition: "2024",
        url: "https://example.org/s",
        retrievedOn: "2026-10-01",
        ...o,
      },
      ACTORS.admin,
    );
  assert.ok(await refused(rec({ id: "S1", url: "ftp://x" })), "non-http link");
  assert.ok(await refused(rec({ id: "S1", retrievedOn: "2030-01-01" })), "future date");
  assert.ok(await refused(rec({ id: "S1", edition: " " })), "no edition");
  await rec({ id: "S1", citedBy: ["POE-ADM-015"] });
  await rec({ id: "S2", edition: "2026", retrievedOn: "2024-01-01" });
  assert.ok(
    await refused(
      sc.call("POE-DOC-012", { op: "supersede", id: "S1", supersededBy: "S9" }, ACTORS.admin),
    ),
    "replacement must exist",
  );
  assert.ok(
    await refused(
      sc.call("POE-DOC-012", { op: "supersede", id: "S1", supersededBy: "S1" }, ACTORS.admin),
    ),
  );
  await sc.call("POE-DOC-012", { op: "supersede", id: "S1", supersededBy: "S2" }, ACTORS.admin);
  const r = await sc.call<any>(
    "POE-DOC-012",
    { op: "review", maxAgeDays: 365, knownCitations: ["S1", "S7"] },
    ACTORS.auditor,
  );
  const t = r.problems.map((p: any) => `${p.id}:${p.problem}`).join("|");
  assert.match(t, /S1:superseded by S2 but still cited/);
  assert.match(t, /S2:read \d+ days ago/);
  assert.match(t, /S7:cited but no source/);
  assert.equal(r.ok, false);
  assert.ok(
    await refused(
      sc.call(
        "POE-DOC-012",
        {
          op: "record",
          id: "S5",
          title: "t",
          publisher: "p",
          edition: "e",
          url: "https://x.y",
          retrievedOn: "2026-10-01",
        },
        ACTORS.auditor,
      ),
    ),
    "auditor cannot record",
  );
  sc.close();
});

test("POE-DOC-015: measurement reflects what is stored, and the plan scales with learners and retention and rejects nonsense", async () => {
  const sc = await createScratch({ demo: true });
  const m = await sc.call<any>("POE-DOC-015", { op: "measure" }, ACTORS.admin);
  assert.ok(m.documents > 0 && m.collections > 0);
  const a = await sc.call<any>(
    "POE-DOC-015",
    { op: "plan", learners: 100, retentionYears: 5 },
    ACTORS.admin,
  );
  const b = await sc.call<any>(
    "POE-DOC-015",
    { op: "plan", learners: 1000, retentionYears: 5 },
    ACTORS.admin,
  );
  const c = await sc.call<any>(
    "POE-DOC-015",
    { op: "plan", learners: 100, retentionYears: 10 },
    ACTORS.admin,
  );
  assert.ok(
    b.totalGB > a.totalGB * 5 && c.totalGB > a.totalGB,
    "capacity grows with learners and years",
  );
  assert.equal(a.evidenceGB, Math.round(((100 * 30 * 4) / 1024) * 100) / 100);
  assert.ok(
    await refused(
      sc.call("POE-DOC-015", { op: "plan", learners: -1, retentionYears: 5 }, ACTORS.admin),
    ),
    "negative learners",
  );
  assert.match(
    (await sc.call<any>("POE-DOC-015", { op: "document" }, ACTORS.admin)).markdown,
    /Recommended disk/,
  );
  sc.close();
});

test("POE-DOC-016: dependencies come from the code, unconfigured ones are reported as such, and verify really calls the configured ones", async () => {
  const sc = await createScratch({ demo: true });
  const files = [
    {
      path: "src/backend/services/int/POE-INT-005.ts",
      text: "callIntegration(rt, 'gradebook', {}); loadIntegration(rt, 'vbl')",
    },
    { path: "src/backend/services/tst/POE-TST-011.ts", text: "callIntegration(rt, 'ignored', {})" },
  ];
  assert.deepEqual(
    (await sc.call<any>("POE-DOC-016", { op: "scan", files }, ACTORS.admin)).dependencies.map(
      (d: any) => d.name,
    ),
    ["gradebook", "vbl"],
  );
  const up = await mockHttp((r) =>
    r.path === "/health" ? { body: { ok: true } } : { status: 500, body: {} },
  );
  configureIntegration(sc, "gradebook", up.url);
  const st = await sc.call<any>("POE-DOC-016", { op: "status", files }, ACTORS.admin);
  assert.deepEqual(st.missing, ["vbl"]);
  const v = await sc.call<any>("POE-DOC-016", { op: "verify", files }, ACTORS.admin);
  assert.deepEqual([v.reachable, v.notConfigured, v.unreachable], [1, ["vbl"], []]);
  assert.ok(up.reqs.some((q) => q.path === "/health"));
  const bad = await sc.call<any>(
    "POE-DOC-016",
    { op: "verify", files, healthPath: "/nope" },
    ACTORS.admin,
  );
  assert.deepEqual(bad.unreachable, ["gradebook"]);
  await up.close();
  sc.close();
});

test("POE-DOC-003: with no host files the matrix is unknown; a scan reports evidence per capability and a decision cannot claim a host feature that is absent", async () => {
  const sc = await createScratch({ demo: true });
  assert.equal(
    (await sc.call<any>("POE-DOC-003", { op: "matrix", registerCsv: CSV }, ACTORS.admin)).known,
    false,
  );
  const e = await sc.call<any>("POE-DOC-003", { op: "scan", files: [], save: true }, ACTORS.admin);
  assert.ok(e.rows.every((r: any) => r.host === "unknown"));
  const r = await sc.call<any>(
    "POE-DOC-003",
    { op: "scan", files: FILES, save: true },
    ACTORS.admin,
  );
  const by = Object.fromEntries(r.rows.map((x: any) => [x.id, x]));
  assert.equal(by.gradebook.host, "present");
  assert.equal(by.notifications.host, "present");
  assert.equal(by.vbl.host, "absent");
  assert.deepEqual(by.gradebook.evidence, ["src/gradebook/index.ts"]);
  assert.ok(
    await refused(
      sc.call("POE-DOC-003", { op: "decide", id: "vbl", decision: "reuse-host" }, ACTORS.admin),
    ),
    "cannot reuse what is absent",
  );
  await sc.call(
    "POE-DOC-003",
    { op: "decide", id: "gradebook", decision: "reuse-host" },
    ACTORS.admin,
  );
  const m = await sc.call<any>("POE-DOC-003", { op: "matrix", registerCsv: CSV }, ACTORS.admin);
  assert.equal(m.known, true);
  assert.ok(m.undecided.includes("vbl") && !m.undecided.includes("gradebook"));
  assert.equal(m.rows.find((x: any) => x.id === "vbl").gap, true);
  sc.close();
});
