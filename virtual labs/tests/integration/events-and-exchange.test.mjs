import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startStack, envelope as env, evId } from "../helpers/stack.mjs";
import { verifyBody } from "../../shared/utilities/sig.mjs";
let S,
  ses = {},
  id = {};
before(async () => {
  S = await startStack();
  for (const u of ["student", "trainer", "assessor", "admin", "root"]) {
    ses[u] = (await S.login(`${u}@demo.test`)).json;
    id[u] = ses[u].unified.unified_id;
  }
});
after(async () => {
  await S.stop();
});
const A = (u) => ses[u].vbl.token;
const res = (r) => `${r.status} ${JSON.stringify(r.json)}`;

test("signed event is accepted (202); same event again is a duplicate (200) and not stored twice", async () => {
  const e = env("notification.created", {
    dedupe_key: "n-1",
    unified_id: id.student,
    title: "Lab opens Monday",
  });
  const a = await S.publish("vbl", e);
  assert.equal(a.status, 202, res(a));
  assert.equal(a.json.duplicate, false);
  const b = await S.publish("vbl", e, { ts: Math.floor(Date.now() / 1000) + 1 });
  assert.equal(b.status, 200, res(b));
  assert.equal(b.json.duplicate, true);
  assert.equal(b.json.seq, a.json.seq);
  assert.equal(S.gw.store.get("SELECT COUNT(*) n FROM events WHERE event_id=?", e.event_id).n, 1);
});
test("same event_id with different content is a conflict, never silently overwritten", async () => {
  const e = env("notification.created", {
    dedupe_key: "n-2",
    unified_id: id.student,
    title: "One",
  });
  assert.equal((await S.publish("vbl", e)).status, 202);
  const r = await S.publish("vbl", { ...e, data: { ...e.data, title: "Two" } });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "event_id_conflict");
});
test("notifications are not duplicated when the same logical notification arrives under different event ids", async () => {
  const mk = (source) =>
    env(
      "notification.created",
      { dedupe_key: "exam-reminder-77", unified_id: id.student, title: "Exam tomorrow" },
      { source },
    );
  const r1 = await S.publish("vbl", mk("vbl")),
    r2 = await S.publish("vtl", mk("vtl"));
  assert.equal(r1.json.stored, true);
  assert.equal(r2.json.stored, false);
  const list = (
    await S.call("/api/v1/integration/data/notification", { token: A("student") })
  ).json.items.filter((n) => n.data.dedupe_key === "exam-reminder-77");
  assert.equal(list.length, 1);
});
test("signature security: bad signature, wrong secret, stale timestamp, unknown source, tampered body, replay", async () => {
  const e = env("attendance.record", {
    unified_id: id.student,
    session_ref: "S-1",
    status: "present",
    recorded_at: new Date().toISOString(),
  });
  assert.equal((await S.publish("vbl", e, { secret: "x".repeat(40) })).status, 401);
  assert.equal(
    (
      await S.publish("vbl", env("attendance.record", e.data), {
        ts: Math.floor(Date.now() / 1000) - 3600,
      })
    ).status,
    401,
    "outside replay window",
  );
  const s = S.signed("vbl", e);
  const tampered = await S.call("/api/v1/integration/events", {
    method: "POST",
    headers: s.headers,
    raw: s.body.replace("present", "absent"),
  });
  assert.equal(tampered.status, 401);
  assert.equal(
    (
      await S.call("/api/v1/integration/events", {
        method: "POST",
        headers: { ...s.headers, "X-Mau-Source": "mallory" },
        raw: s.body,
      })
    ).status,
    401,
  );
  const fresh = env("attendance.record", {
      unified_id: id.student,
      session_ref: "S-2",
      status: "late",
      recorded_at: new Date().toISOString(),
    }),
    f = S.signed("vbl", fresh);
  const ok = await S.call("/api/v1/integration/events", {
    method: "POST",
    headers: f.headers,
    raw: f.body,
  });
  assert.equal(ok.status, 202);
  const replay = await S.call("/api/v1/integration/events", {
    method: "POST",
    headers: f.headers,
    raw: f.body,
  });
  assert.equal(replay.status, 409);
  assert.equal(replay.json.code, "replay_detected");
  assert.equal(
    (await S.publish("vtl", e, { secret: S.sec.vbl })).status,
    401,
    "VBL secret cannot speak as VTL",
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/events", {
        method: "POST",
        headers: { ...S.signed("vbl", e).headers, "X-Mau-Source": "vtl" },
        raw: JSON.stringify(e),
      })
    ).status,
    401,
  );
});
test("contract validation: envelope and per-type data are validated; unknown fields refused", async () => {
  const bad = await S.publish("vbl", {
    ...env("attendance.record", {
      unified_id: id.student,
      session_ref: "S-9",
      status: "sleeping",
      recorded_at: "yesterday",
    }),
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.errors.length >= 2);
  assert.equal((await S.publish("vbl", { ...env("attendance.record", {}), extra: 1 })).status, 400);
  assert.equal((await S.publish("vbl", { ...env("bogus.type", {}) })).status, 400);
  assert.equal(
    (
      await S.publish("vbl", {
        ...env("evidence.reference", {
          unified_id: id.student,
          source_evidence_id: "E1",
          version: 1,
          sha256: "abc",
          submitted_at: new Date().toISOString(),
        }),
      })
    ).status,
    400,
    "sha256 must be 64 hex",
  );
  const c = (await S.call("/api/v1/integration/contracts")).json;
  assert.ok(c.contracts.includes("data-assessment.result"));
  assert.equal((await S.call("/api/v1/integration/contracts/nope")).status, 404);
});
test("assessment exchange keeps practice/formative/summative/competency/official distinct", async () => {
  const base = {
    unified_id: id.student,
    source_assessment_id: "A-1",
    unit_ref: "ACC101",
    official: false,
  };
  assert.equal(
    (
      await S.publish(
        "vbl",
        env("assessment.result", { ...base, result_kind: "practice", score: 41, max_score: 50 }),
      )
    ).status,
    202,
  );
  assert.equal(
    (
      await S.publish(
        "vtl",
        env(
          "assessment.result",
          {
            ...base,
            source_assessment_id: "A-2",
            result_kind: "summative",
            score: 70,
            max_score: 100,
          },
          { source: "vtl" },
        ),
      )
    ).status,
    202,
  );
  const claim = await S.publish(
    "vbl",
    env("assessment.result", {
      ...base,
      source_assessment_id: "A-3",
      result_kind: "summative",
      official: true,
      score: 99,
      max_score: 100,
    }),
  );
  assert.equal(claim.status, 403, "labs cannot issue official grades");
  assert.match(claim.json.error, /official/);
  const conv = await S.publish(
    "vbl",
    env("assessment.result", {
      ...base,
      source_assessment_id: "A-4",
      result_kind: "practice",
      outcome: "competent",
    }),
  );
  assert.equal(conv.status, 422, "practice score cannot silently become a competency");
  assert.equal(
    (
      await S.publish(
        "vbl",
        env("assessment.result", {
          ...base,
          source_assessment_id: "A-5",
          result_kind: "competency_decision",
          outcome: "competent",
        }),
      )
    ).status,
    422,
    "needs assessor + decided_at",
  );
  const self = await S.publish(
    "vbl",
    env("assessment.result", {
      ...base,
      source_assessment_id: "A-6",
      result_kind: "competency_decision",
      outcome: "competent",
      assessor_unified_id: id.student,
      decided_at: new Date().toISOString(),
    }),
  );
  assert.equal(self.status, 403);
  const stu = await S.publish(
    "vbl",
    env("assessment.result", {
      ...base,
      source_assessment_id: "A-6b",
      result_kind: "competency_decision",
      outcome: "competent",
      assessor_unified_id: id.student,
      decided_at: new Date().toISOString(),
    }),
  );
  assert.ok([403].includes(stu.status));
  const good = await S.publish(
    "vbl",
    env("assessment.result", {
      ...base,
      source_assessment_id: "A-7",
      result_kind: "competency_decision",
      outcome: "competent",
      assessor_unified_id: id.assessor,
      decided_at: new Date().toISOString(),
    }),
  );
  assert.equal(good.status, 202, res(good));
  assert.equal(
    (
      await S.publish(
        "vbl",
        env("assessment.result", {
          ...base,
          source_assessment_id: "A-8",
          result_kind: "practice",
          score: 60,
          max_score: 50,
        }),
      )
    ).status,
    422,
  );
  const off = await S.publish(
    "portal",
    env(
      "assessment.result",
      {
        ...base,
        source_assessment_id: "P-1",
        result_kind: "summative",
        official: true,
        score: 72,
        max_score: 100,
      },
      { source: "portal" },
    ),
  );
  assert.equal(off.status, 202, "the portal is the authority for official results");
  assert.equal(
    (
      await S.publish(
        "portal",
        env(
          "assessment.result",
          { ...base, source_assessment_id: "P-2", result_kind: "summative", official: false },
          { source: "portal" },
        ),
      )
    ).status,
    422,
  );
  const mine = (await S.call("/api/v1/integration/data/assessment", { token: A("student") })).json
    .items;
  assert.ok(mine.length >= 4);
  assert.ok(mine.every((r) => r.unified_id === id.student));
  assert.ok(
    mine.some((r) => r.data.official === true && r._source !== "vbl" && r.source === "portal"),
  );
});
test("evidence references: immutable versions, hash integrity, no content copied, history preserved", async () => {
  const h1 = "a".repeat(64),
    h2 = "b".repeat(64),
    d = (v, h) => ({
      unified_id: id.student,
      source_evidence_id: "EV-100",
      version: v,
      sha256: h,
      submitted_at: new Date().toISOString(),
      unit_ref: "ACC101",
      decision: "pending",
      locator: "/app#/portfolio/EV-100",
    });
  assert.equal((await S.publish("vbl", env("evidence.reference", d(1, h1)))).status, 202);
  const same = await S.publish("vbl", env("evidence.reference", d(1, h1)));
  assert.equal(same.json.stored, false, "idempotent");
  const conflict = await S.publish("vbl", env("evidence.reference", d(1, h2)));
  assert.equal(conflict.status, 409);
  assert.match(conflict.json.error, /integrity/);
  assert.equal(
    (await S.publish("vbl", env("evidence.reference", d(3, h2)))).status,
    422,
    "version gap refused",
  );
  assert.equal((await S.publish("vbl", env("evidence.reference", d(2, h2)))).status, 202);
  const items = (
    await S.call("/api/v1/integration/data/evidence", { token: A("student") })
  ).json.items.filter((r) => r.data.source_evidence_id === "EV-100");
  assert.deepEqual(items.map((r) => r.data.version).sort(), [1, 2]);
  assert.ok(
    items.every((r) => r.source === "vbl"),
    "source preserved",
  );
  assert.ok(
    !JSON.stringify(items).includes('"content"'),
    "only references, never evidence content",
  );
});
test("timetable: only the portal is the authority; labs consume it read-only", async () => {
  const d = {
    timetable_id: "TT-1",
    title: "Networking lab",
    starts_at: "2026-11-10T08:00:00Z",
    ends_at: "2026-11-10T10:00:00Z",
    status: "scheduled",
    lab: "vtl",
  };
  assert.equal((await S.publish("vbl", env("timetable.event", d))).status, 403);
  assert.equal((await S.publish("vtl", env("timetable.event", d, { source: "vtl" }))).status, 403);
  assert.equal(
    (
      await S.publish(
        "portal",
        env("timetable.event", { ...d, ends_at: d.starts_at }, { source: "portal" }),
      )
    ).status,
    422,
  );
  assert.equal(
    (await S.publish("portal", env("timetable.event", d, { source: "portal" }))).status,
    202,
  );
  for (const u of ["student", "trainer"])
    assert.ok(
      (await S.call("/api/v1/integration/data/timetable", { token: A(u) })).json.items.some(
        (r) => r.data.timetable_id === "TT-1",
      ),
    );
});
test("authority matrix: sources may only emit what they are authoritative for; provisioning events come from the portal/gateway", async () => {
  assert.equal(
    (
      await S.publish(
        "vtl",
        env(
          "student.provisioned",
          { unified_id: id.student, account_status: "active" },
          { source: "vtl" },
        ),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await S.publish(
        "portal",
        env(
          "student.provisioned",
          { unified_id: id.student, account_status: "active", cohort_id: "C1" },
          { source: "portal" },
        ),
      )
    ).status,
    202,
  );
  assert.equal(
    (
      await S.publish(
        "portal",
        env(
          "competency.reference",
          {
            competency_ref: { code: "C-ACC-1", unit_code: "ACC101" },
            source_system: "vbl",
            source_code: "COMP-ACC-1",
          },
          { source: "portal" },
        ),
      )
    ).status,
    202,
  );
  assert.equal(
    (
      await S.publish(
        "portal",
        env(
          "attendance.record",
          {
            unified_id: "mp_unknown",
            session_ref: "x",
            status: "present",
            recorded_at: new Date().toISOString(),
          },
          { source: "portal" },
        ),
      )
    ).status,
    422,
    "unknown identity",
  );
});
test("subscriptions deliver signed events; failures retry with exponential backoff, then dead-letter, then can be requeued", async () => {
  let mode = "fail",
    hits = [],
    sigOk = true;
  const srv = http.createServer((req, rs) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      hits.push(req.headers["x-mau-event-id"]);
      sigOk &&= verifyBody(
        "subscriber-secret-0123456789",
        { timestamp: req.headers["x-mau-timestamp"], signature: req.headers["x-mau-signature"] },
        b,
      ).ok;
      rs.writeHead(mode === "fail" ? 500 : 200);
      rs.end();
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/hook`;
  try {
    assert.equal(
      (
        await S.call("/api/v1/integration/subscriptions", {
          method: "POST",
          token: A("admin"),
          body: {
            name: "sub-a",
            url,
            secret: "subscriber-secret-0123456789",
            types: ["notification.created"],
          },
        })
      ).status,
      403,
      "root only",
    );
    assert.equal(
      (
        await S.call("/api/v1/integration/subscriptions", {
          method: "POST",
          token: A("root"),
          body: {
            name: "sub-a",
            url,
            secret: "subscriber-secret-0123456789",
            types: ["notification.created"],
          },
        })
      ).status,
      201,
    );
    const e = env("notification.created", {
      dedupe_key: "dlv-1",
      unified_id: id.student,
      title: "Delivery test",
    });
    await S.publish("vbl", e);
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 30));
      await S.gw.bus.tick();
    }
    const dl = (await S.call("/api/v1/integration/dead-letters", { token: A("admin") })).json;
    assert.equal(dl.items.length, 1, "dead-lettered after max attempts");
    assert.equal(dl.items[0].attempts, 3);
    assert.equal(hits.length, 3);
    assert.ok(sigOk, "every delivery was signed and verifiable");
    mode = "ok";
    assert.equal(
      (
        await S.call(`/api/v1/integration/dead-letters/${dl.items[0].id}/requeue`, {
          method: "POST",
          token: A("admin"),
        })
      ).status,
      200,
    );
    await S.gw.bus.tick();
    assert.equal(
      (await S.call("/api/v1/integration/dead-letters", { token: A("admin") })).json.items.length,
      0,
    );
    assert.equal(S.gw.bus.stats().dead, 0);
    assert.equal(hits.at(-1), e.event_id, "idempotency key = event id");
    assert.equal(
      (
        await S.call("/api/v1/integration/events/ack", {
          method: "POST",
          token: A("admin"),
          body: { event_id: e.event_id, subscription: "sub-a" },
        })
      ).status,
      200,
    );
  } finally {
    srv.close();
  }
});
test("backoff grows exponentially up to the cap", () => {
  const b = S.gw.bus;
  b.rand = () => 0.5;
  b.cfg.bus.baseDelayMs = 1000;
  b.cfg.bus.maxDelayMs = 60000;
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) => b.backoff(n)),
    [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000],
  );
});
test("VBL webhook ingest verifies VBL's own X-VBL-Signature scheme and dedupes by event id", async () => {
  const { hmacHex } = await import("../../shared/utilities/sig.mjs");
  const t = Math.floor(Date.now() / 1000),
    body = JSON.stringify({
      id: "wh-1",
      type: "assessment.decided",
      institution_id: "i1",
      occurred_at: new Date().toISOString(),
    });
  const hdr = (sec) => ({
    "X-VBL-Signature": `t=${t},v1=${hmacHex(sec, `${t}.${body}`)}`,
    "X-VBL-Event-Id": "wh-1",
    "Content-Type": "application/json",
  });
  assert.equal(
    (
      await S.call("/api/v1/integration/ingest/vbl", {
        method: "POST",
        headers: hdr("wrong".repeat(10)),
        raw: body,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/ingest/vbl", {
        method: "POST",
        headers: hdr(S.gw.cfg.secrets.vblWebhook),
        raw: body,
      })
    ).status,
    202,
  );
  const d = await S.call("/api/v1/integration/ingest/vbl", {
    method: "POST",
    headers: hdr(S.gw.cfg.secrets.vblWebhook),
    raw: body,
  });
  assert.equal(d.status, 200);
  assert.equal(d.json.duplicate, true);
});
test("audit trail: every action above is recorded, chained, and tamper-evident", async () => {
  const a = (await S.call("/api/v1/integration/audit/verify", { token: A("root") })).json;
  assert.equal(a.ok, true);
  assert.ok(a.checked > 20);
  const actions = new Set(
    S.gw.store.all("SELECT DISTINCT action FROM audit_log").map((r) => r.action),
  );
  for (const x of [
    "identity.created",
    "session.issued",
    "event.accepted",
    "event.duplicate",
    "event.rejected",
    "event.replay_rejected",
    "delivery.dead_letter",
    "delivery.requeued",
    "webhook.accepted",
  ])
    assert.ok(actions.has(x), `audit has ${x}`);
  assert.equal(
    (await S.call("/api/v1/integration/audit", { token: A("admin") })).status,
    403,
    "raw audit is platform-admin only",
  );
  S.gw.store.db.exec("DROP TRIGGER audit_append_only");
  S.gw.store.run("UPDATE audit_log SET actor='forged' WHERE seq=2");
  assert.equal(S.gw.audit.verify().ok, false, "tampering detected");
  assert.equal(S.gw.audit.verify().brokenAt, 2);
});

test("LIVE VBL webhook delivery: a real VBL subscription posts a real signed event to the gateway (secret registered once)", async () => {
  const adm = ses.admin.vbl.token,
    root = ses.root.vbl.token;
  const cat = (await S.call("/api/v1/vbl/webhooks/events", { token: adm })).json;
  const names = (cat.items || cat.events || cat).map?.((e) => e.type || e.name || e) || [];
  assert.ok(names.length > 0, "VBL offers subscribable events");
  const sub = await S.call("/api/v1/vbl/webhooks", {
    method: "POST",
    token: adm,
    body: {
      url: `${S.base}/api/v1/integration/ingest/vbl`,
      events: names,
      description: "MAU gateway ingest",
    },
  });
  assert.equal(sub.status, 201, sub.text);
  const secret = sub.json.secret;
  assert.match(secret, /^whsec_/);
  const reg = await S.call("/api/v1/integration/ingest/vbl-secret", {
    method: "PUT",
    token: root,
    body: {
      institution_id: (await S.call("/api/v1/vbl/auth/me", { token: adm })).json.institution_id,
      institution_code: "DEMO",
      secret,
    },
  });
  assert.equal(reg.status, 200, reg.text);
  assert.equal(
    (
      await S.call("/api/v1/integration/ingest/vbl-secret", {
        method: "PUT",
        token: adm,
        body: { institution_id: "x", institution_code: "X", secret },
      })
    ).status,
    403,
    "platform admin only",
  );
  const before = (await S.call("/api/v1/integration/data/vbl-webhooks", { token: adm })).json.items
    .length;
  assert.equal(
    (
      await S.call("/api/v1/users", {
        method: "POST",
        token: adm,
        body: {
          email: "hook@demo.test",
          name: "Hook",
          password: "Str0ngPassw0rd",
          role: "student",
        },
      })
    ).status,
    201,
  );
  const run = await S.call("/api/v1/vbl/webhooks/run", { method: "POST", token: adm });
  assert.ok(run.json.delivered >= 1, `VBL delivered: ${run.text}`);
  const after = (await S.call("/api/v1/integration/data/vbl-webhooks", { token: adm })).json.items
    .length;
  assert.ok(
    after > before,
    `gateway recorded a real VBL delivery (before ${before}, after ${after})`,
  );
  const got = (await S.call("/api/v1/integration/data/vbl-webhooks", { token: adm })).json.items[0];
  assert.ok(got.event.type && got.event.institution_id);
});
