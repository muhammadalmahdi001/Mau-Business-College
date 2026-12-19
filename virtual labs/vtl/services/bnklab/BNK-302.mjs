import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, VErr } from "../../core/util.mjs";
import { Sandbox, SCENARIOS, stkPassword, verifySig } from "../../core/lib/paysandbox.mjs";
const ts14 = (d) => d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
// Merchant side: verify the signature, apply the result once per CheckoutRequestID / receipt, check amounts, update the order ledger.
export function merchantCallback(L, secret, raw, sig, now) {
  if (!verifySig(secret, raw, sig))
    return { status: 401, applied: false, reason: "invalid signature: callback ignored" };
  let body;
  try {
    body = JSON.parse(raw).Body.stkCallback;
  } catch {
    return { status: 400, applied: false, reason: "malformed callback" };
  }
  const co = body.CheckoutRequestID,
    o = L.orders[co];
  if (!o)
    return {
      status: 404,
      applied: false,
      reason: "unknown CheckoutRequestID (not initiated by this merchant)",
    };
  if (o.status !== "AWAITING")
    return {
      status: 200,
      applied: false,
      duplicate: true,
      reason: `already ${o.status}: duplicate callback ignored (idempotent)`,
    };
  if (body.ResultCode !== 0) {
    o.status =
      body.ResultCode === 1032 ? "CANCELLED" : body.ResultCode === 1037 ? "TIMED_OUT" : "FAILED";
    o.resultCode = body.ResultCode;
    o.closedAt = now;
    return { status: 200, applied: true, orderStatus: o.status };
  }
  const m = Object.fromEntries(body.CallbackMetadata.Item.map((x) => [x.Name, x.Value]));
  if (L.receipts[m.MpesaReceiptNumber])
    return {
      status: 200,
      applied: false,
      duplicate: true,
      reason: "receipt number already recorded",
    };
  L.receipts[m.MpesaReceiptNumber] = co;
  o.receipt = m.MpesaReceiptNumber;
  o.paidAmount = m.Amount;
  o.closedAt = now;
  o.status = m.Amount === o.amount ? "PAID" : "AMOUNT_MISMATCH";
  return { status: 200, applied: true, orderStatus: o.status, receipt: m.MpesaReceiptNumber };
}
export function reconcile(gw, L) {
  const txns = Object.values(gw.s.txns),
    rep = {
      matched: [],
      paidAtGatewayNotMerchant: [],
      paidAtMerchantNotGateway: [],
      amountMismatch: [],
      pendingAtGateway: [],
      failedOrCancelled: 0,
    };
  for (const t of txns) {
    const o = L.orders[t.CheckoutRequestID];
    if (t.status === "PENDING") rep.pendingAtGateway.push(t.CheckoutRequestID);
    else if (t.status === "SUCCESS") {
      if (!o || !["PAID", "AMOUNT_MISMATCH"].includes(o.status))
        rep.paidAtGatewayNotMerchant.push({
          checkout: t.CheckoutRequestID,
          receipt: t.receipt,
          amount: t.amount,
          accountRef: t.accountRef,
        });
      else if (o.paidAmount !== t.amount || o.receipt !== t.receipt)
        rep.amountMismatch.push({
          checkout: t.CheckoutRequestID,
          gateway: t.amount,
          merchant: o.paidAmount,
        });
      else rep.matched.push(t.CheckoutRequestID);
    } else rep.failedOrCancelled++;
  }
  for (const [co, o] of Object.entries(L.orders))
    if (o.status === "PAID" && gw.s.txns[co]?.status !== "SUCCESS")
      rep.paidAtMerchantNotGateway.push({ checkout: co, accountRef: o.accountRef });
  return rep;
}
export default svc({
  id: "BNK-302",
  lab: "BNKLAB",
  title: "Mobile-money payment sandbox: STK-push flow, signed callbacks and reconciliation",
  summary:
    "A complete sandbox of an M-Pesa Daraja-style STK-push integration with no real money: OAuth token, STK push with the timestamp+passkey password, Daraja validation rules and error codes, one-pending-request-per-subscriber locking, idempotent replays, STK query, Daraja-shaped callbacks (CallbackMetadata) signed with HMAC and delivered to a merchant handler (in-process or a loopback URL), scripted customer outcomes by phone suffix (success, insufficient funds, cancelled, timeout, wrong PIN, slow, duplicate callback, lost callback), a merchant ledger that applies each result exactly once and checks amounts, and a reconciliation that finds payments the callback never reported.",
  actor: "trainer",
  stateful: true,
  untested:
    "no payment provider account, credentials or public callback URL were available: every flow runs against this sandbox. Field names, validation limits and result codes follow the public Daraja documentation but have not been checked against Safaricom's live sandbox.",
  fields: [
    f("action", "text", "demo", "demo | stkpush | query | tick | reconcile | reset", [
      "demo",
      "stkpush",
      "query",
      "tick",
      "reconcile",
      "reset",
    ]),
    f("phone", "text", "254712345670", "254 7XX XXX XXX; last digit scripts the outcome"),
    f("amount", "number", 1500),
    f("accountRef", "text", "FEE-2026-T3"),
    f("callbackUrl", "text", "internal://merchant", "internal:// or an https / loopback URL"),
    f("checkoutId", "text", "", "query: CheckoutRequestID"),
    f("advanceSeconds", "number", 0, "move the sandbox clock forward"),
    f("idempotencyKey", "text", ""),
  ],
  async run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const S = ctx.store.scope("paysandbox"),
      state = S.get("state") || { clockOffsetMs: 0 },
      L = S.get("ledger") || { orders: {}, receipts: {} };
    let offset = state.clockOffsetMs || 0;
    const mk = () => new Sandbox((state.gw ||= {}), { now: () => new Date(+ctx.now() + offset) }),
      save = () => {
        state.clockOffsetMs = offset;
        S.put("state", state);
        S.put("ledger", L);
      };
    if (i.action === "reset") {
      S.put("state", { clockOffsetMs: 0 });
      S.put("ledger", { orders: {}, receipts: {} });
      return { reset: true, note: "Sandbox gateway and merchant ledger cleared." };
    }
    need(i.advanceSeconds >= 0 && i.advanceSeconds <= 3600, "advanceSeconds 0-3600");
    offset += i.advanceSeconds * 1000;
    let gw = mk();
    const deliver = async (due) => {
      const out = [];
      for (const t of due) {
        const { raw, signature } = gw.callbackBody(t),
          times = t.scenario === "SUCCESS_DUPLICATE_CALLBACK" ? 2 : 1;
        for (let k = 0; k < times; k++) {
          t.callbackAttempts++;
          let res;
          if (t.callbackUrl.startsWith("internal://"))
            res = merchantCallback(
              L,
              gw.cfg.callbackSecret,
              raw,
              signature,
              gw.now().toISOString(),
            );
          else {
            try {
              const r = await fetch(t.callbackUrl, {
                method: "POST",
                headers: { "content-type": "application/json", "x-vtl-signature": signature },
                body: raw,
                redirect: "error",
                signal: AbortSignal.timeout(4000),
              });
              res = { status: r.status, applied: r.ok, reason: r.ok ? "" : `HTTP ${r.status}` };
            } catch (e) {
              res = { status: 0, applied: false, reason: `callback URL unreachable: ${e.message}` };
            }
          }
          if (res.status === 200 || (t.callbackUrl.startsWith("internal://") && res.status === 404))
            t.callbackDelivered = true;
          out.push({ checkout: t.CheckoutRequestID, scenario: t.scenario, attempt: k + 1, ...res });
        }
      }
      return out;
    };
    const push = (phone, amount, ref, url, idem) => {
      const tk = gw.oauth(gw.cfg.consumerKey, gw.cfg.consumerSecret).access_token,
        ts = ts14(gw.now()),
        body = {
          BusinessShortCode: gw.cfg.shortcode,
          Password: stkPassword(gw.cfg.shortcode, gw.cfg.passkey, ts),
          Timestamp: ts,
          TransactionType: "CustomerPayBillOnline",
          Amount: amount,
          PartyA: phone,
          PartyB: gw.cfg.shortcode,
          PhoneNumber: phone,
          CallBackURL: url,
          AccountReference: ref,
          TransactionDesc: "Fees",
        };
      const r = gw.stkPush(tk, body, { idempotencyKey: idem });
      if (!L.orders[r.CheckoutRequestID])
        L.orders[r.CheckoutRequestID] = {
          accountRef: ref,
          amount,
          phone,
          status: "AWAITING",
          createdAt: gw.now().toISOString(),
        };
      return { ...r, token: tk };
    };
    try {
      if (i.action === "stkpush") {
        const r = push(
          String(i.phone),
          i.amount,
          i.accountRef,
          i.callbackUrl,
          i.idempotencyKey || undefined,
        );
        save();
        const sc = SCENARIOS[+String(i.phone).slice(-1)];
        return {
          request: { phone: i.phone, amount: i.amount, accountRef: i.accountRef },
          response: {
            MerchantRequestID: r.MerchantRequestID,
            CheckoutRequestID: r.CheckoutRequestID,
            ResponseCode: r.ResponseCode,
            ResponseDescription: r.ResponseDescription,
            CustomerMessage: r.CustomerMessage,
          },
          scriptedOutcome: sc[0],
          resultCodeWhenComplete: sc[1],
          customerActsInSeconds: sc[3],
          next: "Call action tick with advanceSeconds to let the customer act, then query or reconcile.",
        };
      }
      if (i.action === "tick") {
        const due = gw.tick(),
          delivered = await deliver(due);
        save();
        return {
          clock: gw.now().toISOString(),
          callbacksDelivered: delivered,
          pending: Object.values(gw.s.txns).filter((t) => t.status === "PENDING").length,
        };
      }
      if (i.action === "query") {
        need(i.checkoutId, "checkoutId required");
        const tk = gw.oauth(gw.cfg.consumerKey, gw.cfg.consumerSecret).access_token,
          ts = ts14(gw.now());
        const r = gw.query(tk, {
            CheckoutRequestID: i.checkoutId,
            BusinessShortCode: gw.cfg.shortcode,
            Password: stkPassword(gw.cfg.shortcode, gw.cfg.passkey, ts),
            Timestamp: ts,
          }),
          t = gw.s.txns[i.checkoutId];
        let healed = null;
        if (t.status === "SUCCESS" && L.orders[i.checkoutId]?.status === "AWAITING") {
          const { raw, signature } = gw.callbackBody(t);
          healed = merchantCallback(
            L,
            gw.cfg.callbackSecret,
            raw,
            signature,
            gw.now().toISOString(),
          );
        }
        save();
        return {
          ...r,
          merchantOrder: L.orders[i.checkoutId] || null,
          lostCallbackRecoveredFromQuery: healed,
        };
      }
      if (i.action === "reconcile") {
        const rep = reconcile(gw, L);
        return {
          ...rep,
          matchedCount: rep.matched.length,
          balanced:
            !rep.paidAtGatewayNotMerchant.length &&
            !rep.paidAtMerchantNotGateway.length &&
            !rep.amountMismatch.length,
        };
      }
      // demo: the full scenario matrix
      state.gw = {};
      for (const k of Object.keys(L.orders)) delete L.orders[k];
      for (const k of Object.keys(L.receipts)) delete L.receipts[k];
      offset = 0;
      gw = mk();
      const phones = [0, 1, 2, 3, 4, 6, 7, 9].map((d) => `25471234567${d}`),
        initiated = phones.map((p, k) => ({
          phone: p,
          ...push(p, 500 + k * 250, `ORD-${100 + k}`, "internal://merchant"),
        }));
      let err = null;
      try {
        push(phones[0], 500, "ORD-DUP", "internal://merchant");
      } catch (e) {
        err = e.errorCode;
      }
      const rejected = {};
      rejected.secondRequestSameSubscriber = err;
      for (const [name, mut] of Object.entries({
        badPhone: { phone: "0712345678" },
        badAmount: { amount: 0 },
        longRef: { ref: "THIS-REF-IS-TOO-LONG" },
      })) {
        try {
          push(
            mut.phone || "254722000001",
            mut.amount ?? 100,
            mut.ref || "OK",
            "internal://merchant",
          );
          rejected[name] = "ACCEPTED (unexpected)";
        } catch (e) {
          rejected[name] = e.errorCode;
        }
      }
      offset += 10000;
      gw = mk();
      let delivered = await deliver(gw.tick());
      const at10 = Object.values(gw.s.txns).filter((t) => t.status === "PENDING").length;
      offset += 60000;
      gw = mk();
      delivered = [...delivered, ...(await deliver(gw.tick()))];
      const before = reconcile(gw, L),
        lost = initiated.find(
          (x) => gw.s.txns[x.CheckoutRequestID].scenario === "SUCCESS_NO_CALLBACK",
        ),
        q = gw.query(initiated[0].token, {
          CheckoutRequestID: lost.CheckoutRequestID,
          BusinessShortCode: gw.cfg.shortcode,
          Password: stkPassword(gw.cfg.shortcode, gw.cfg.passkey, ts14(gw.now())),
          Timestamp: ts14(gw.now()),
        }),
        t = gw.s.txns[lost.CheckoutRequestID],
        { raw, signature } = gw.callbackBody(t),
        recovered = merchantCallback(
          L,
          gw.cfg.callbackSecret,
          raw,
          signature,
          gw.now().toISOString(),
        ),
        after = reconcile(gw, L);
      const forged = merchantCallback(
        L,
        gw.cfg.callbackSecret,
        raw.replace(`"Value":${t.amount}`, `"Value":9${t.amount}`),
        signature,
        "",
      );
      return {
        scenarioMatrix: Object.values(gw.s.txns).map((t) => ({
          phone: t.phone,
          amount: t.amount,
          scenario: t.scenario,
          gatewayStatus: t.status,
          resultCode: t.resultCode,
          receipt: t.receipt,
          callbackAttempts: t.callbackAttempts,
          merchantOrder: L.orders[t.CheckoutRequestID].status,
        })),
        pendingAfter10s: at10,
        validationErrors: rejected,
        duplicateCallbackHandling: delivered.filter((d) => d.duplicate).map((d) => d.reason),
        reconcileBeforeRecovery: {
          matched: before.matched.length,
          paidAtGatewayNotMerchant: before.paidAtGatewayNotMerchant.length,
        },
        lostCallbackFoundByQuery: q.ResultCode,
        recovered: recovered.orderStatus,
        reconcileAfter: {
          matched: after.matched.length,
          balanced: !after.paidAtGatewayNotMerchant.length && !after.amountMismatch.length,
        },
        forgedCallback: forged.reason,
        scriptedOutcomes:
          "phone ends 0/5/8 success · 1 insufficient funds · 2 cancelled · 3 timeout · 4 wrong PIN · 6 slow success (45 s) · 7 success with duplicate callback · 9 success but callback lost",
      };
    } finally {
      save();
    }
  },
});
