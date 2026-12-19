import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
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
export default svc({
  id: "CYB-105",
  lab: "CYBLAB",
  title: "Diffie-Hellman key exchange, man-in-the-middle and discrete-log brute force",
  summary:
    "Runs a Diffie-Hellman exchange with modular exponentiation, then replays it with an active attacker who negotiates separate keys with each side, and brute-forces a small private exponent to show why unauthenticated and small-group DH is unsafe.",
  fields: [
    f("p", "number", 2147483647, "prime modulus (2^31-1 default)"),
    f("g", "number", 16807),
    f("alicePrivate", "number", 123456),
    f("bobPrivate", "number", 654321),
    f("malloryPrivate", "number", 777777),
  ],
  run(i) {
    need(i.p > 5 && i.g > 1 && i.g < i.p, "need p > 5 and 1 < g < p");
    for (let k = 2; k * k <= i.p; k++) need(i.p % k !== 0, "p must be prime");
    for (const x of ["alicePrivate", "bobPrivate", "malloryPrivate"])
      need(i[x] > 1 && i[x] < i.p - 1, `${x} must be in 2..p-2`);
    const p = BigInt(i.p),
      g = BigInt(i.g),
      a = BigInt(i.alicePrivate),
      b = BigInt(i.bobPrivate),
      m = BigInt(i.malloryPrivate),
      A = mp(g, a, p),
      B = mp(g, b, p),
      M = mp(g, m, p),
      sAlice = mp(B, a, p),
      sBob = mp(A, b, p),
      sAM = mp(M, a, p),
      sMA = mp(A, m, p),
      sBM = mp(M, b, p),
      sMB = mp(B, m, p);
    let steps = 0,
      cur = 1n,
      found = null;
    for (let x = 1n; x <= 5000000n; x++) {
      cur = (cur * g) % p;
      steps++;
      if (cur === A) {
        found = x;
        break;
      }
    }
    return {
      publicValues: { A: String(A), B: String(B) },
      honestExchange: {
        aliceSecret: String(sAlice),
        bobSecret: String(sBob),
        agree: sAlice === sBob,
      },
      mitm: {
        aliceThinksSheSharesWithBob: String(sAM),
        malloryWithAlice: String(sMA),
        bobThinksHeSharesWithAlice: String(sBM),
        malloryWithBob: String(sMB),
        aliceMalloryMatch: sAM === sMA,
        bobMalloryMatch: sBM === sMB,
        attackerCanDecryptAndRelay: sAM === sMA && sBM === sMB,
        endToEndKeyShared: sAM === sBM,
      },
      discreteLogBruteForce: found
        ? {
            recoveredExponent: String(found),
            stepsTried: steps,
            matchesAlicePrivate: found === a || mp(g, found, p) === A,
            note: "Any exponent giving A breaks the secret",
          }
        : { recoveredExponent: null, stepsTried: steps, note: "not found within 5,000,000 steps" },
      lessons: [
        "DH gives confidentiality against passive eavesdroppers only: authenticate the public values (signatures/certificates) to stop MITM.",
        "Use >= 2048-bit groups or elliptic-curve DH (X25519); 31-bit groups fall in seconds.",
        "Derive session keys from the shared secret with a KDF; use ephemeral keys for forward secrecy.",
      ],
    };
  },
});
