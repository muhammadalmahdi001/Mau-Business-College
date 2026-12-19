// Batch 5: ATT-301 employer e-signature.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { createApp } from "../core/app.mjs";
import {
  createRequest,
  signByToken,
  viewByToken,
  verifyRecord,
  revoke,
  docHash,
  getRequest,
} from "../core/lib/esign.mjs";
const E = [
    { date: "2026-09-07", task: "Configured VLANs" },
    { date: "2026-09-08", task: "Installed Ubuntu" },
  ],
  base = {
    studentId: "s1",
    studentName: "Amina Wafula",
    entries: E,
    period: "weeks 1-2",
    employerName: "Peter Kamau",
    employerEmail: "p@acme.example",
    employerPhone: "+254722000111",
    nowIso: "2026-09-20T10:00:00.000Z",
  };
test("ATT-301 demo walks the whole flow: wrong code, wrong name, unticked box refused; signature accepted once; verifies; edit after signing is detected", async () => {
  const r = await call("ATT-301"),
    s = Object.fromEntries(r.steps.map((x) => [x.step, x]));
  assert.equal(s["employer opens link"].result, "OK");
  assert.match(s["wrong code"].reason, /wrong code/);
  assert.match(s["right code, wrong typed name"].reason, /typed name/);
  assert.match(s["right code, box not ticked"].reason, /tick/);
  assert.equal(s.signs.result, "OK");
  assert.match(s["signs a second time"].reason, /already signed/);
  assert.equal(r.verification.trustworthy, true);
  assert.equal(r.verification.signatureValid, true);
  assert.equal(r.tamperTest.detected, true);
});
test("ATT-301 cryptographic integrity: signature verifies, tampering with entries / signature / log is each detected, locks after 5 wrong codes, expires after 7 days, revocation recorded", () => {
  const st = mkStore(),
    q = createRequest(st, base);
  assert.equal(q.otp.length, 6);
  assert.equal(q.rec.docHash, docHash(E));
  assert.equal(
    docHash([{ b: 1, a: 2 }]),
    docHash([{ a: 2, b: 1 }]),
    "key order must not change the fingerprint",
  );
  const ok = signByToken(
    st,
    q.token,
    { otp: q.otp, typedName: "  peter   KAMAU ", agree: true, ip: "1.2.3.4", ua: "x" },
    "2026-09-21T09:00:00.000Z",
  );
  assert.equal(ok.status, "SIGNED");
  const v = verifyRecord(st, q.id);
  assert.ok(
    v.trustworthy && v.signatureValid && v.evidenceLog.intact && v.signatureMatchesDocument,
  );
  const rec = getRequest(st, q.id);
  const save = (r) => st.scope("esign").put("req:" + q.id, r),
    orig = structuredClone(rec);
  rec.entries[0].task = "edited";
  save(rec);
  let t = verifyRecord(st, q.id);
  assert.equal(t.contentMatchesFingerprint, false);
  assert.equal(t.trustworthy, false);
  save(structuredClone(orig));
  const r2 = structuredClone(orig);
  r2.signature.body.signer = "Mallory";
  save(r2);
  t = verifyRecord(st, q.id);
  assert.equal(t.signatureValid, false);
  assert.equal(t.trustworthy, false);
  save(structuredClone(orig));
  const r3 = structuredClone(orig);
  r3.log[1].at = "2020-01-01";
  save(r3);
  t = verifyRecord(st, q.id);
  assert.equal(t.evidenceLog.intact, false);
  save(structuredClone(orig));
  assert.equal(verifyRecord(st, q.id).trustworthy, true);
  const l = createRequest(st, { ...base, studentId: "s2" });
  for (let k = 0; k < 4; k++)
    assert.throws(
      () =>
        signByToken(
          st,
          l.token,
          { otp: "999999" === l.otp ? "888888" : "999999", typedName: "Peter Kamau", agree: true },
          base.nowIso,
        ),
      /attempts left/,
    );
  assert.throws(
    () =>
      signByToken(
        st,
        l.token,
        { otp: l.otp === "999999" ? "888888" : "999999", typedName: "Peter Kamau", agree: true },
        base.nowIso,
      ),
    /locked/,
  );
  assert.throws(
    () =>
      signByToken(st, l.token, { otp: l.otp, typedName: "Peter Kamau", agree: true }, base.nowIso),
    /locked/,
  );
  const e = createRequest(st, base);
  assert.throws(() => viewByToken(st, e.token, "2026-09-28T10:00:01.000Z"), /expired/);
  assert.ok(viewByToken(st, e.token, "2026-09-27T09:59:00.000Z").entries.length);
  const rv = createRequest(st, base);
  revoke(st, rv.id, "trainer1", "wrong employer", base.nowIso);
  assert.throws(
    () =>
      signByToken(
        st,
        rv.token,
        { otp: rv.otp, typedName: "Peter Kamau", agree: true },
        base.nowIso,
      ),
    /withdrawn/,
  );
  assert.throws(() => viewByToken(st, "not-a-token", base.nowIso), /not valid/);
  assert.throws(() => createRequest(st, { ...base, employerPhone: "0722000111" }), /E\.164/);
  assert.throws(() => createRequest(st, { ...base, employerEmail: "nope" }), /valid address/);
  assert.throws(() => createRequest(st, { ...base, entries: [] }), /entries/);
});
test("ATT-301 service: student cannot sign for the employer or see the link/code; request queues email+SMS; staff sandbox returns them; other students blocked; verify/certificate work", async () => {
  const st = mkStore(),
    amina = ctxFor(st, "student1", "student"),
    ben = ctxFor(st, "student2", "student"),
    tr = ctxFor(st, "trainer1", "trainer");
  await assert.rejects(
    () => call("ATT-301", { action: "request", delivery: "return" }, amina),
    /staff in classroom sandboxes/,
  );
  const req = await call("ATT-301", { action: "request" }, amina);
  assert.equal(req.sandbox, undefined);
  const box = amina.sys.get("outbox");
  assert.equal(box.length, 2);
  assert.equal(box[0].channel, "email");
  assert.match(box[0].message, /\/sign\.html#/);
  assert.equal(box[1].channel, "sms");
  assert.match(box[1].message, /code \d{6}/);
  assert.ok(!JSON.stringify(req).includes(/#(\S+)/.exec(box[0].message)[1]));
  await assert.rejects(() => call("ATT-301", { action: "sign", id: req.id }, amina), /link token/);
  await assert.rejects(
    () => call("ATT-301", { action: "status", id: req.id }, ben),
    /another student/,
  );
  assert.equal((await call("ATT-301", { action: "status", id: req.id }, amina)).signed, false);
  const sb = await call("ATT-301", { action: "request", delivery: "return" }, tr);
  assert.match(sb.sandbox.signingPath, /^\/sign\.html#/);
  const signed = await call(
    "ATT-301",
    {
      action: "sign",
      token: sb.sandbox.token,
      otp: sb.sandbox.otp,
      typedName: "Peter Mwangi Kamau",
      agree: "yes",
      delivery: "return",
    },
    tr,
  );
  assert.equal(signed.status, "SIGNED");
  assert.equal((await call("ATT-301", { action: "verify", id: sb.id }, tr)).trustworthy, true);
  assert.match(
    (await call("ATT-301", { action: "certificate", id: sb.id }, tr)).certificate,
    /CERTIFICATE OF E-SIGNATURE[\s\S]*Ed25519[\s\S]*signature valid/,
  );
  assert.equal((await call("ATT-301", { action: "list" }, amina)).requests.length, 1);
  assert.equal((await call("ATT-301", { action: "list" }, tr)).requests.length, 2);
  assert.match((await call("ATT-301", { action: "key" }, amina)).pem, /BEGIN PUBLIC KEY/);
  await call(
    "ATT-301",
    { action: "revoke", id: req.id, reason: "sent to wrong supervisor" },
    amina,
  );
  assert.equal((await call("ATT-301", { action: "status", id: req.id }, amina)).status, "REVOKED");
});
test("ATT-301 public signing endpoint over HTTP: the employer signs with only the link and the code; no login; wrong code refused; rate limited; page is served", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-es-")),
    { server, store } = await createApp({ dataDir: dir });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const u = `http://127.0.0.1:${server.address().port}`;
  try {
    const q = createRequest(store, { ...base, nowIso: new Date().toISOString() }),
      url = `${u}/api/v1/public/esign/${q.token}`;
    const v = await (await fetch(url)).json();
    assert.equal(v.student, "Amina Wafula");
    assert.equal(v.entries.length, 2);
    assert.ok(!JSON.stringify(v).includes(q.otp));
    const bad = await fetch(url, {
      method: "POST",
      body: JSON.stringify({
        otp: q.otp === "123456" ? "654321" : "123456",
        typedName: "Peter Kamau",
        agree: true,
      }),
    });
    assert.equal(bad.status, 403);
    const ok = await fetch(url, {
      method: "POST",
      body: JSON.stringify({ otp: q.otp, typedName: "Peter Kamau", agree: true }),
    });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).status, "SIGNED");
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          body: JSON.stringify({ otp: q.otp, typedName: "Peter Kamau", agree: true }),
        })
      ).status,
      409,
    );
    assert.equal((await fetch(`${u}/api/v1/public/esign/garbage`)).status, 404);
    const page = await fetch(`${u}/sign.html`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Sign logbook/);
    assert.equal(verifyRecord(store, q.id).trustworthy, true);
    let limited = 0;
    for (let k = 0; k < 40; k++)
      if ((await fetch(`${u}/api/v1/public/esign/x${k}`)).status === 429) limited++;
    assert.ok(limited > 0, "public endpoint must be rate limited");
  } finally {
    server.closeAllConnections?.();
    await new Promise((ok) => server.close(ok));
  }
});
