// Employer e-signature of attachment logbooks: one-time link token + one-time code (sent over a different channel), typed-name consent,
// document hash, Ed25519-signed signature record, hash-chained evidence log, revocation and independent verification.
import crypto from "node:crypto";
import { VErr, sha } from "../util.mjs";
export const TTL_MS = 7 * 86400000,
  MAX_OTP_TRIES = 5;
const S = (store) => store.scope("esign"),
  canon = (v) =>
    Array.isArray(v)
      ? `[${v.map(canon).join(",")}]`
      : v && typeof v === "object"
        ? `{${Object.keys(v)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
            .join(",")}}`
        : JSON.stringify(v);
export const docHash = (entries) =>
  crypto.createHash("sha256").update(canon(entries)).digest("hex");
const keyPair = (store) => {
  let k = S(store).get("key");
  if (!k) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    k = {
      priv: privateKey.export({ type: "pkcs8", format: "pem" }),
      pub: publicKey.export({ type: "spki", format: "pem" }),
      createdAt: new Date().toISOString(),
    };
    S(store).put("key", k);
  }
  return k;
};
export const publicKeyInfo = (store) => {
  const k = keyPair(store);
  return {
    pem: k.pub,
    fingerprint: crypto.createHash("sha256").update(k.pub).digest("hex").slice(0, 32),
  };
};
const otpHash = (salt, otp) => crypto.createHash("sha256").update(`${salt}:${otp}`).digest("hex"),
  eq = (a, b) => {
    const x = Buffer.from(a),
      y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
const log = (rec, ev) => {
  const prev = rec.log.at(-1)?.hash || "GENESIS",
    e = { ...ev };
  e.hash = sha(prev + JSON.stringify(ev));
  e.prev = prev;
  rec.log.push(e);
};
export const verifyLog = (rec) => {
  let prev = "GENESIS";
  for (const [k, e] of rec.log.entries()) {
    const { hash, prev: p, ...ev } = e;
    if (p !== prev || hash !== sha(prev + JSON.stringify(ev)))
      return { intact: false, brokenAt: k + 1 };
    prev = hash;
  }
  return { intact: true, events: rec.log.length };
};
export function createRequest(
  store,
  { studentId, studentName, entries, period, employerName, employerEmail, employerPhone, nowIso },
) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 400)
    throw new VErr("entries: 1-400 logbook entries");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(employerEmail))
    throw new VErr("employerEmail is not a valid address");
  if (!/^\+[1-9]\d{7,14}$/.test(employerPhone))
    throw new VErr(
      "employerPhone must be E.164 (+2547...): the one-time code is sent there, not by email",
    );
  if (!employerName || employerName.trim().length < 3)
    throw new VErr("employerName (the signer's full name) is required");
  const id = "esig-" + crypto.randomBytes(5).toString("hex"),
    token = crypto.randomBytes(32).toString("base64url"),
    otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0"),
    salt = crypto.randomBytes(8).toString("hex"),
    now = new Date(nowIso);
  const rec = {
    id,
    studentId,
    studentName,
    period,
    entries,
    docHash: docHash(entries),
    employer: { name: employerName.trim(), email: employerEmail, phone: employerPhone },
    tokenHash: sha(token),
    otpSalt: salt,
    otpHash: otpHash(salt, otp),
    status: "PENDING",
    tries: 0,
    createdAt: nowIso,
    expiresAt: new Date(+now + TTL_MS).toISOString(),
    log: [],
  };
  log(rec, { t: "requested", at: nowIso, by: studentId, docHash: rec.docHash });
  S(store).put("req:" + id, rec);
  S(store).put("tok:" + rec.tokenHash, id);
  return { id, token, otp, rec };
}
const byToken = (store, token) => {
  const id = S(store).get("tok:" + sha(String(token || "")));
  if (!id) throw new VErr("this signing link is not valid", undefined, 404);
  return S(store).get("req:" + id);
};
const live = (rec, now) => {
  if (rec.status === "SIGNED") throw new VErr("this logbook was already signed", undefined, 409);
  if (rec.status === "REVOKED") throw new VErr("this request was withdrawn", undefined, 410);
  if (rec.status === "LOCKED")
    throw new VErr(
      "too many wrong codes: this request is locked, ask the student to request again",
      undefined,
      423,
    );
  if (new Date(rec.expiresAt) < now)
    throw new VErr("this signing link has expired", undefined, 410);
};
export const statement = (rec) =>
  `I, ${rec.employer.name}, confirm that the ${rec.entries.length} logbook entries above (document fingerprint ${rec.docHash.slice(0, 16)}…) are a true and accurate record of the work done by ${rec.studentName} during ${rec.period}.`;
export function viewByToken(store, token, nowIso) {
  const rec = byToken(store, token);
  live(rec, new Date(nowIso));
  log(rec, { t: "viewed", at: nowIso });
  S(store).put("req:" + rec.id, rec);
  return {
    requestId: rec.id,
    student: rec.studentName,
    period: rec.period,
    employerName: rec.employer.name,
    entries: rec.entries,
    docHash: rec.docHash,
    statement: statement(rec),
    expiresAt: rec.expiresAt,
  };
}
export function signByToken(store, token, { otp, typedName, agree, ip = "", ua = "" }, nowIso) {
  const rec = byToken(store, token),
    now = new Date(nowIso);
  live(rec, now);
  if (!eq(otpHash(rec.otpSalt, String(otp || "")), rec.otpHash)) {
    rec.tries++;
    log(rec, { t: "otp-failed", at: nowIso, n: rec.tries });
    if (rec.tries >= MAX_OTP_TRIES) {
      rec.status = "LOCKED";
      log(rec, { t: "locked", at: nowIso });
    }
    S(store).put("req:" + rec.id, rec);
    throw new VErr(
      rec.status === "LOCKED"
        ? "wrong code: request locked after too many attempts"
        : `wrong code (${MAX_OTP_TRIES - rec.tries} attempts left)`,
      undefined,
      403,
    );
  }
  if (agree !== true) throw new VErr("you must tick the confirmation to sign");
  const norm = (s) =>
    String(s || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  if (norm(typedName) !== norm(rec.employer.name))
    throw new VErr("the typed name must match the signer name on the request exactly");
  if (docHash(rec.entries) !== rec.docHash)
    throw new VErr(
      "the logbook content changed since it was sent for signing: refusing to sign",
      undefined,
      409,
    );
  const body = {
      requestId: rec.id,
      docHash: rec.docHash,
      student: rec.studentName,
      period: rec.period,
      signer: rec.employer.name,
      signerEmail: rec.employer.email,
      typedName: typedName.trim(),
      statementHash: sha(statement(rec)),
      signedAt: nowIso,
      ipHash: sha(ip).slice(0, 16),
      uaHash: sha(ua).slice(0, 16),
    },
    k = keyPair(store),
    sig = crypto
      .sign(null, Buffer.from(canon(body)), crypto.createPrivateKey(k.priv))
      .toString("base64");
  rec.status = "SIGNED";
  rec.signature = { body, sig, alg: "Ed25519", keyFingerprint: publicKeyInfo(store).fingerprint };
  log(rec, { t: "signed", at: nowIso, sig: sig.slice(0, 24) });
  S(store).put("req:" + rec.id, rec);
  return { requestId: rec.id, status: rec.status, signature: rec.signature };
}
export function revoke(store, id, by, reason, nowIso) {
  const rec = S(store).get("req:" + id);
  if (!rec) throw new VErr("no such request", undefined, 404);
  if (rec.status === "REVOKED") return rec;
  rec.statusBefore = rec.status;
  rec.status = "REVOKED";
  log(rec, { t: "revoked", at: nowIso, by, reason: String(reason).slice(0, 200) });
  S(store).put("req:" + id, rec);
  return rec;
}
export const getRequest = (store, id) => S(store).get("req:" + id);
export const listRequests = (store) =>
  S(store)
    .keys("req:")
    .map((k) => S(store).get(k));
export function verifyRecord(store, id) {
  const rec = S(store).get("req:" + id);
  if (!rec) throw new VErr("no such request", undefined, 404);
  const out = {
    requestId: id,
    status: rec.status,
    contentMatchesFingerprint: docHash(rec.entries) === rec.docHash,
    evidenceLog: verifyLog(rec),
    signatureValid: null,
    signatureMatchesDocument: null,
  };
  if (rec.signature) {
    const k = keyPair(store);
    out.signatureValid = crypto.verify(
      null,
      Buffer.from(canon(rec.signature.body)),
      crypto.createPublicKey(k.pub),
      Buffer.from(rec.signature.sig, "base64"),
    );
    out.signatureMatchesDocument = rec.signature.body.docHash === docHash(rec.entries);
    out.signedBy = rec.signature.body.signer;
    out.signedAt = rec.signature.body.signedAt;
  }
  out.trustworthy =
    out.contentMatchesFingerprint &&
    out.evidenceLog.intact &&
    (rec.status !== "SIGNED" || (out.signatureValid && out.signatureMatchesDocument));
  out.revoked =
    rec.status === "REVOKED" || (rec.statusBefore === "SIGNED" && rec.status === "REVOKED");
  return out;
}
export function certificate(store, id) {
  const rec = S(store).get("req:" + id);
  if (!rec?.signature) throw new VErr("no signed record for this request");
  const b = rec.signature.body,
    v = verifyRecord(store, id);
  return [
    "CERTIFICATE OF E-SIGNATURE — ATTACHMENT LOGBOOK",
    `Request: ${id}`,
    `Student: ${rec.studentName}   Period: ${rec.period}`,
    `Entries: ${rec.entries.length}   Document SHA-256: ${rec.docHash}`,
    `Signed by: ${b.signer} <${b.signerEmail}> (typed name "${b.typedName}")`,
    `Signed at: ${b.signedAt}`,
    `Algorithm: Ed25519   Key fingerprint: ${rec.signature.keyFingerprint}`,
    `Signature: ${rec.signature.sig}`,
    `Statement agreed: ${statement(rec)}`,
    `Verification now: content ${v.contentMatchesFingerprint ? "matches" : "DOES NOT MATCH"}, signature ${v.signatureValid ? "valid" : "INVALID"}, evidence log ${v.evidenceLog.intact ? "intact" : "BROKEN"}`,
    "Evidence log:",
    ...rec.log.map((e, k) => `  ${k + 1}. ${e.at} ${e.t}${e.by ? " by " + e.by : ""}`),
    "Note: an electronic signature of this kind is evidence of intent and integrity; whether the institution or regulator accepts it for assessment is a policy decision.",
  ].join("\n");
}
