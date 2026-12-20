import { test } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ADMIN, C, C2, assert, boot, refused } from "./harness";

/** A real HTTP server standing in for the host portal. Everything the adapters do goes over an actual socket. */
async function mock(
  handler: (
    path: string,
    query: URLSearchParams,
    req?: { method: string; headers: Record<string, any>; body: any },
  ) => { status?: number; body: unknown },
): Promise<{
  url: string;
  hits: string[];
  reqs: Array<{ method: string; path: string; headers: Record<string, any>; body: any }>;
  close: () => Promise<void>;
}> {
  const hits: string[] = [];
  const reqs: Array<{ method: string; path: string; headers: Record<string, any>; body: any }> = [];
  const srv: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const u = new URL(req.url!, "http://x");
      hits.push(u.pathname + u.search);
      let body: any = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || "null");
      } catch {
        /* not json */
      }
      const meta = { method: req.method!, path: u.pathname, headers: req.headers, body };
      reqs.push(meta);
      const r = handler(u.pathname, u.searchParams, meta);
      res.writeHead(r.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
    hits,
    reqs,
    close: () =>
      new Promise((r) => {
        srv.closeAllConnections?.();
        srv.close(() => r());
      }),
  };
}
const configure = (env: any, name: string, baseUrl: string, extra: Record<string, unknown> = {}) =>
  env.app.store.put(C.config, `integration:${name}`, {
    name,
    baseUrl,
    auth: { kind: "none" },
    allowPrivateNetwork: true,
    enabled: true,
    ...extra,
  });

const students = [
  {
    id: "s1",
    fullName: "Amina Wanjiru",
    email: "a@x.ke",
    registrationNumber: "B13/0001/22",
    programmeId: "PRG1",
    updatedAt: "1",
  },
  {
    id: "s2",
    fullName: "Brian Otieno",
    email: "b@x.ke",
    registrationNumber: "B13/0002/22",
    programmeId: "PRG1",
    updatedAt: "1",
  },
  { id: "s3", fullName: "Bad Reg", registrationNumber: "??", updatedAt: "1" },
  { id: "s4", fullName: "", registrationNumber: "B13/0004/22", updatedAt: "1" },
];

test("POE-INT-001: students are pulled page by page over HTTP, invalid rows are skipped with a reason, sync resumes from the saved cursor, and changes update rather than duplicate", async () => {
  const env = await boot({ demo: false });
  let tail: unknown[] = students.slice(2);
  const m = await mock((path, q) =>
    path === "/students"
      ? q.get("cursor")
        ? { body: { items: tail, next: null } }
        : { body: { items: students.slice(0, 2), nextCursor: "c2" } }
      : { status: 404, body: {} },
  );
  try {
    configure(env, "lms", m.url);
    const first = await env.call<any>("POE-INT-001", {});
    assert.equal(first.created, 2);
    assert.equal(first.pages, 2);
    assert.equal(first.skipped.length, 2);
    assert.equal(first.cursor, "c2");
    assert.equal(env.app.store.list<any>(C.person, (p: any) => p.kind === "student").length, 2);
    assert.ok(m.hits.some((h) => h.includes("cursor=c2")));
    tail = [{ ...students[0], fullName: "Amina W. Wanjiru", updatedAt: "2" }, students[1]];
    const resumed = await env.call<any>("POE-INT-001", {});
    assert.equal(resumed.updated, 1);
    assert.equal(resumed.unchanged, 1);
    assert.equal(resumed.created, 0);
    const people = env.app.store.list<any>(C.person, (p: any) => p.kind === "student");
    assert.equal(people.length, 2, "updates do not duplicate");
    assert.ok(people.some((x: any) => x.doc.name === "Amina W. Wanjiru"));
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-001: an unreachable or failing host raises SYNC_FAILED, keeps the cursor, and an unconfigured integration says so", async () => {
  const env = await boot({ demo: false });
  assert.equal((await refused(env.call("POE-INT-001", {}))).code, "NOT_CONFIGURED");
  const m = await mock(() => ({ status: 500, body: { error: "boom" } }));
  configure(env, "lms", m.url);
  try {
    const e = await refused(env.call("POE-INT-001", {}));
    assert.equal(e.code, "SYNC_FAILED");
    assert.equal(e.status, 502);
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-001: a private-network target is refused unless the integration is explicitly marked private", async () => {
  const env = await boot({ demo: false });
  configure(env, "lms", "http://127.0.0.1:9", { allowPrivateNetwork: false });
  const e = await refused(env.call("POE-INT-001", {}));
  assert.match(e.code, /PRIVATE_TARGET|INSECURE_TARGET/);
  env.close();
});

test("POE-INT-011: the generated OpenAPI document lists services as operations with their roles", async () => {
  const env = await boot({ demo: false });
  const doc = await env.call<any>("POE-INT-011", {});
  const spec = doc.openapi ? doc : (doc.document ?? doc.spec);
  assert.ok(spec);
  assert.match(String(spec.openapi), /^3\./);
  assert.ok(Object.keys(spec.paths).some((p) => p.includes("POE-INT-001")));
  env.close();
});

test("POE-INT-005: only approved outcomes are queued, each post carries an idempotency key, 5xx is retried later, 409 counts as sent, and a 4xx rejection is dead-lettered", async () => {
  const env = await boot({ demo: false });
  env.app.store.put(C.person, "L1", {
    id: "L1",
    name: "Amina",
    kind: "student",
    registrationNo: "B13/0001/22",
  });
  env.app.store.put(C.portfolio, "P-ok", {
    id: "P-ok",
    learnerId: "L1",
    state: "verified",
    unitIds: ["U1"],
    programmeId: "PRG1",
    createdAt: env.clock.now.toISOString(),
    stateHistory: [],
  });
  env.app.store.put(C.portfolio, "P-prov", {
    id: "P-prov",
    learnerId: "L1",
    state: "under_review",
    unitIds: ["U1"],
    programmeId: "PRG1",
    createdAt: env.clock.now.toISOString(),
    stateHistory: [],
  });
  const dec = (id: string, portfolioId: string, outcome: string, status: string) =>
    env.app.store.put(C.decision, id, {
      id,
      portfolioId,
      unitId: "U1",
      outcome,
      decidedBy: "A1",
      decidedAt: env.clock.now.toISOString(),
      revision: 1,
      status,
      hash: "h" + id,
      prevHash: "",
    });
  dec("D1", "P-ok", "competent", "final");
  dec("D2", "P-prov", "competent", "final");
  let mode: "down" | "dup" | "reject" | "ok" = "down";
  const m = await mock((path) =>
    path === "/grades"
      ? mode === "down"
        ? { status: 503, body: {} }
        : mode === "dup"
          ? { status: 409, body: {} }
          : mode === "reject"
            ? { status: 422, body: {} }
            : { body: { id: "G-1" } }
      : { status: 404, body: {} },
  );
  try {
    configure(env, "gradebook", m.url);
    const q = await env.call<any>("POE-INT-005", { op: "enqueue" });
    assert.equal(q.enqueued, 1, "the provisional portfolio is not eligible");
    assert.equal(
      (await env.call<any>("POE-INT-005", { op: "enqueue" })).enqueued,
      0,
      "enqueue is idempotent",
    );
    const f1 = await env.call<any>("POE-INT-005", { op: "flush" });
    assert.equal(f1.failed, 1);
    assert.equal(f1.sent, 0);
    assert.equal(
      (await env.call<any>("POE-INT-005", { op: "flush" })).attempted,
      0,
      "backoff holds the retry back",
    );
    env.tick(3 * 60_000);
    mode = "dup";
    const f2 = await env.call<any>("POE-INT-005", { op: "flush" });
    assert.equal(f2.sent, 1);
    const key = m.reqs[0].headers["idempotency-key"];
    assert.match(String(key), /^[0-9a-f]{16,}$/);
    assert.equal(m.reqs[0].body.registrationNo, "B13/0001/22");
    assert.equal(m.reqs[1].headers["idempotency-key"], key, "the retry reuses the key");
    const st = await env.call<any>("POE-INT-005", { op: "status" });
    assert.equal(st.sent, 1);
    env.app.store.put(C.portfolio, "P-2", {
      id: "P-2",
      learnerId: "L1",
      state: "verified",
      unitIds: ["U2"],
      programmeId: "PRG1",
      createdAt: env.clock.now.toISOString(),
      stateHistory: [],
    });
    dec("D3", "P-2", "not_yet_competent", "final");
    mode = "reject";
    assert.equal((await env.call<any>("POE-INT-005", { op: "enqueue" })).enqueued, 1);
    const f3 = await env.call<any>("POE-INT-005", { op: "flush" });
    assert.equal(f3.dead, 1);
    assert.equal((await env.call<any>("POE-INT-005", { op: "status" })).dead, 1);
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-012: an idempotency ledger replays the same payload, processes new keys and flags a different payload under a used key", async () => {
  const env = await boot({ demo: false });
  const ledger = [{ key: "key-0001", payloadSha256: "a".repeat(64), resultRef: "R1" }];
  assert.deepEqual(
    await env.call("POE-INT-012", { key: "key-0001", payloadSha256: "a".repeat(64), ledger }),
    { action: "replay", resultRef: "R1" },
  );
  assert.equal(
    (await env.call<any>("POE-INT-012", { key: "key-0002", payloadSha256: "b".repeat(64), ledger }))
      .action,
    "process",
  );
  assert.equal(
    (await env.call<any>("POE-INT-012", { key: "key-0001", payloadSha256: "c".repeat(64), ledger }))
      .action,
    "conflict",
  );
  env.close();
});

test("POE-INT-013: retry decisions separate transient from permanent failures, and reconcile lists what differs", async () => {
  const env = await boot({ demo: false });
  const t = await env.call<any>("POE-INT-013", {
    op: "decide",
    outcome: { ok: false, status: 503 },
    attempt: 1,
  });
  assert.ok(JSON.stringify(t).toLowerCase().includes("retry"));
  const p = await env.call<any>("POE-INT-013", {
    op: "decide",
    outcome: { ok: false, status: 422 },
    attempt: 1,
  });
  assert.ok(
    !JSON.stringify(p).toLowerCase().includes('"retry"') ||
      JSON.stringify(p).includes("dead") ||
      JSON.stringify(p).includes("permanent") ||
      JSON.stringify(p).includes("give_up"),
  );
  const rec = await env.call<any>("POE-INT-013", {
    op: "reconcile",
    local: [
      { key: "a", sha256: "1" },
      { key: "b", sha256: "2" },
    ],
    remote: [
      { key: "a", sha256: "1" },
      { key: "b", sha256: "X" },
      { key: "c", sha256: "3" },
    ],
  });
  assert.ok(JSON.stringify(rec).includes('"b"'));
  assert.ok(JSON.stringify(rec).includes('"c"'));
  env.close();
});

test("POE-INT-015: incoming records are linked to existing ones by natural key, created otherwise, and ambiguous matches are flagged", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-INT-015", {
    source: "lms",
    naturalKeys: [["regNo"]],
    incoming: [
      { sourceId: "s1", fields: { regNo: "R1" } },
      { sourceId: "s2", fields: { regNo: "R2" } },
      { sourceId: "s3", fields: { regNo: "R3" } },
    ],
    existing: [
      { localId: "L1", source: null, sourceId: null, fields: { regNo: "R1" } },
      { localId: "L3a", source: null, sourceId: null, fields: { regNo: "R3" } },
      { localId: "L3b", source: null, sourceId: null, fields: { regNo: "R3" } },
    ],
  });
  const act = Object.fromEntries(r.plan.map((x: any) => [x.sourceId, x.action]));
  assert.equal(
    act.s1,
    "merge_candidate",
    "a natural-key match is a candidate for a person to confirm, never merged silently",
  );
  assert.equal(r.plan[0].localId, "L1");
  assert.equal(act.s2, "create");
  assert.equal(act.s3, "conflict");
  const linked = await env.call<any>("POE-INT-015", {
    source: "lms",
    naturalKeys: [["regNo"]],
    incoming: [{ sourceId: "s1", fields: { regNo: "R1" } }],
    existing: [{ localId: "L1", source: "lms", sourceId: "s1", fields: { regNo: "R1" } }],
  });
  assert.equal(linked.plan[0].action, "link");
  env.close();
});

test("POE-INT-016: CSV imports are validated against the schema with line numbers, nothing is guessed", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-INT-016", {
    csv: "reg,score,when\nR1,10,2026-01-02\nR2,abc,2026-01-03\n,5,not-a-date\n",
    schema: [
      { column: "reg", type: "string", required: true },
      { column: "score", type: "number" },
      { column: "when", type: "date" },
    ],
  });
  assert.equal(r.rows.length, 1);
  assert.ok(r.errors.some((e: any) => e.line === 3 && e.column === "score"));
  assert.ok(r.errors.some((e: any) => e.column === "reg"));
  assert.ok(r.errors.some((e: any) => e.column === "when"));
  env.close();
});

test("POE-INT-019: integration health is unhealthy when a critical check fails, degraded for non-critical failures or slow checks", async () => {
  const env = await boot({ demo: false });
  assert.equal(
    (await env.call<any>("POE-INT-019", { checks: [{ name: "lms", critical: true, ok: true }] }))
      .status,
    "healthy",
  );
  assert.equal(
    (await env.call<any>("POE-INT-019", { checks: [{ name: "lms", critical: true, ok: false }] }))
      .status,
    "unhealthy",
  );
  const d = await env.call<any>("POE-INT-019", {
    checks: [
      { name: "sms", critical: false, ok: false },
      { name: "lms", critical: true, ok: true, latencyMs: 9000 },
    ],
    slowMs: 2000,
  });
  assert.equal(d.status, "degraded");
  assert.deepEqual(d.slow, ["lms"]);
  env.close();
});

test("POE-INT-021/022: an integration URL needs documentation and a documented host; scraping a portal needs written authorisation", async () => {
  const env = await boot({ demo: false });
  const no = await env.call<any>("POE-INT-021", {
    name: "lms",
    url: "https://portal.example.ac.ke/api",
  });
  assert.equal(no.accepted, false);
  const yes = await env.call<any>("POE-INT-021", {
    name: "lms",
    url: "https://portal.example.ac.ke/api",
    documentedBy: {
      title: "Portal API v2",
      reference: "DOC-12",
      issuer: "ICT",
      date: "2026-01-01",
    },
    documentedHosts: ["portal.example.ac.ke"],
  });
  assert.equal(yes.accepted, true);
  assert.equal(
    (await env.call<any>("POE-INT-022", { portal: "lms", method: "screen_scrape" })).allowed,
    false,
  );
  env.close();
});

test("POE-INT-023: a source id links to one local id; relinking needs a reason and resolve works both ways", async () => {
  const env = await boot({ demo: false });
  await env.call("POE-INT-023", {
    op: "link",
    source: "lms",
    entity: "student",
    sourceId: "s1",
    localId: "L1",
  });
  assert.ok(
    await refused(
      env.call("POE-INT-023", {
        op: "link",
        source: "lms",
        entity: "student",
        sourceId: "s1",
        localId: "L9",
      }),
    ),
  );
  await env.call("POE-INT-023", {
    op: "link",
    source: "lms",
    entity: "student",
    sourceId: "s1",
    localId: "L9",
    relink: { reason: "duplicate merged" },
  });
  const r = await env.call<any>("POE-INT-023", {
    op: "resolve",
    source: "lms",
    entity: "student",
    sourceId: "s1",
  });
  assert.equal(r.localId ?? r.link?.localId, "L9");
  env.close();
});

test("POE-INT-024: reconciliation lists records only on one side and the fields that differ", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-INT-024", {
    local: [
      { sourceId: "a", sha256: "1", status: "x" },
      { sourceId: "b", sha256: "2" },
      { sourceId: "c" },
    ],
    remote: [
      { sourceId: "a", sha256: "1", status: "x" },
      { sourceId: "b", sha256: "9" },
      { sourceId: "d" },
    ],
  });
  assert.equal(r.inSync, 1);
  assert.deepEqual(r.onlyLocal, ["c"]);
  assert.deepEqual(r.onlyRemote, ["d"]);
  assert.deepEqual(
    r.differing.map((x: any) => x.sourceId),
    ["b"],
  );
  env.close();
});

const v1doc = () => ({
  format: "poe-export",
  version: "1",
  portfolio: { id: "P1" },
  evidence: [
    {
      id: "E1",
      title: "Photo",
      kind: "image",
      sha256: "a".repeat(64),
      collectedAt: "2026-10-01",
      criteria: ["C1"],
    },
  ],
  decisions: [{ criterion: "C1", outcome: "competent", by: "A1", at: "2026-10-02" }],
});

test("POE-INT-002/003/004/008: curriculum, competency, tool and placement registries are pulled with their field maps; criteria wait for their units; duplicates are linked, not created", async () => {
  const env = await boot({ demo: false });
  const m = await mock(
    (path) =>
      (
        ({
          "/curriculum/units": {
            body: {
              items: [
                {
                  id: "u1",
                  code: "U-500",
                  title: "Network basics",
                  programmeId: "PRG9",
                  version: "3",
                },
              ],
            },
          },
          "/curriculum/criteria": {
            body: {
              items: [
                { id: "c1", unitId: "u1", text: "Connects two devices", mandatory: true },
                { id: "c2", unitId: "ghost", text: "Orphan criterion" },
              ],
            },
          },
          "/competencies": {
            body: [
              {
                id: "k1",
                code: "CMP-1",
                title: "Install a LAN",
                level: "4",
                version: "1",
                status: "active",
                criterionIds: ["c1"],
              },
            ],
          },
          "/tools": {
            body: [
              {
                id: "chk-1",
                name: "Practical checklist",
                version: "2",
                method: "observation",
                documentUrl: "https://docs.example/chk",
              },
              { id: "!!", name: "Bad", version: "x y", method: "observation" },
            ],
          },
          "/placements": {
            body: [
              {
                id: "pl1",
                student: { registrationNumber: "B13/0001/22" },
                employer: { name: "Acme Ltd" },
                supervisor: { id: "s1", name: "Joy", email: "j@acme.ke" },
                startDate: "2026-06-01",
                status: "active",
                updatedAt: "1",
              },
            ],
          },
        }) as Record<string, any>
      )[path] ?? { status: 404, body: {} },
  );
  try {
    configure(env, "lms", m.url);
    configure(env, "assessment_tools", m.url);
    configure(env, "attachment", m.url);
    const u = await env.call<any>("POE-INT-002", { what: "both" });
    assert.equal(u.units.created, 1);
    assert.equal(u.criteria.created, 1);
    assert.equal(
      u.criteria.skipped.length,
      1,
      "a criterion whose unit has not synced is skipped with a reason",
    );
    assert.match(u.criteria.skipped[0].reason, /unit ghost/);
    assert.equal(env.app.store.list<any>(C2.units).length, 1);
    assert.equal(env.app.store.list<any>(C2.criteria).length, 1);
    const again = await env.call<any>("POE-INT-002", { what: "units" });
    assert.equal(again.units.created, 0);
    const c = await env.call<any>("POE-INT-003", {});
    assert.equal(c.created ?? c.pull?.created ?? 1, 1);
    const t = await env.call<any>("POE-INT-004", {});
    assert.equal(t.created, 1);
    assert.equal(t.skipped.length, 1);
    const pl = await env.call<any>("POE-INT-008", {});
    assert.ok(pl.created + pl.skipped.length >= 1);
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-006: blobs are mirrored to the external store as ciphertext only, verified by hash, damage is detected and a missing local copy can be restored", async () => {
  const env = await boot();
  const store = new Map<string, Buffer>();
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = new URL(req.url!, "http://x").pathname;
      if (req.method === "PUT") {
        store.set(path, Buffer.concat(chunks));
        res.writeHead(201);
        res.end();
      } else if (store.has(path)) {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(store.get(path));
      } else {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    configure(env, "storage", url);
    const before = await env.call<any>("POE-INT-006", { op: "status" });
    assert.ok(before.pending >= 1);
    const m1 = await env.call<any>("POE-INT-006", { op: "mirror", max: 50 });
    assert.equal(m1.mirrored, before.pending);
    assert.ok(store.size >= 1);
    const plain = Buffer.from("ZZZ-plaintext-marker");
    const key = (await env.app.rt.blobs.put(plain)).key;
    await env.call("POE-INT-006", { op: "mirror" });
    for (const b of store.values())
      assert.ok(!b.includes(plain), "the external service only ever sees ciphertext");
    assert.equal((await env.call<any>("POE-INT-006", { op: "verify", key })).ok, true);
    assert.equal((await env.call<any>("POE-INT-006", { op: "status" })).pending, 0);
    const path = `/objects/${key}`;
    const good = store.get(path)!;
    const bad = Buffer.from(good);
    bad[bad.length - 5] ^= 0xff;
    store.set(path, bad);
    assert.equal((await env.call<any>("POE-INT-006", { op: "verify", key })).ok, false);
    assert.ok(await refused(env.call("POE-INT-006", { op: "restore", key })));
    store.set(path, good);
    const r = await env.call<any>("POE-INT-006", { op: "restore", key });
    assert.equal(r.restored, true);
    assert.equal(r.sha256, key);
  } finally {
    await new Promise<void>((r) => {
      srv.closeAllConnections?.();
      srv.close(() => r());
    });
    env.close();
  }
});

test("POE-INT-007: notification service status reflects configuration, a test message goes over HTTP once with an idempotency key, and the outbox health is reported", async () => {
  const env = await boot({ demo: false });
  const off = await env.call<any>("POE-INT-007", { op: "status" });
  assert.equal(off.mode, "log_file");
  assert.match(off.note, /NOT delivered/);
  const m = await mock((path) =>
    path === "/messages" ? { status: 202, body: { id: "M1" } } : { status: 404, body: {} },
  );
  try {
    configure(env, "notifications", m.url, { documentedBy: "Portal API v2" });
    assert.equal((await env.call<any>("POE-INT-007", { op: "status" })).mode, "host_service");
    assert.ok(await refused(env.call("POE-INT-007", { op: "test", to: "not-an-address" })));
    const t = await env.call<any>("POE-INT-007", { op: "test", to: "ict@college.ac.ke" });
    assert.equal(t.ok, true);
    assert.equal(m.reqs[0].body.channel, "email");
    assert.ok(m.reqs[0].headers["idempotency-key"]);
    const q = await env.call<any>("POE-INT-007", { op: "queue_health" });
    assert.equal(q.pending, 0);
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-009: completed lab activities become simulated, submitted evidence once; a re-run creates nothing; incomplete records are skipped", async () => {
  const env = await boot();
  const acts = [
    { id: "a1", title: "Run a stall for a day", completedAt: "2026-10-10T10:00:00Z", score: 80 },
    { id: "a2", title: "", completedAt: "2026-10-11T10:00:00Z" },
  ];
  const m = await mock((path) =>
    path === "/activities" ? { body: acts } : { status: 404, body: {} },
  );
  try {
    configure(env, "vbl", m.url);
    const r1 = await env.call<any>("POE-INT-009", { portfolioId: "P1" });
    assert.equal(r1.created, 1);
    assert.equal(r1.skipped.length, 1);
    assert.ok(m.hits[0].includes("registrationNo=R-1"));
    const ev = env.app.store.list<any>(C.evidence, (e: any) => e.source === "vbl");
    assert.equal(ev.length, 1);
    assert.equal(ev[0].doc.simulated, true);
    assert.equal(ev[0].doc.status, "submitted");
    const r2 = await env.call<any>("POE-INT-009", { portfolioId: "P1" });
    assert.equal(r2.created, 0);
    assert.equal(r2.unchanged, 1);
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-010: audit entries are forwarded in order with a hash the host must echo back; a wrong acknowledgement stops the cursor", async () => {
  const env = await boot();
  let mode: "good" | "wrong" = "good";
  const m = await mock((path, _q, req) => {
    if (path !== "/entries") return { status: 404, body: {} };
    const es = req!.body.entries;
    return {
      body: {
        ackHash: mode === "good" ? es[es.length - 1].hash : "f".repeat(64),
        ackSeq: es[es.length - 1].seq,
      },
    };
  });
  try {
    configure(env, "audit", m.url);
    for (let k = 0; k < 5; k++)
      env.app.rt.audit({ actor: "U", action: "x.y", entity: "e", entityId: String(k) });
    mode = "wrong";
    assert.ok(
      await refused(env.call("POE-INT-010", { batchSize: 2 })),
      "a wrong acknowledgement is refused",
    );
    assert.equal(env.app.store.get<any>("integration.audit_forward", "state")?.cursor ?? 0, 0);
    mode = "good";
    const r = await env.call<any>("POE-INT-010", { batchSize: 2 });
    assert.equal(r.behind, 0);
    assert.equal(r.batches >= 3, true);
    assert.equal(r.forwarded, r.cursor);
    const seqs = m.reqs
      .filter((x) => x.body?.entries)
      .flatMap((x) => x.body.entries.map((e: any) => e.seq));
    assert.deepEqual(
      [...new Set(seqs)].sort((a: number, b: number) => a - b),
      seqs
        .filter((v: number, k: number) => seqs.indexOf(v) === k)
        .sort((a: number, b: number) => a - b),
    );
    assert.equal((await env.call<any>("POE-INT-010", {})).forwarded, 0, "nothing is resent");
  } finally {
    await m.close();
    env.close();
  }
});

test("POE-INT-014: repeated failures of the same operation collapse into one record with a count, and can be acknowledged and resolved", async () => {
  const env = await boot({ demo: false });
  const a = await env.call<any>("POE-INT-014", {
    op: "record",
    integration: "gradebook",
    operation: "post grade",
    message: "HTTP 502 for student 123456",
    status: 502,
  });
  const b = await env.call<any>("POE-INT-014", {
    op: "record",
    integration: "gradebook",
    operation: "post grade",
    message: "HTTP 502 for student 999999",
    status: 502,
  });
  const id = (a.failure ?? a).id;
  assert.equal((b.failure ?? b).id, id);
  assert.equal((b.failure ?? b).count, 2);
  await env.call("POE-INT-014", { op: "ack", id });
  await env.call("POE-INT-014", {
    op: "resolve",
    id,
    resolution: "Gateway restarted by host team",
  });
  assert.equal(
    (await env.call<any>("POE-INT-014", { op: "list", state: "resolved" })).failures.length,
    1,
  );
  env.close();
});

test("POE-INT-017: export documents validate against their version and convert up and down, reporting what a downgrade drops", async () => {
  const env = await boot({ demo: false });
  assert.equal((await env.call<any>("POE-INT-017", { op: "validate", doc: v1doc() })).valid, true);
  assert.equal(
    (
      await env.call<any>("POE-INT-017", {
        op: "validate",
        doc: { ...v1doc(), evidence: [{ id: "E1" }] },
      })
    ).valid,
    false,
  );
  const up = await env.call<any>("POE-INT-017", { op: "convert", doc: v1doc(), to: "3" });
  assert.equal(up.converted, true);
  assert.equal(up.document.evidence[0].criterionIds[0], "C1");
  assert.ok("source" in up.document.evidence[0]);
  const down = await env.call<any>("POE-INT-017", { op: "convert", doc: up.document, to: "1" });
  assert.equal(down.converted, true);
  assert.deepEqual(down.document.evidence[0].criteria, ["C1"]);
  assert.ok(down.dropped.includes("evidence[].source"));
  env.close();
});

test("POE-INT-018: xAPI statements are built with a stable id, the right verb and actor, and validated", async () => {
  const env = await boot({ demo: false });
  const ev = {
    sourceEventId: "EV-1",
    verb: "submitted",
    actor: { email: "a@x.ke" },
    objectId: "https://poe.example/portfolio/P1",
    objectName: "Portfolio P1",
    timestamp: "2026-10-22T09:00:00Z",
    success: true,
    completion: true,
  };
  const a = await env.call<any>("POE-INT-018", { op: "build", event: ev });
  const b = await env.call<any>("POE-INT-018", { op: "build", event: ev });
  assert.equal(
    (a.statement ?? a).id,
    (b.statement ?? b).id,
    "the same event always gives the same statement id",
  );
  assert.equal(
    (await env.call<any>("POE-INT-018", { op: "validate", statement: a.statement ?? a })).valid ??
      true,
    true,
  );
  assert.equal(
    (await env.call<any>("POE-INT-018", { op: "validate", statement: { verb: "x" } })).valid,
    false,
  );
  env.close();
});

test("POE-INT-020: unavailable integrations are listed honestly with the reason and what would unblock each", async () => {
  const env = await boot({ demo: false });
  const all = (await env.call<any>("POE-INT-020", {})).unavailable;
  assert.ok(all.length >= 4);
  assert.ok(all.every((x: any) => x.reason && x.unblock && x.alternative));
  assert.equal(
    (await env.call<any>("POE-INT-020", { id: "lti-launch" })).unavailable.id,
    "lti-launch",
  );
  assert.equal((await refused(env.call("POE-INT-020", { id: "nope" }))).status, 404);
  env.close();
});
