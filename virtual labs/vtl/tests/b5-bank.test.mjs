// Batch 5: BNK-301 till reconciliation, BNK-302 payment sandbox.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { Sandbox, stkPassword, signBody, verifySig } from "../core/lib/paysandbox.mjs";
import { merchantCallback } from "../services/bnklab/BNK-302.mjs";
const staff = (st) => ctxFor(st, "trainer1", "trainer");
test("BNK-302 demo matrix: every scripted outcome ends in the right gateway and merchant state; duplicate callback ignored; lost callback recovered by query; forged callback rejected", async () => {
  const r = await call("BNK-302"),
    by = Object.fromEntries(r.scenarioMatrix.map((x) => [x.scenario, x]));
  assert.equal(by.SUCCESS.merchantOrder, "PAID");
  assert.match(by.SUCCESS.receipt, /^S[0-9A-F]{9}$/);
  assert.deepEqual(
    [
      by.INSUFFICIENT_FUNDS.resultCode,
      by.CANCELLED.resultCode,
      by.TIMEOUT.resultCode,
      by.WRONG_PIN.resultCode,
    ],
    [1, 1032, 1037, 2001],
  );
  assert.deepEqual(
    [by.CANCELLED.merchantOrder, by.TIMEOUT.merchantOrder, by.INSUFFICIENT_FUNDS.merchantOrder],
    ["CANCELLED", "TIMED_OUT", "FAILED"],
  );
  assert.equal(by.SUCCESS_DUPLICATE_CALLBACK.callbackAttempts, 2);
  assert.equal(r.duplicateCallbackHandling.length, 1);
  assert.equal(by.SUCCESS_NO_CALLBACK.callbackAttempts, 0);
  assert.equal(r.reconcileBeforeRecovery.paidAtGatewayNotMerchant, 1);
  assert.equal(r.lostCallbackFoundByQuery, "0");
  assert.equal(r.recovered, "PAID");
  assert.equal(r.reconcileAfter.balanced, true);
  assert.equal(r.reconcileAfter.matched, 4);
  assert.equal(r.pendingAfter10s, 2);
  assert.deepEqual(r.validationErrors, {
    secondRequestSameSubscriber: "500.001.1001",
    badPhone: "400.002.02",
    badAmount: "400.002.02",
    longRef: "400.002.02",
  });
  assert.match(r.forgedCallback, /invalid signature/);
  const money = r.scenarioMatrix
    .filter((x) => x.merchantOrder === "PAID")
    .reduce((a, x) => a + x.amount, 0);
  assert.equal(money, 500 + 1750 + 2000 + 2250);
});
test("BNK-302 gateway rules: password = base64(shortcode+passkey+timestamp), stale timestamp, bad token, validation limits, idempotent replay, one pending request per subscriber", () => {
  assert.equal(
    stkPassword("174379", "pk", "20261101120000"),
    Buffer.from("174379pk20261101120000").toString("base64"),
  );
  let t = Date.UTC(2026, 10, 1, 12, 0, 0);
  const gw = new Sandbox({}, { now: () => new Date(t) }),
    tok = gw.oauth("sandbox-key", "sandbox-secret").access_token,
    ts = "20261101120000";
  const req = (o = {}) => ({
    BusinessShortCode: "174379",
    Password: stkPassword("174379", "sandbox-passkey-vtl", ts),
    Timestamp: ts,
    TransactionType: "CustomerPayBillOnline",
    Amount: 100,
    PartyA: "254711111110",
    PartyB: "174379",
    PhoneNumber: "254711111110",
    CallBackURL: "https://shop.example/cb",
    AccountReference: "A1",
    TransactionDesc: "Fees",
    ...o,
  });
  assert.throws(
    () => gw.oauth("x", "y"),
    (e) => e.errorCode === "401.002.01",
  );
  assert.throws(
    () => gw.stkPush("nope", req()),
    (e) => e.errorCode === "404.001.03",
  );
  assert.throws(
    () => gw.stkPush(tok, req({ Password: "wrong" })),
    (e) => e.errorCode === "404.001.04",
  );
  assert.throws(
    () =>
      gw.stkPush(
        tok,
        req({
          Timestamp: "20261101110000",
          Password: stkPassword("174379", "sandbox-passkey-vtl", "20261101110000"),
        }),
      ),
    /Invalid Timestamp/,
  );
  for (const bad of [
    { Amount: 150001 },
    { Amount: 1.5 },
    { PhoneNumber: "254511111110", PartyA: "254511111110" },
    { PartyA: "254722222220" },
    { CallBackURL: "http://evil.example/cb" },
    { BusinessShortCode: "999999" },
    { TransactionType: "Other" },
  ])
    assert.throws(
      () => gw.stkPush(tok, req(bad)),
      (e) => e.errorCode === "400.002.02",
      JSON.stringify(bad),
    );
  const a = gw.stkPush(tok, req(), { idempotencyKey: "k1" });
  assert.equal(a.ResponseCode, "0");
  assert.equal(
    gw.stkPush(tok, req(), { idempotencyKey: "k1" }).CheckoutRequestID,
    a.CheckoutRequestID,
  );
  assert.throws(
    () => gw.stkPush(tok, req()),
    (e) => e.errorCode === "500.001.1001" && e.status === 500,
  );
  t += 6 * 60 * 1000;
  assert.throws(
    () => gw.stkPush(tok, req({ PhoneNumber: "254733333330", PartyA: "254733333330" })),
    /Invalid Timestamp/,
  ); // clock moved: old timestamp rejected
  t -= 6 * 60 * 1000;
  assert.equal(
    gw.query(tok, {
      CheckoutRequestID: a.CheckoutRequestID,
      BusinessShortCode: "174379",
      Password: stkPassword("174379", "sandbox-passkey-vtl", ts),
      Timestamp: ts,
    }).ResultCode,
    "4999",
  );
  t += 4000;
  assert.equal(
    gw.query(tok, {
      CheckoutRequestID: a.CheckoutRequestID,
      BusinessShortCode: "174379",
      Password: stkPassword("174379", "sandbox-passkey-vtl", ts),
      Timestamp: ts,
    }).ResultCode,
    "0",
  );
});
test("BNK-302 merchant callback handling: HMAC verified, replay ignored, amount mismatch flagged, unknown checkout rejected, receipts unique", () => {
  const secret = "s3cret",
    mk = (co, code, amt, receipt) => {
      const raw = JSON.stringify({
        Body: {
          stkCallback: {
            MerchantRequestID: "m",
            CheckoutRequestID: co,
            ResultCode: code,
            ResultDesc: "x",
            ...(code === 0
              ? {
                  CallbackMetadata: {
                    Item: [
                      { Name: "Amount", Value: amt },
                      { Name: "MpesaReceiptNumber", Value: receipt },
                      { Name: "TransactionDate", Value: 20261101120000 },
                      { Name: "PhoneNumber", Value: 254711111110 },
                    ],
                  },
                }
              : {}),
          },
        },
      });
      return { raw, sig: signBody(secret, raw) };
    };
  const L = {
    orders: {
      c1: { amount: 100, status: "AWAITING" },
      c2: { amount: 100, status: "AWAITING" },
      c3: { amount: 100, status: "AWAITING" },
    },
    receipts: {},
  };
  const ok = mk("c1", 0, 100, "RCP1");
  assert.equal(merchantCallback(L, secret, ok.raw, ok.sig, "n").orderStatus, "PAID");
  assert.equal(merchantCallback(L, secret, ok.raw, ok.sig, "n").duplicate, true);
  assert.equal(merchantCallback(L, secret, ok.raw, "bad", "n").status, 401);
  assert.equal(
    merchantCallback(
      L,
      secret,
      ...(([r, s]) => [r.replace('"Value":100', '"Value":1'), s])([ok.raw, ok.sig]),
      "n",
    ).status,
    401,
  );
  const mm = mk("c2", 0, 90, "RCP2");
  assert.equal(merchantCallback(L, secret, mm.raw, mm.sig, "n").orderStatus, "AMOUNT_MISMATCH");
  const dupRcp = mk("c3", 0, 100, "RCP1");
  assert.match(
    merchantCallback(L, secret, dupRcp.raw, dupRcp.sig, "n").reason,
    /receipt number already/,
  );
  const unk = mk("zzz", 0, 1, "R9");
  assert.equal(merchantCallback(L, secret, unk.raw, unk.sig, "n").status, 404);
  assert.ok(verifySig(secret, ok.raw, ok.sig) && !verifySig(secret, ok.raw, ""));
});
test("BNK-302 step-by-step over the service with a real HTTP callback URL: signed POST verified by the merchant server, failed delivery retried on the next tick, reconcile balances", async () => {
  const got = [];
  let fail = true;
  const srv = http.createServer((q, s) => {
    let b = "";
    q.on("data", (c) => {
      b += c;
    });
    q.on("end", () => {
      const okSig = verifySig("sandbox-callback-secret", b, q.headers["x-vtl-signature"]);
      got.push({ okSig, body: JSON.parse(b) });
      if (fail) {
        s.statusCode = 500;
        return s.end();
      }
      s.end("ok");
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${srv.address().port}/cb`,
    st = mkStore(),
    c = staff(st);
  try {
    const p = await call(
      "BNK-302",
      {
        action: "stkpush",
        phone: "254722000000",
        amount: 4200,
        accountRef: "INV-7",
        callbackUrl: url,
      },
      c,
    );
    assert.equal(p.response.ResponseCode, "0");
    const co = p.response.CheckoutRequestID;
    assert.equal(
      (await call("BNK-302", { action: "query", checkoutId: co }, c)).ResultCode,
      "4999",
    );
    assert.equal((await call("BNK-302", { action: "tick" }, c)).callbacksDelivered.length, 0);
    const t1 = await call("BNK-302", { action: "tick", advanceSeconds: 5 }, c);
    assert.equal(t1.callbacksDelivered[0].status, 500);
    assert.equal(got[0].okSig, true);
    assert.equal(
      got[0].body.Body.stkCallback.CallbackMetadata.Item.find((x) => x.Name === "Amount").Value,
      4200,
    );
    fail = false;
    const t2 = await call("BNK-302", { action: "tick" }, c);
    assert.equal(t2.callbacksDelivered[0].status, 200);
    assert.equal(
      (await call("BNK-302", { action: "tick" }, c)).callbacksDelivered.length,
      0,
      "delivered callbacks are not sent again",
    );
    const rec = await call("BNK-302", { action: "reconcile" }, c);
    assert.equal(rec.pendingAtGateway.length, 0);
    assert.equal((await call("BNK-302", { action: "query", checkoutId: co }, c)).ResultCode, "0");
    await assert.rejects(
      () => call("BNK-302", { action: "stkpush", phone: "0722000000", callbackUrl: url }, c),
      /Invalid PhoneNumber/,
    );
    await assert.rejects(
      () => call("BNK-302", {}, ctxFor(st, "student1", "student")),
      /Trainer\/admin/,
    );
    assert.equal((await call("BNK-302", { action: "reset" }, c)).reset, true);
  } finally {
    srv.close();
  }
});
// ---------------- BNK-301 ----------------
import { breakdown, total, DENOMS, verifyChain } from "../services/bnklab/BNK-301.mjs";
test("BNK-301 change-making: pieces always sum to the amount and are the FEWEST possible (checked against an independent DP up to KES 3,000); default demo arithmetic is right", async () => {
  const best = Array(3001).fill(Infinity);
  best[0] = 0;
  for (let v = 1; v <= 3000; v++)
    for (const d of DENOMS) if (d <= v) best[v] = Math.min(best[v], best[v - d] + 1);
  for (let a = 1; a <= 3000; a++) {
    const b = breakdown(a);
    assert.equal(total(b), a);
    assert.equal(
      Object.values(b).reduce((x, y) => x + y, 0),
      best[a],
      `amount ${a}`,
    );
  }
  assert.deepEqual(breakdown(80), { 40: 2 });
  assert.equal(total(breakdown(987654)), 987654);
  const r = await call("BNK-301");
  assert.equal(r.demoDay.opening, 7300);
  assert.equal(r.demoDay.cashSales, 12400 + 31250 + 18900);
  assert.equal(r.demoDay.expectedCash, 7300 + 62550 - 1500 - 32000);
  assert.equal(r.firstRecountMismatch.agree, false);
  assert.equal(r.chain.intact, true);
  assert.equal((await call("BNK-301", { action: "change", amount: 1275 })).breakdown[1000], 1);
});
test("BNK-301 full till lifecycle: open, sales, payout, witnessed drop, recount refusal, supervisor-gated variance, deposit slip adds up, log tamper-evident", async () => {
  const st = mkStore(),
    c = staff(st),
    T = (o) => call("BNK-301", { till: "T9", cashier: "wanjiku", ...o }, c);
  assert.equal(
    (await T({ action: "open", counts: { 1000: 3, 500: 4, 100: 10, 50: 10, 1: 50 } })).openingFloat,
    3000 + 2000 + 1000 + 500 + 50,
  );
  await assert.rejects(() => T({ action: "open", counts: { 1000: 1 } }), /already open/);
  await assert.rejects(
    () => T({ action: "open", till: "T10", counts: { 25: 3 } }),
    /not a Kenyan shilling denomination/,
  );
  await T({ action: "sale", tender: "cash", amount: 10000, ref: "R1" });
  await T({ action: "sale", tender: "mpesa", amount: 4000, ref: "R2" });
  await T({ action: "sale", tender: "cash", amount: 2500, ref: "R3" });
  await assert.rejects(
    () => T({ action: "sale", tender: "cash", amount: 1, ref: "R3" }),
    /already used/,
  );
  await T({ action: "payout", amount: 700, ref: "V1" });
  await assert.rejects(() => T({ action: "payout", amount: 999999, ref: "V2" }), /holds only/);
  await assert.rejects(() => T({ action: "drop", counts: { 1000: 5 } }), /witness/);
  await assert.rejects(
    () => T({ action: "drop", counts: { 1000: 5 }, witness: "wanjiku" }),
    /witness/,
  );
  const d = await T({ action: "drop", counts: { 1000: 6 }, witness: "otieno" });
  assert.equal(d.dropped, 6000);
  const rep = await T({ action: "report" });
  assert.equal(rep.expected, 6550 + 10000 + 2500 - 700 - 6000);
  assert.equal(rep.cashIn, 12500);
  assert.equal(rep.nonCash.mpesa, 4000);
  const expected = rep.expected,
    want = breakdown(expected); // 12350
  const mis = await T({
    action: "close",
    counts: want,
    counts2: { ...want, 1: (want[1] || 0) + 1 },
    counter2: "otieno",
  });
  assert.equal(mis.closed, false);
  assert.equal(mis.status, "RECOUNT REQUIRED");
  assert.equal((await T({ action: "report" })).status, "OPEN");
  const short = breakdown(expected - 120);
  await assert.rejects(
    () => T({ action: "close", counts: short, counts2: short, counter2: "otieno" }),
    /different supervisor/,
  );
  await assert.rejects(
    () =>
      T({
        action: "close",
        counts: short,
        counts2: short,
        counter2: "wanjiku",
        supervisor: "sup1",
      }),
    /different person/,
  );
  const closed = await T({
    action: "close",
    counts: short,
    counts2: short,
    counter2: "otieno",
    supervisor: "sup1",
    floatKeep: 3000,
    mpesaStatement: 4000,
  });
  assert.equal(closed.closed, true);
  assert.equal(closed.variance, -120);
  assert.equal(closed.classification, "supervisor review");
  assert.equal(closed.nonCash.mpesaMatchesStatement, true);
  const slip = closed.depositSlip;
  assert.equal(slip.total + slip.retainedFloat, expected - 120);
  assert.equal(total(slip.breakdown), slip.total);
  assert.equal(slip.total, expected - 120 - 3000);
  assert.match(slip.bagRef, /^DEP-T9-[0-9A-F]{6}$/);
  await assert.rejects(() => T({ action: "sale", tender: "cash", amount: 5, ref: "R9" }), /closed/);
  assert.equal((await T({ action: "verify" })).intact, true);
  const t = st.scope("tills").get("till:T9");
  t.chain[2].amount = 9;
  st.scope("tills").put("till:T9", t);
  const bad = await T({ action: "verify" });
  assert.equal(bad.intact, false);
  assert.equal(bad.brokenAtSeq, 3);
  assert.equal(verifyChain({ chain: [] }).intact, true);
});
