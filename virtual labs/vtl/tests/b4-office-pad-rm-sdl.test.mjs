// Batch 4: dedicated tests for batch-1 OFF / PAD / RM / SDL features that had none.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

test("OFF-006 diary: overlap detection (touching is not a clash), first common slot, no-slot message", async () => {
  const r = await call("OFF-006");
  assert.equal(r.conflicts.length, 1);
  assert.deepEqual(r.conflicts[0].events, ["E1", "E2"]);
  assert.deepEqual(r.conflicts[0].who, ["MD"]);
  assert.equal(r.conflicts[0].overlap, "600-630 min"); // 10:00-10:30
  assert.deepEqual(r.firstAvailableSlot, { start: "08:00", end: "09:00", room: "Boardroom" });
  const late = await call("OFF-006", {
    request: {
      title: "t",
      date: "2026-10-26",
      durationMin: 60,
      attendees: ["MD", "PA"],
      rooms: ["Boardroom"],
      earliest: "09:00",
    },
  });
  assert.deepEqual(late.firstAvailableSlot, { start: "12:00", end: "13:00", room: "Boardroom" });
  const none = await call("OFF-006", {
    request: {
      title: "t",
      date: "2026-10-26",
      durationMin: 600,
      attendees: ["MD"],
      rooms: ["Boardroom"],
      earliest: "08:00",
    },
  });
  assert.equal(none.firstAvailableSlot, null);
  assert.match(none.message, /No common slot/);
  const room = await call("OFF-006", {
    events: [
      {
        id: "A",
        title: "a",
        date: "2026-10-26",
        start: "09:00",
        end: "10:00",
        attendees: ["X"],
        room: "R",
      },
      {
        id: "B",
        title: "b",
        date: "2026-10-26",
        start: "09:30",
        end: "10:30",
        attendees: ["Y"],
        room: "R",
      },
    ],
  });
  assert.equal(room.conflicts[0].type, "ROOM DOUBLE-BOOKING");
  const touch = await call("OFF-006", {
    events: [
      {
        id: "A",
        title: "a",
        date: "2026-10-26",
        start: "09:00",
        end: "10:00",
        attendees: ["X"],
        room: "R",
      },
      {
        id: "B",
        title: "b",
        date: "2026-10-26",
        start: "10:00",
        end: "11:00",
        attendees: ["X"],
        room: "R",
      },
    ],
  });
  assert.deepEqual(touch.conflicts, []);
  await assert.rejects(
    () =>
      call("OFF-006", {
        events: [
          {
            id: "A",
            title: "a",
            date: "d",
            start: "10:00",
            end: "09:00",
            attendees: [],
            room: "R",
          },
        ],
      }),
    /end must be after start/,
  );
});

test("OFF-021 imprest: expected cash = float - vouchers, difference, only valid vouchers reimbursed, duplicates/limit/authorisation flagged", async () => {
  const v = [
    {
      no: "P1",
      date: "2026-10-01",
      payee: "a",
      amount: 1000,
      category: "Stationery",
      approved: true,
      receipt: true,
    },
    {
      no: "P2",
      date: "2026-10-02",
      payee: "b",
      amount: 2500,
      category: "Cleaning",
      approved: true,
      receipt: true,
    },
    {
      no: "P3",
      date: "2026-10-03",
      payee: "c",
      amount: 500,
      category: "Transport",
      approved: false,
      receipt: true,
    },
    {
      no: "P1",
      date: "2026-10-04",
      payee: "d",
      amount: 0,
      category: "Postage",
      approved: true,
      receipt: true,
    },
  ];
  const r = await call("OFF-021", {
    float: 10000,
    voucherLimit: 2000,
    cashCounted: 6000,
    vouchers: v.slice(0, 3),
  });
  assert.equal(r.totalVouchers, 4000);
  assert.equal(r.cashExpected, 6000);
  assert.equal(r.difference, 0);
  assert.doesNotMatch(r.status, /SHORT|OVER/);
  assert.equal(r.acceptableVouchers, 1000);
  assert.equal(r.reimbursementRequired, 1000);
  assert.equal(r.rejectedForCustodianToRecover, 3000);
  assert.deepEqual(
    r.vouchers.map((x) => x.acceptable),
    [true, false, false],
  );
  assert.ok(r.vouchers[1].flags.some((f) => /exceeds limit 2000/.test(f)));
  assert.ok(r.vouchers[2].flags.some((f) => /not authorised/.test(f)));
  const short = await call("OFF-021", {
    float: 10000,
    voucherLimit: 2000,
    cashCounted: 5700,
    vouchers: v.slice(0, 3),
  });
  assert.equal(short.difference, -300);
  assert.match(short.status, /SHORT by 300/);
  const dup = await call("OFF-021", {
    float: 10000,
    voucherLimit: 2000,
    cashCounted: 6000,
    vouchers: [v[0], v[3]],
  });
  assert.ok(dup.vouchers[1].flags.includes("duplicate voucher number"));
  assert.deepEqual(
    r.journal.map((j) => j.amount),
    [1000, 1000],
  );
});

test("PAD-030 results framework: achievement from baseline to target (both directions), RAG against elapsed time, outcome averages", async () => {
  const mk = (id, outcome, b, t, a) => ({
    id,
    outcome,
    name: id,
    baseline: b,
    target: t,
    actual: a,
    direction: t > b ? "up" : "down",
  });
  const ind = [
    mk("A", "O1", 0, 100, 45),
    mk("B", "O1", 0, 100, 30),
    mk("C", "O2", 0, 100, 29),
    mk("D", "O2", 10, 2, 6),
    mk("E", "O2", 50, 100, 40),
    mk("F", "O3", 0, 10, 12),
  ];
  const r = await call("PAD-030", { elapsedPct: 50, indicators: ind });
  const by = Object.fromEntries(r.indicators.map((x) => [x.id, x]));
  const ach = (b, t, a) => ((a - b) / (t - b)) * 100;
  near(by.A.achievementPct, 45, 0.06);
  near(by.D.achievementPct, ach(10, 2, 6), 0.06);
  near(by.E.achievementPct, -20, 0.06);
  near(by.F.achievementPct, 120, 0.06);
  assert.deepEqual(
    [by.A.rag, by.B.rag, by.C.rag, by.D.rag, by.E.rag, by.F.rag],
    ["GREEN", "AMBER", "RED", "GREEN", "RED", "GREEN"],
  ); // ratio 0.9 green, 0.6 amber, <0.6 red, >=100% green
  assert.equal(by.E.note, "Regression from baseline");
  assert.equal(by.F.note, "Target exceeded");
  assert.deepEqual(r.overall, { green: 3, amber: 1, red: 2 });
  assert.deepEqual(r.managementAction, [
    "C: corrective action plan required",
    "E: corrective action plan required",
  ]);
  near(r.byOutcome.find((o) => o.outcome === "O1").averageAchievementPct, 37.5, 0.06);
  near(r.byOutcome.find((o) => o.outcome === "O2").averageAchievementPct, (29 + 50 - 20) / 3, 0.1);
  await assert.rejects(
    () => call("PAD-030", { indicators: [mk("Z", "O", 5, 5, 5)] }),
    /target equals baseline/,
  );
  const d = await call("PAD-030");
  assert.equal(d.indicators.find((x) => x.id === "I2").achievementPct, 24);
});

test("RM-024 BagIt validation: checksums, Payload-Oxum (octets.files), required metadata, unlisted/missing files, path traversal", async () => {
  const bi = { "Source-Organization": "X", "Bagging-Date": "2026-10-24", "Payload-Oxum": "5.2" },
    files = [
      { path: "data/a.txt", text: "abc" },
      { path: "data/b.txt", text: "de" },
    ],
    man = `${sha("abc")}  data/a.txt\n${sha("de")}  data/b.txt`;
  const ok = await call("RM-024", { bagInfo: bi, payload: files, manifest: man });
  assert.equal(ok.valid, true);
  assert.equal(ok.computedOxum, "5.2");
  assert.deepEqual(ok.issues, []);
  const bad = await call("RM-024", {
    bagInfo: { "Payload-Oxum": "5.2" },
    payload: [{ path: "data/a.txt", text: "abd" }, files[1], { path: "data/c.txt", text: "" }],
    manifest: `${sha("abc")}  data/a.txt\n${sha("de")}  data/b.txt\n${sha("zz")}  data/gone.txt`,
  });
  const msgs = bad.issues.map((x) => x.msg).join("\n");
  assert.equal(bad.valid, false);
  assert.equal(bad.computedOxum, "5.3");
  for (const re of [
    /missing Source-Organization/,
    /missing Bagging-Date/,
    /not in manifest: data\/c.txt/,
    /declares 5.2 but payload is 5.3/,
    /data\/a.txt: CHECKSUM MISMATCH/,
    /data\/gone.txt: MISSING/,
  ])
    assert.match(msgs, re);
  assert.deepEqual(
    bad.fileResults.map((x) => x.status),
    ["CHECKSUM MISMATCH", "OK", "MISSING"],
  );
  const trav = await call("RM-024");
  assert.ok(trav.issues.some((x) => /path traversal/.test(x.msg)));
  assert.equal(trav.valid, false);
  const utf = await call("RM-024", {
    bagInfo: { ...bi, "Payload-Oxum": `${Buffer.byteLength("é")}.1` },
    payload: [{ path: "data/u.txt", text: "é" }],
    manifest: `${sha("é")}  data/u.txt`,
  });
  assert.equal(utf.computedOxum, "2.1");
  assert.equal(utf.valid, true); // octets, not characters
});

test("RM-032 archive climate: excursion runs, durations, peaks, daily swing, compliance %, mould hours and actions", async () => {
  const L = {
      tempMin: 16,
      tempMax: 21,
      rhMin: 30,
      rhMax: 55,
      maxDailyTempSwing: 4,
      maxDailyRhSwing: 10,
      mouldRh: 65,
    },
    T = [20, 22, 23, 20, 15, 20],
    RH = [50, 50, 70, 50, 50, 50];
  const r = await call("RM-032", {
    limits: L,
    readings: T.map((t, h) => ({ hour: h, tempC: t, rh: RH[h] })),
  });
  const t = r.excursions.filter((e) => e.metric === "Temperature");
  assert.deepEqual(
    t.map((e) => [e.dir, e.fromHour, e.toHour, e.peak, e.durationHours]),
    [
      ["above", 1, 2, 23, 2],
      ["below", 4, 4, 15, 1],
    ],
  );
  assert.deepEqual(
    r.excursions
      .filter((e) => e.metric !== "Temperature")
      .map((e) => [e.dir, e.peak, e.durationHours]),
    [["above", 70, 1]],
  );
  assert.equal(r.dailyFluctuation[0].tempSwing, 8);
  assert.equal(r.dailyFluctuation[0].rhSwing, 20);
  assert.equal(r.dailyFluctuation[0].tempSwingOk, false);
  assert.equal(r.mouldRiskHours, 1);
  near(r.compliancePct, (3 / 6) * 100, 0.06);
  assert.ok(
    r.actions.some((a) => /RH high/.test(a)) &&
      r.actions.some((a) => /Mould risk/.test(a)) &&
      r.actions.some((a) => /Temperature high/.test(a)),
  );
  const calm = await call("RM-032", {
    limits: L,
    readings: [18, 19, 18, 19].map((t, h) => ({ hour: h, tempC: t, rh: 45 })),
  });
  assert.deepEqual(calm.excursions, []);
  assert.equal(calm.compliancePct, 100);
  assert.equal(calm.mouldRiskHours, 0);
  assert.deepEqual(calm.actions, []);
});

test("SDL-009 flowchart: structural errors, reachable paths, cyclomatic complexity = decisions + 1 on the connected chart", async () => {
  const d = await call("SDL-009");
  assert.equal(d.valid, false);
  assert.ok(d.issues.some((x) => /Dead end at "orphan"/.test(x.msg)));
  assert.ok(d.issues.some((x) => /Unreachable node "orphan"/.test(x.msg)));
  assert.equal(d.paths.length, 2);
  assert.equal(d.decisions, 1);
  assert.equal(d.cyclomaticComplexity, 2); // regression: an unconnected node must not lower it
  const nodes = [
      { id: "s", type: "start", label: "S" },
      { id: "d1", type: "decision", label: "a?" },
      { id: "d2", type: "decision", label: "b?" },
      { id: "p", type: "process", label: "p" },
      { id: "e", type: "end", label: "E" },
    ],
    ed = [
      ["s", "d1"],
      ["d1", "d2", "Yes"],
      ["d1", "p", "No"],
      ["d2", "p", "Yes"],
      ["d2", "e", "No"],
      ["p", "e"],
    ].map(([from, to, label]) => ({ from, to, label }));
  const two = await call("SDL-009", { nodes, edges: ed });
  assert.equal(two.valid, true);
  assert.equal(two.decisions, 2);
  assert.equal(two.cyclomaticComplexity, 3);
  assert.equal(two.paths.length, 3);
  const loop = await call("SDL-009", {
    nodes: [
      { id: "s", type: "start", label: "S" },
      { id: "a", type: "process", label: "a" },
      { id: "e", type: "end", label: "E" },
    ],
    edges: [
      { from: "s", to: "a" },
      { from: "a", to: "a" },
    ],
  });
  assert.equal(loop.valid, false);
  assert.ok(loop.issues.some((x) => /infinite loop/.test(x.msg)));
  const two2 = await call("SDL-009", {
    nodes: [
      { id: "s", type: "start", label: "S" },
      { id: "t", type: "start", label: "T" },
      { id: "e", type: "end", label: "E" },
    ],
    edges: [
      { from: "s", to: "e" },
      { from: "t", to: "e" },
    ],
  });
  assert.ok(two2.issues.some((x) => /Exactly one Start/.test(x.msg)));
});

test("SDL-015 style checker: each rule fires on its own line, clean code scores 100, score falls as findings accumulate", async () => {
  const d = await call("SDL-015");
  const at = (rule) => d.findings.filter((f) => f.rule === rule).map((f) => f.line);
  assert.deepEqual(at("no-var"), [1, 3]);
  assert.deepEqual(at("eqeqeq"), [4]);
  assert.deepEqual(at("no-console"), [4]);
  assert.deepEqual(at("trailing-space"), [5]);
  assert.deepEqual(at("todo"), [7]);
  assert.deepEqual(at("camelcase"), [1]);
  assert.deepEqual(at("naming"), [2]);
  assert.ok(at("mixed-indent").length >= 1);
  const clean = await call("SDL-015", {
    code: "const total = 1;\nfunction calc(a) {\n  return a === 1;\n}\n",
  });
  assert.equal(clean.score, 100);
  assert.deepEqual(clean.findings, []);
  const long = "x".repeat(130),
    a = await call("SDL-015", { code: `const a = 1;\n// ${long}\n`, maxLine: 100 });
  assert.deepEqual(
    a.findings.map((f) => [f.line, f.rule]),
    [[2, "max-len"]],
  );
  assert.equal(
    (await call("SDL-015", { code: `const a = 1;\n// ${long}\n`, maxLine: 200 })).findings.length,
    0,
  );
  const deep = await call("SDL-015", {
    code: "function f(){\n if(a){\n  if(b){\n   if(c){\n    if(d){\n     g();\n    }\n   }\n  }\n }\n}\n",
  });
  assert.ok(deep.findings.every((f) => f.rule === "max-depth") && deep.findings.length >= 1);
  assert.ok(d.score < clean.score && d.score < deep.score);
});

test("SDL-023 API contract: status semantics, types, required fields, error shape, undocumented endpoints; a conforming trace passes", async () => {
  const d = await call("SDL-023");
  const v = (k) => d.violations.find((x) => x.exchange === k).msg;
  assert.match(v(1), /"id" should be number but is string/);
  assert.match(v(2), /Creation should return 201 Created, got 200/);
  assert.match(v(3), /5xx leaked/);
  assert.match(v(4), /not in the contract/);
  assert.match(v(5), /missing required field "error"/);
  assert.equal(d.compliant, false);
  const contract = [
    {
      method: "GET",
      path: "/a",
      responses: {
        200: { required: ["id"], types: { id: "number" } },
        404: { required: ["error"] },
      },
    },
  ];
  const ok = await call("SDL-023", {
    contract,
    observed: [
      { method: "GET", path: "/a", status: 200, body: { id: 3 } },
      { method: "GET", path: "/a", status: 404, body: { error: "x" } },
    ],
  });
  assert.equal(ok.compliant, true);
  assert.deepEqual(ok.violations, []);
  const miss = await call("SDL-023", {
    contract,
    observed: [{ method: "GET", path: "/a", status: 200, body: {} }],
  });
  assert.match(miss.violations[0].msg, /missing required field "id"/);
});

test("SDL-029 secure-code scan: every rule maps to its CWE on the right line; risk score = 3·high + 2·medium + 1·low; clean code passes", async () => {
  const d = await call("SDL-029");
  const cwe = d.findings.map((f) => f.cwe);
  for (const c of ["CWE-89", "CWE-79", "CWE-338", "CWE-798", "CWE-390"])
    assert.ok(cwe.includes(c), c);
  assert.equal(d.findings.find((f) => f.cwe === "CWE-89").line, 3);
  assert.equal(d.findings.find((f) => f.cwe === "CWE-79").line, 5);
  const m = await call("SDL-029", {
    code: 'eval(x);\nconst h = crypto.createHash("md5");\napp.use(cors());\nfetch("http://example.org/a");\nexec("ls "+dir);',
  });
  assert.deepEqual(
    m.findings.map((f) => [f.line, f.cwe]),
    [
      [1, "CWE-95"],
      [2, "CWE-327"],
      [3, "CWE-942"],
      [4, "CWE-319"],
      [5, "CWE-78"],
    ],
  );
  for (const x of [d, m]) {
    assert.equal(x.riskScore, x.counts.high * 3 + x.counts.medium * 2 + x.counts.low);
    assert.equal(x.counts.high + x.counts.medium + x.counts.low, x.findings.length);
  }
  assert.match(m.verdict, /Not safe/);
  const clean = await call("SDL-029", {
    code: 'const a = 1;\nconst q = db.query("SELECT * FROM t WHERE id = ?", [id]);',
  });
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.riskScore, 0);
  assert.match(clean.verdict, /not a proof/);
});

test("SDL-035 sprint planning: dependencies respected, capacity never exceeded, velocity forecast and blocked items explained", async () => {
  const d = await call("SDL-035");
  const ids = d.sprint.map((s) => s.id);
  assert.deepEqual(ids, ["US1", "US2", "US5", "US4"]);
  assert.equal(d.committedPoints, 15);
  near(d.forecastVelocity, (14 + 16 + 12) / 3, 0.05);
  assert.equal(d.usableCapacity, Math.min(16, Math.round(14 * 1.1)));
  assert.ok(ids.indexOf("US1") < ids.indexOf("US2"));
  assert.deepEqual(
    d.notSelected.map((x) => x.id),
    ["US3"],
  );
  const blocked = await call("SDL-035", {
    backlog: [
      { id: "A", title: "a", points: 20, value: 9, priority: 1 },
      { id: "B", title: "b", points: 2, value: 5, priority: 1, deps: ["A"] },
      { id: "C", title: "c", points: 3, value: 6, priority: 2 },
    ],
    velocityHistory: [8, 8, 8],
    plannedCapacity: 8,
  });
  assert.deepEqual(
    blocked.sprint.map((s) => s.id),
    ["C"],
  );
  assert.match(blocked.notSelected.find((x) => x.id === "B").reason, /blocked by A/);
  assert.match(blocked.notSelected.find((x) => x.id === "A").reason, /does not fit/);
  assert.ok(blocked.warnings.some((w) => /under-filled/.test(w)));
  const over = await call("SDL-035", {
    backlog: [{ id: "A", title: "a", points: 1, value: 1, priority: 1 }],
    velocityHistory: [10, 10, 10],
    plannedCapacity: 40,
  });
  assert.equal(over.usableCapacity, 11);
  assert.ok(over.warnings.some((w) => /exceeds recent velocity/.test(w)));
  const hi = await call("SDL-035", {
    backlog: [
      { id: "L", title: "l", points: 5, value: 5, priority: 1 },
      { id: "H", title: "h", points: 5, value: 20, priority: 1 },
    ],
    velocityHistory: [5, 5, 5],
    plannedCapacity: 5,
  });
  assert.deepEqual(
    hi.sprint.map((s) => s.id),
    ["H"],
  ); // same priority: best value per point first
  await assert.rejects(
    () =>
      call("SDL-035", {
        backlog: [{ id: "A", title: "a", points: 1, value: 1, priority: 1, deps: ["ZZ"] }],
      }),
    /unknown ZZ/,
  );
});

test("SDL-043 secret scan: each secret class found and redacted, no secret value leaks, .gitignore forms judged correctly", async () => {
  const d = await call("SDL-043");
  assert.deepEqual(
    d.findings.map((f) => [f.file, f.line, f.type]),
    [
      ["config.js", 1, "AWS access key id"],
      ["config.js", 2, "Credential assignment"],
      ["config.js", 3, "Credential assignment"],
    ],
  );
  assert.deepEqual(d.unprotectedEnvFiles, [".env"]);
  const dump = JSON.stringify(d);
  for (const s of ["AKIAIOSFODNN7EXAMPLE", "sk_test_51Habcdefghijklmnop123456", "hunter2hunter2"])
    assert.ok(!dump.includes(s), "leaked " + s);
  const k = await call("SDL-043", {
    files: [
      { path: "k.pem", content: "-----BEGIN RSA PRIVATE KEY-----\nMIIB\n" },
      {
        path: "t.js",
        content:
          'const t = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk";\nconst x = "Zx9Qw3Lk8Vb2Nm7Rt5Yp1Hs6Df4Jg0Ca";',
      },
      { path: "n.js", content: 'const s = "just a normal string here";' },
    ],
    gitignore: "",
  });
  assert.deepEqual(
    k.findings.map((f) => f.type),
    ["Private key", "JWT", "High-entropy literal"],
  );
  const prot = async (g) =>
    (
      await call("SDL-043", {
        gitignore: g,
        files: [
          { path: ".env", content: "A=1" },
          { path: "cfg/.env.local", content: "A=1" },
        ],
      })
    ).unprotectedEnvFiles;
  assert.deepEqual(await prot(".env"), ["cfg/.env.local"]);
  assert.deepEqual(await prot("/.env"), ["cfg/.env.local"]);
  assert.deepEqual(await prot(".env*"), []);
  assert.deepEqual(await prot("# .env"), [".env", "cfg/.env.local"]);
  assert.deepEqual(await prot("*.log"), [".env", "cfg/.env.local"]);
});

test("SDL-053 traceability matrix: states, coverage %, priority-weighted verified % (must 3, should 2, could 1), orphan tests", async () => {
  const d = await call("SDL-053");
  assert.deepEqual(
    d.matrix.map((m) => m.state),
    ["VERIFIED", "COVERED_BUT_FAILING", "UNCOVERED", "UNCOVERED"],
  );
  assert.equal(d.coveragePct, 50);
  assert.equal(d.verifiedPct, 25);
  near(d.weightedVerifiedPct, (3 / 9) * 100, 0.06);
  assert.deepEqual(d.uncovered, ["R3", "R4"]);
  assert.deepEqual(d.failingOnly, ["R2"]);
  assert.deepEqual(
    d.orphanTests.map((o) => o.test),
    ["T3", "T4"],
  );
  assert.match(d.orphanTests[0].problem, /unknown requirement R9/);
  const r = await call("SDL-053", {
    requirements: [
      { id: "A", text: "a", priority: "must" },
      { id: "B", text: "b", priority: "should" },
      { id: "C", text: "c", priority: "could" },
    ],
    tests: [
      { id: "T1", covers: ["A", "C"], status: "pass" },
      { id: "T2", covers: ["B"], status: "fail" },
    ],
  });
  assert.equal(r.coveragePct, 100);
  near(r.verifiedPct, (2 / 3) * 100, 0.06);
  near(r.weightedVerifiedPct, ((3 + 1) / 6) * 100, 0.06);
  assert.deepEqual(r.failingOnly, ["B"]);
  assert.deepEqual(r.orphanTests, []);
});
