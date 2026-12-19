import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { createHmac } from "node:crypto";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32dec = (s) => {
  const t = String(s).toUpperCase().replace(/[\s=]/g, "");
  need(
    /^[A-Z2-7]+$/.test(t) && t.length >= 16,
    "secret must be Base32 (A-Z, 2-7), at least 16 characters",
  );
  let bits = "",
    out = [];
  for (const c of t) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  for (let k = 0; k + 8 <= bits.length; k += 8) out.push(parseInt(bits.slice(k, k + 8), 2));
  return Buffer.from(out);
};
export const hotp = (key, counter, algo = "sha1", digits = 6) => {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(counter));
  const h = createHmac(algo, key).update(c).digest(),
    o = h[h.length - 1] & 15,
    bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
};
export default svc({
  id: "CYB-201",
  lab: "CYBLAB",
  title: "One-time passwords: HOTP / TOTP (RFC 4226 / 6238), drift window & guess probability",
  summary:
    "Generates HOTP and TOTP codes from a Base32 secret with SHA-1/256/512 and 6-8 digits, verifies a submitted code across a configurable drift window (reporting the detected clock drift), builds the otpauth:// provisioning URI and quantifies the brute-force success chance and the replay rule a server must enforce.",
  fields: [
    f("secret", "text", "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
    f("algorithm", "text", "sha1", "algorithm", ["sha1", "sha256", "sha512"]),
    f("digits", "number", 8),
    f("periodSec", "number", 30),
    f("unixTime", "number", 59),
    f("submittedCode", "text", "94287082"),
    f("window", "number", 1, "accepted steps either side"),
    f("hotpCounter", "number", 0),
    f("account", "text", "student1@college.example"),
    f("issuer", "text", "VTL"),
  ],
  run(i) {
    need(
      [6, 7, 8].includes(i.digits) &&
        i.periodSec >= 10 &&
        i.periodSec <= 120 &&
        i.window >= 0 &&
        i.window <= 5 &&
        i.unixTime >= 0 &&
        i.hotpCounter >= 0,
      "digits 6-8, period 10-120s, window 0-5",
    );
    const key = b32dec(i.secret),
      step = Math.floor(i.unixTime / i.periodSec),
      codes = [];
    for (let d = -i.window; d <= i.window; d++)
      if (step + d >= 0)
        codes.push({
          offsetSteps: d,
          counter: step + d,
          code: hotp(key, step + d, i.algorithm, i.digits),
        });
    const hit = codes.find((c) => c.code === String(i.submittedCode).trim());
    return {
      counter: step,
      totp: hotp(key, step, i.algorithm, i.digits),
      secondsLeftInStep: i.periodSec - (i.unixTime % i.periodSec),
      hotpAtCounter: hotp(key, i.hotpCounter, i.algorithm, i.digits),
      acceptedCodesInWindow: codes,
      submittedAccepted: !!hit,
      detectedClockDriftSteps: hit ? hit.offsetSteps : null,
      detectedClockDriftSeconds: hit ? hit.offsetSteps * i.periodSec : null,
      serverMustRecord: hit
        ? `counter ${hit.counter} as used: reject any later attempt with counter <= ${hit.counter} (stops replay of an intercepted code within its validity)`
        : "wrong or expired code: count the failure and rate-limit",
      guessChancePerAttemptPct: round(((2 * i.window + 1) / 10 ** i.digits) * 100, 6),
      provisioningUri: `otpauth://totp/${encodeURIComponent(i.issuer)}:${encodeURIComponent(i.account)}?secret=${i.secret.replace(/\s/g, "")}&issuer=${encodeURIComponent(i.issuer)}&algorithm=${i.algorithm.toUpperCase()}&digits=${i.digits}&period=${i.periodSec}`,
      note: 'RFC 6238 test vector: secret "12345678901234567890", T=59 s, SHA-1, 8 digits -> 94287082.',
    };
  },
});
