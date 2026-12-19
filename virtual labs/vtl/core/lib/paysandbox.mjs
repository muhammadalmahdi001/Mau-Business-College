// Payment-gateway SANDBOX shaped after the public M-Pesa Daraja STK-push API (OAuth, STK push, query, signed callbacks).
// No real money and no provider: outcomes are scripted by the last digit of the test phone number so every branch can be exercised.
import crypto from "node:crypto";
import { VErr } from "../util.mjs";
export const SCENARIOS = {
  0: ["SUCCESS", 0, "The service request is processed successfully.", 3],
  1: ["INSUFFICIENT_FUNDS", 1, "The balance is insufficient for the transaction.", 3],
  2: ["CANCELLED", 1032, "Request cancelled by user.", 4],
  3: ["TIMEOUT", 1037, "DS timeout user cannot be reached.", 60],
  4: ["WRONG_PIN", 2001, "The initiator information is invalid.", 5],
  5: ["SUCCESS", 0, "The service request is processed successfully.", 3],
  6: ["SUCCESS_SLOW", 0, "The service request is processed successfully.", 45],
  7: ["SUCCESS_DUPLICATE_CALLBACK", 0, "The service request is processed successfully.", 3],
  8: ["SUCCESS", 0, "The service request is processed successfully.", 3],
  9: ["SUCCESS_NO_CALLBACK", 0, "The service request is processed successfully.", 3],
};
const ts14 = (d) => d.toISOString().replace(/[-:T]/g, "").slice(0, 14),
  gerr = (code, msg, status = 400) =>
    Object.assign(new VErr(msg, { errorCode: code, errorMessage: msg }, status), {
      errorCode: code,
    });
export const stkPassword = (shortcode, passkey, timestamp) =>
  Buffer.from(`${shortcode}${passkey}${timestamp}`).toString("base64");
export const signBody = (secret, raw) =>
  crypto.createHmac("sha256", secret).update(raw).digest("hex");
export const verifySig = (secret, raw, sig) => {
  const a = Buffer.from(signBody(secret, raw)),
    b = Buffer.from(String(sig || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
export class Sandbox {
  constructor(
    state,
    {
      now = () => new Date(),
      consumerKey = "sandbox-key",
      consumerSecret = "sandbox-secret",
      shortcode = "174379",
      passkey = "sandbox-passkey-vtl",
      callbackSecret = "sandbox-callback-secret",
    } = {},
  ) {
    this.s = state;
    this.s.txns ||= {};
    this.s.tokens ||= {};
    this.s.seq ||= 0;
    this.s.idem ||= {};
    this.now = now;
    this.cfg = { consumerKey, consumerSecret, shortcode, passkey, callbackSecret };
  }
  oauth(key, secret) {
    if (key !== this.cfg.consumerKey || secret !== this.cfg.consumerSecret)
      throw gerr("401.002.01", "Invalid Credentials", 400);
    const token = crypto.randomBytes(16).toString("hex"),
      exp = +this.now() + 3599000;
    this.s.tokens[token] = exp;
    return { access_token: token, expires_in: "3599" };
  }
  #auth(token) {
    const e = this.s.tokens[token];
    if (!e) throw gerr("404.001.03", "Invalid Access Token", 401);
    if (e < +this.now()) throw gerr("404.001.03", "Access Token expired", 401);
  }
  stkPush(token, b, { idempotencyKey } = {}) {
    this.#auth(token);
    const need = [
      "BusinessShortCode",
      "Password",
      "Timestamp",
      "TransactionType",
      "Amount",
      "PartyA",
      "PartyB",
      "PhoneNumber",
      "CallBackURL",
      "AccountReference",
      "TransactionDesc",
    ];
    for (const k of need)
      if (b[k] === undefined || b[k] === "") throw gerr("400.002.05", `Bad Request - Missing ${k}`);
    if (idempotencyKey && this.s.idem[idempotencyKey])
      return {
        ...this.s.idem[idempotencyKey],
        CustomerMessage: "Success. Request accepted for processing (idempotent replay)",
      };
    if (String(b.BusinessShortCode) !== this.cfg.shortcode)
      throw gerr("400.002.02", "Bad Request - Invalid BusinessShortCode");
    if (
      !/^\d{14}$/.test(String(b.Timestamp)) ||
      Math.abs(
        +this.now() -
          Date.UTC(
            +b.Timestamp.slice(0, 4),
            +b.Timestamp.slice(4, 6) - 1,
            +b.Timestamp.slice(6, 8),
            +b.Timestamp.slice(8, 10),
            +b.Timestamp.slice(10, 12),
            +b.Timestamp.slice(12, 14),
          ),
      ) > 300000
    )
      throw gerr("400.002.02", "Bad Request - Invalid Timestamp (must be within 5 minutes)");
    if (b.Password !== stkPassword(this.cfg.shortcode, this.cfg.passkey, b.Timestamp))
      throw gerr("404.001.04", "Invalid Authentication Credentials (password)");
    if (!["CustomerPayBillOnline", "CustomerBuyGoodsOnline"].includes(b.TransactionType))
      throw gerr("400.002.02", "Bad Request - Invalid TransactionType");
    if (!Number.isInteger(+b.Amount) || +b.Amount < 1 || +b.Amount > 150000)
      throw gerr("400.002.02", "Bad Request - Invalid Amount (whole KES 1-150,000)");
    if (!/^254[17]\d{8}$/.test(String(b.PhoneNumber)) || String(b.PartyA) !== String(b.PhoneNumber))
      throw gerr("400.002.02", "Bad Request - Invalid PhoneNumber (254XXXXXXXXX, equal to PartyA)");
    if (String(b.AccountReference).length > 12 || String(b.TransactionDesc).length > 13)
      throw gerr(
        "400.002.02",
        "Bad Request - AccountReference max 12 and TransactionDesc max 13 characters",
      );
    let cb;
    try {
      cb = new URL(b.CallBackURL);
    } catch {
      throw gerr("400.002.02", "Bad Request - Invalid CallBackURL");
    }
    if (
      cb.protocol !== "https:" &&
      !(cb.protocol === "http:" && ["127.0.0.1", "localhost"].includes(cb.hostname)) &&
      cb.protocol !== "internal:"
    )
      throw gerr("400.002.02", "Bad Request - CallBackURL must be https");
    if (Object.values(this.s.txns).some((t) => t.phone === b.PhoneNumber && t.status === "PENDING"))
      throw gerr(
        "500.001.1001",
        "Unable to lock subscriber, a transaction is already in process for the current subscriber",
        500,
      );
    const id = ++this.s.seq,
      scen = SCENARIOS[+String(b.PhoneNumber).slice(-1)],
      nowD = this.now(),
      t = {
        id,
        MerchantRequestID: `${String(29115 + id).padStart(5, "0")}-${34620561 + id}-1`,
        CheckoutRequestID: `ws_CO_${ts14(nowD)}${String(100000 + ((id * 7919) % 900000))}`,
        phone: b.PhoneNumber,
        amount: +b.Amount,
        accountRef: b.AccountReference,
        callbackUrl: b.CallBackURL,
        scenario: scen[0],
        resultCode: scen[1],
        resultDesc: scen[2],
        readyAt: +nowD + scen[3] * 1000,
        createdAt: nowD.toISOString(),
        status: "PENDING",
        receipt: null,
        callbackAttempts: 0,
        callbackDelivered: false,
      };
    this.s.txns[t.CheckoutRequestID] = t;
    const resp = {
      MerchantRequestID: t.MerchantRequestID,
      CheckoutRequestID: t.CheckoutRequestID,
      ResponseCode: "0",
      ResponseDescription: "Success. Request accepted for processing",
      CustomerMessage: "Success. Request accepted for processing",
    };
    if (idempotencyKey) this.s.idem[idempotencyKey] = resp;
    return resp;
  }
  // Move every transaction whose customer step has finished to its final state and return the callbacks that must be delivered.
  tick() {
    const due = [];
    for (const t of Object.values(this.s.txns)) {
      if (t.status === "PENDING" && t.readyAt <= +this.now()) {
        t.status =
          t.resultCode === 0
            ? "SUCCESS"
            : t.scenario === "TIMEOUT"
              ? "TIMEOUT"
              : t.scenario === "CANCELLED"
                ? "CANCELLED"
                : "FAILED";
        if (t.resultCode === 0)
          t.receipt =
            "S" +
            crypto
              .createHash("sha256")
              .update(t.CheckoutRequestID)
              .digest("hex")
              .slice(0, 9)
              .toUpperCase();
        t.completedAt = this.now().toISOString();
      }
      if (t.status !== "PENDING" && !t.callbackDelivered && t.scenario !== "SUCCESS_NO_CALLBACK")
        due.push(t);
    }
    return due;
  }
  callbackBody(t) {
    const cb = {
      MerchantRequestID: t.MerchantRequestID,
      CheckoutRequestID: t.CheckoutRequestID,
      ResultCode: t.resultCode,
      ResultDesc: t.resultDesc,
    };
    if (t.resultCode === 0)
      cb.CallbackMetadata = {
        Item: [
          { Name: "Amount", Value: t.amount },
          { Name: "MpesaReceiptNumber", Value: t.receipt },
          { Name: "TransactionDate", Value: +ts14(new Date(t.completedAt)) },
          { Name: "PhoneNumber", Value: +t.phone },
        ],
      };
    const raw = JSON.stringify({ Body: { stkCallback: cb } });
    return { raw, signature: signBody(this.cfg.callbackSecret, raw) };
  }
  query(token, { CheckoutRequestID, BusinessShortCode, Password, Timestamp }) {
    this.#auth(token);
    const t = this.s.txns[CheckoutRequestID];
    if (!t) throw gerr("500.001.1001", "The transaction is being processed or does not exist", 500);
    if (Password !== stkPassword(BusinessShortCode, this.cfg.passkey, Timestamp))
      throw gerr("404.001.04", "Invalid Authentication Credentials (password)");
    if (t.status === "PENDING" && t.readyAt > +this.now())
      return {
        ResponseCode: "0",
        ResponseDescription: "The service request has been accepted successsfully",
        MerchantRequestID: t.MerchantRequestID,
        CheckoutRequestID,
        ResultCode: "4999",
        ResultDesc: "The transaction is still under processing",
      };
    this.tick();
    return {
      ResponseCode: "0",
      ResponseDescription: "The service request has been accepted successsfully",
      MerchantRequestID: t.MerchantRequestID,
      CheckoutRequestID,
      ResultCode: String(t.resultCode),
      ResultDesc: t.resultDesc,
    };
  }
}
