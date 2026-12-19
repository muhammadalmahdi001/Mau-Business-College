import { createHash } from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need, rng } from "../../core/util.mjs";
// Textbook RSA with BigInt: key generation, encrypt/decrypt, sign/verify, tamper detection and factoring attack on small moduli.
const mp = (b, e, m) => {
  let r = 1n;
  b %= m;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
};
const prime = (n) => {
  n = BigInt(n);
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n]) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n,
    s = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    s++;
  }
  for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n]) {
    let x = mp(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let ok = false;
    for (let k = 1; k < s; k++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
  }
  return true;
};
const egcd = (a, b) =>
  b === 0n ? [a, 1n, 0n] : (([g, x, y]) => [g, y, x - (a / b) * y])(egcd(b, a % b));
const inv = (a, m) => {
  const [g, x] = egcd(((a % m) + m) % m, m);
  need(g === 1n, "e and phi(n) are not coprime");
  return ((x % m) + m) % m;
};
export default svc({
  id: "CYB-104",
  lab: "CYBLAB",
  title: "RSA from first principles: keys, signatures and factoring a weak modulus",
  summary:
    "Generates an RSA key pair from two primes (supplied or seeded, verified by Miller-Rabin), encrypts and decrypts a message, signs and verifies a digest, shows tampering is caught, then factors the modulus by trial division to show why key size matters.",
  fields: [
    f("p", "number", 0, "0 = generate"),
    f("q", "number", 0, "0 = generate"),
    f("e", "number", 65537),
    f("message", "text", "PAY 500"),
    f("seed", "text", "rsa-1"),
    f("primeMaxBits", "number", 20),
  ],
  run(i) {
    const r = rng(i.seed),
      bits = Math.min(Math.max(i.primeMaxBits, 10), 24),
      gen = () => {
        for (;;) {
          const c = r.int(2 ** (bits - 1), 2 ** bits - 1) | 1;
          if (prime(c)) return c;
        }
      };
    let p = i.p || gen(),
      q = i.q || gen();
    while (!i.q && q === p) q = gen();
    need(prime(p) && prime(q), "p and q must be prime");
    need(p !== q, "p and q must differ");
    const P = BigInt(p),
      Q = BigInt(q),
      n = P * Q,
      phi = (P - 1n) * (Q - 1n);
    need(n > 255n, "n must exceed 255 so each character fits");
    let e = BigInt(i.e);
    if (egcd(e, phi)[0] !== 1n || e >= phi) e = 17n;
    const d = inv(e, phi),
      codes = [...i.message].map((c) => BigInt(c.charCodeAt(0)));
    need(
      codes.every((c) => c < n),
      "a character code exceeds n",
    );
    const enc = codes.map((m) => mp(m, e, n)),
      dec = enc.map((c) => mp(c, d, n)),
      digest = BigInt("0x" + createHash("sha256").update(i.message).digest("hex").slice(0, 8)) % n,
      sig = mp(digest, d, n),
      okSig = mp(sig, e, n) === digest,
      tampered =
        BigInt(
          "0x" +
            createHash("sha256")
              .update(i.message + "0")
              .digest("hex")
              .slice(0, 8),
        ) % n;
    let steps = 0,
      found = null;
    const t0 = Date.now();
    for (let k = 3n; k * k <= n; k += 2n) {
      steps++;
      if (n % k === 0n) {
        found = k;
        break;
      }
      if (steps > 5e6) break;
    }
    return {
      primes: { p, q },
      publicKey: { n: String(n), e: String(e) },
      privateKey: { d: String(d), phi: String(phi) },
      modulusBits: n.toString(2).length,
      ciphertext: enc.map(String),
      decrypted: String.fromCharCode(...dec.map(Number)),
      roundTripOk: String.fromCharCode(...dec.map(Number)) === i.message,
      signature: String(sig),
      signatureValid: okSig,
      tamperedMessageVerifies: mp(sig, e, n) === tampered,
      factoringAttack: found
        ? {
            factorFound: String(found),
            stepsTried: steps,
            ms: Date.now() - t0,
            privateKeyRecoverable: true,
          }
        : { factorFound: null, stepsTried: steps },
      warnings: [
        "Textbook RSA has no padding: identical plaintexts give identical ciphertexts and it is malleable. Real systems use RSA-OAEP / RSA-PSS with >= 2048-bit keys.",
        `A ${n.toString(2).length}-bit modulus fell in ${steps} trial divisions; 2048-bit moduli are ~2^1024 times harder.`,
      ],
    };
  },
});
