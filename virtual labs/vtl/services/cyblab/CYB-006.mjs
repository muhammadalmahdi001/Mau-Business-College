import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
const COMMON = [
  "password",
  "123456",
  "12345678",
  "qwerty",
  "letmein",
  "admin",
  "welcome",
  "iloveyou",
  "abc123",
  "password1",
  "kenya2024",
];
export default svc({
  id: "CYB-006",
  lab: "CYBLAB",
  title: "Password policy & storage design review",
  summary:
    "Scores a TRAINING password (entropy, common-password and pattern checks), shows scrypt salted hashing and verification, and compares brute-force time against fast unsalted hashes.",
  fields: [
    f("password", "text", "Summer2024!"),
    f("guessesPerSecFastHash", "number", 1e10),
    f("guessesPerSecScrypt", "number", 2e4),
  ],
  run(i) {
    const p = String(i.password);
    need(
      p.length > 0 && p.length <= 128,
      "password 1-128 chars (use a training value, never a real password)",
    );
    const pools = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].map((r, k) =>
        r.test(p) ? [26, 26, 10, 33][k] : 0,
      ),
      pool = sum(pools),
      bits = p.length * Math.log2(pool || 1),
      issues = [];
    const lower = p.toLowerCase();
    if (COMMON.some((c) => lower.includes(c))) issues.push("Contains a very common password");
    if (/(.)\1{2,}/.test(p)) issues.push("Repeated characters");
    if (/(0123|1234|2345|abcd|qwer)/i.test(p)) issues.push("Sequential/keyboard pattern");
    if (/(19|20)\d{2}/.test(p)) issues.push("Contains a year");
    if (p.length < 12) issues.push("Shorter than 12 characters");
    const eff = issues.some((x) => x.startsWith("Contains a very") || x.startsWith("Sequential"))
      ? Math.min(bits, 20)
      : issues.length
        ? bits * 0.7
        : bits;
    const salt = crypto.randomBytes(16),
      t0 = process.hrtime.bigint(),
      h = crypto.scryptSync(p, salt, 32, { N: 16384 }),
      ms = Number(process.hrtime.bigint() - t0) / 1e6,
      again = crypto.scryptSync(p, salt, 32, { N: 16384 }),
      other = crypto.scryptSync(p, crypto.randomBytes(16), 32, { N: 16384 }),
      tm = (g) => {
        const s = 2 ** eff / 2 / g;
        return s < 1
          ? "< 1 second"
          : s < 3600
            ? `${round(s / 60, 1)} minutes`
            : s < 86400 * 365
              ? `${round(s / 86400, 1)} days`
              : `${round(s / 86400 / 365, 1)} years`;
      };
    return {
      estimatedEntropyBits: round(eff, 1),
      rawCharsetBits: round(bits, 1),
      issues,
      rating: eff < 40 ? "weak" : eff < 60 ? "fair" : eff < 80 ? "good" : "strong",
      storage: {
        algorithm: "scrypt N=16384",
        saltHex: salt.toString("hex"),
        hashHex: h.toString("hex"),
        hashMs: round(ms, 1),
        verifyCorrect: crypto.timingSafeEqual(h, again),
        sameSecretDifferentSaltDifferentHash: !h.equals(other),
        md5OfPasswordNeverStore: "not shown: unsalted fast hashes are never acceptable",
      },
      estimatedCrackTime: {
        unsaltedFastHash: tm(i.guessesPerSecFastHash),
        scryptSalted: tm(i.guessesPerSecScrypt),
      },
    };
  },
});
