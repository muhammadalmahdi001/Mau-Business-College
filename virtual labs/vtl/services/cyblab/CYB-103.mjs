import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const COMMON =
  "password 123456 12345678 qwerty abc123 monkey letmein dragon 111111 baseball iloveyou trustno1 sunshine master welcome shadow ashley football jesus michael ninja mustang password1 admin login passw0rd starwars hello freedom whatever qazwsx 654321 superman 1qaz2wsx kenya nairobi college student".split(
    " ",
  );
const LEET = { 0: "o", 1: "l", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" },
  WALKS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890"];
const RATES = {
  "md5 (fast hash, GPU rig)": 1e11,
  "sha256 (fast hash, GPU rig)": 2e10,
  "bcrypt cost 12 (GPU rig)": 2e4,
  "argon2id (sensible params)": 1e3,
  "online login with lockout": 1 / 10,
};
const human = (s) =>
  s < 1
    ? "< 1 second"
    : s < 60
      ? `${Math.round(s)} seconds`
      : s < 3600
        ? `${Math.round(s / 60)} minutes`
        : s < 86400
          ? `${round(s / 3600, 1)} hours`
          : s < 3.15e7
            ? `${Math.round(s / 86400)} days`
            : s < 3.15e9
              ? `${round(s / 3.15e7, 1)} years`
              : s < 3.15e15
                ? `${(s / 3.15e7).toExponential(1)} years`
                : "longer than the age of the universe";
export default svc({
  id: "CYB-103",
  lab: "CYBLAB",
  title: "Password strength: pattern-aware entropy and crack-time by hashing scheme",
  summary:
    "Estimates guessability the way attackers think: brute-force pool size, then penalties for dictionary words, leetspeak, keyboard walks, sequences, repeats and years; converts to crack time for fast vs slow hashing schemes (stated guess-rate assumptions).",
  fields: [
    f("password", "text", "Nairobi2024!"),
    f(
      "passphraseWords",
      "number",
      0,
      "if >0, also rate a random passphrase of N words from a 7776-word list",
    ),
  ],
  run(i) {
    const p = i.password;
    need(p.length >= 1 && p.length <= 128, "password 1-128 chars");
    const pool =
        (/[a-z]/.test(p) ? 26 : 0) +
        (/[A-Z]/.test(p) ? 26 : 0) +
        (/\d/.test(p) ? 10 : 0) +
        (/[^A-Za-z0-9]/.test(p) ? 33 : 0),
      naive = p.length * Math.log2(pool || 1),
      low = p.toLowerCase(),
      plain = [...low].map((c) => LEET[c] || c).join(""),
      found = [],
      covered = Array(p.length).fill(false),
      mark = (s, e, why) => {
        found.push({ pattern: why, text: p.slice(s, e) });
        for (let k = s; k < e; k++) covered[k] = true;
      };
    const kind = Array(p.length).fill(null),
      set = (st, en, k) => {
        for (let x = st; x < en; x++) if (!kind[x]) kind[x] = k;
      };
    let rank;
    for (const w of COMMON) {
      const k = plain.indexOf(w);
      if (k >= 0 && w.length >= 4) {
        const leet = low.indexOf(w) < 0;
        found.push({
          pattern: `common word/password "${w}"${leet ? " (leetspeak)" : ""}`,
          text: p.slice(k, k + w.length),
        });
        set(k, k + w.length, leet ? "leet" : "dict");
        rank = rank ?? COMMON.indexOf(w) + 1;
      }
    }
    for (const w of WALKS)
      for (let k = 0; k + 4 <= low.length; k++) {
        const s4 = low.slice(k, k + 4);
        if (w.includes(s4) || [...w].reverse().join("").includes(s4)) {
          if (
            !found.some(
              (x) =>
                x.pattern === "keyboard walk / sequence" &&
                x.text.length &&
                p.indexOf(x.text) <= k &&
                k < p.indexOf(x.text) + x.text.length,
            )
          )
            found.push({ pattern: "keyboard walk / sequence", text: p.slice(k, k + 4) });
          set(k, k + 4, "walk");
        }
      }
    for (let k = 0; k + 3 <= low.length; k++)
      if (low[k] === low[k + 1] && low[k] === low[k + 2]) {
        found.push({ pattern: "repeated character", text: p.slice(k, k + 3) });
        set(k, k + 3, "repeat");
      }
    const y = p.match(/(19|20)\d\d/);
    if (y) {
      found.push({ pattern: "year", text: y[0] });
      set(y.index, y.index + 4, "year");
    }
    const BITS = { dict: 12, leet: 14, walk: 8, repeat: 5, year: 7 };
    let segBits = 0,
      free = 0;
    for (let k = 0; k < p.length; ) {
      if (!kind[k]) {
        free++;
        k++;
        continue;
      }
      let e = k;
      while (e < p.length && kind[e] === kind[k]) e++;
      segBits += BITS[kind[k]];
      k = e;
    }
    const effBits = segBits + free * Math.log2(pool || 1),
      exact =
        rank && free === 0 && found.length === 1 && found[0].text.length === p.length
          ? Math.log2(rank) + 1
          : effBits,
      E = Math.min(naive, exact),
      out = {
        length: p.length,
        characterPool: pool,
        naiveEntropyBits: round(naive, 1),
        patternsFound: found,
        effectiveEntropyBits: round(E, 1),
        crackTime: Object.fromEntries(
          Object.entries(RATES).map(([k, r]) => [k, human(2 ** (E - 1) / r)]),
        ),
        rating:
          E < 28
            ? "VERY WEAK"
            : E < 40
              ? "WEAK"
              : E < 60
                ? "FAIR"
                : E < 80
                  ? "STRONG"
                  : "VERY STRONG",
        rateAssumptions:
          "guesses/second are illustrative offline-attack assumptions, not measurements",
      };
    if (i.passphraseWords > 0) {
      need(i.passphraseWords <= 12, "passphraseWords <= 12");
      const b = i.passphraseWords * Math.log2(7776);
      out.passphrase = {
        words: i.passphraseWords,
        entropyBits: round(b, 1),
        crackTimeBcrypt12: human(2 ** (b - 1) / 2e4),
        note: "Random words (diceware-style) are strong AND memorable, only if chosen by a random process, not by you.",
      };
    }
    out.advice = [
      "Use a password manager and unique random passwords",
      "Prefer long passphrases over complexity rules",
      "Enable multi-factor authentication",
      "Store with bcrypt/argon2 and check against breached-password lists",
    ];
    return out;
  },
});
