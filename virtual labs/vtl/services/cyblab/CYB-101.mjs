import { createHash, createHmac } from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const ALG = ["md5", "sha1", "sha256", "sha512"];
const diffBits = (a, b) => {
  let d = 0;
  for (let k = 0; k < a.length; k++) {
    let x = a[k] ^ b[k];
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
};
export default svc({
  id: "CYB-101",
  lab: "CYBLAB",
  title: "Hash & HMAC workbench: avalanche effect and truncated-collision (birthday) experiment",
  summary:
    "Computes real digests and HMACs, measures the avalanche effect of a one-bit input change, and finds an actual collision on a truncated hash to show the birthday bound (~2^(n/2)) versus brute-force preimage cost (~2^n).",
  fields: [
    f("text", "text", "Transfer KES 5,000 to account 12345"),
    f("hmacKey", "text", "lab-secret"),
    f("truncateBits", "number", 24),
    f("seed", "text", "bday"),
  ],
  run(i) {
    need(i.truncateBits >= 8 && i.truncateBits <= 30, "truncateBits 8-30");
    const out = {
      digests: {},
      hmacSha256: createHmac("sha256", i.hmacKey).update(i.text).digest("hex"),
    };
    for (const a of ALG) out.digests[a] = createHash(a).update(i.text).digest("hex");
    const buf = Buffer.from(i.text),
      alt = Buffer.from(buf);
    alt[alt.length - 1] ^= 1;
    out.avalanche = ALG.map((a) => {
      const h1 = createHash(a).update(buf).digest(),
        h2 = createHash(a).update(alt).digest();
      return {
        algorithm: a,
        bits: h1.length * 8,
        bitsChanged: diffBits(h1, h2),
        changedPct: round((diffBits(h1, h2) / (h1.length * 8)) * 100, 1),
      };
    });
    out.avalancheNote = "One flipped input bit should change about 50% of output bits.";
    const mask = i.truncateBits === 32 ? 0xffffffff : 2 ** i.truncateBits - 1,
      seen = new Map();
    let tries = 0,
      col = null;
    for (let n = 0; n < 6e6 && !col; n++) {
      tries++;
      const m = `${i.seed}:${n}`,
        k = createHash("sha256").update(m).digest().readUInt32BE(0) & mask;
      if (seen.has(k))
        col = {
          a: seen.get(k),
          b: m,
          truncatedHash: k.toString(16).padStart(Math.ceil(i.truncateBits / 4), "0"),
        };
      else seen.set(k, m);
    }
    out.collision = col
      ? {
          found: true,
          messages: [col.a, col.b],
          sharedTruncatedHash: col.truncatedHash,
          attempts: tries,
          expectedAttemptsBirthday: Math.round(Math.sqrt((Math.PI / 2) * 2 ** i.truncateBits)),
          expectedAttemptsPreimage: 2 ** i.truncateBits,
        }
      : { found: false, attempts: tries };
    out.lesson = `A ${i.truncateBits}-bit digest collides after about 2^${i.truncateBits / 2} tries, not 2^${i.truncateBits}. This is why digests of 128 bits or fewer are unsafe for integrity and why SHA-256 (128-bit collision resistance) is the baseline. MD5 and SHA-1 have practical collision attacks: do not use them for signatures.`;
    return out;
  },
});
