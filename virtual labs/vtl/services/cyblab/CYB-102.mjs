import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Frequency-analysis cryptanalysis of Caesar and Vigenere ciphers (chi-squared on English letter frequencies, index of coincidence).
const EN = [
  8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406, 6.749,
  7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.36, 0.15, 1.974, 0.074,
];
const SAMPLE =
  "The network engineer checked every cable in the server room before the college opened. Users had reported slow access to the learning portal, and the logs showed repeated timeouts on the main switch. After replacing a faulty uplink and updating the configuration, the response time returned to normal and the team recorded the fix in the incident register for future reference by the whole department.";
const clean = (s) => s.toUpperCase().replace(/[^A-Z]/g, ""),
  shift = (s, k) =>
    [...s]
      .map((c) => String.fromCharCode(((c.charCodeAt(0) - 65 - k + 26 * 100) % 26) + 65))
      .join("");
const chi = (s) => {
  const n = s.length,
    c = Array(26).fill(0);
  for (const x of s) c[x.charCodeAt(0) - 65]++;
  return c.reduce((t, o, k) => t + (o - (EN[k] / 100) * n) ** 2 / ((EN[k] / 100) * n), 0);
};
const ic = (s) => {
  const n = s.length,
    c = Array(26).fill(0);
  for (const x of s) c[x.charCodeAt(0) - 65]++;
  return c.reduce((t, o) => t + o * (o - 1), 0) / (n * (n - 1) || 1);
};
export default svc({
  id: "CYB-102",
  lab: "CYBLAB",
  title: "Classical cipher cryptanalysis: Caesar brute force & Vigenere key recovery",
  summary:
    "Encrypts a sample (or takes your ciphertext) and then breaks it: ranks all 26 Caesar shifts by chi-squared fit to English, estimates the Vigenere key length from the index of coincidence and recovers each key letter, proving why classical ciphers fail.",
  fields: [
    f("mode", "text", "vigenere", "", ["caesar", "vigenere"]),
    f("ciphertext", "area", "", "blank = encrypt the built-in sample"),
    f("demoKey", "text", "LAB", "key used to build the demo ciphertext"),
  ],
  run(i) {
    let C = clean(i.ciphertext);
    const key = clean(i.demoKey);
    if (!C) {
      need(key.length >= 1, "demoKey needs letters");
      const P = clean(SAMPLE);
      C =
        i.mode === "caesar"
          ? shift(P, -(key.charCodeAt(0) - 65))
          : [...P].map((c, k) => shift(c, -(key.charCodeAt(k % key.length) - 65))).join("");
    }
    need(C.length >= 30, "ciphertext too short (>= 30 letters) for frequency analysis");
    if (i.mode === "caesar") {
      const r = Array.from({ length: 26 }, (_, k) => ({
        shift: k,
        chiSquared: round(chi(shift(C, k)), 1),
        preview: shift(C, k).slice(0, 40),
      })).sort((a, b) => a.chiSquared - b.chiSquared);
      return {
        ciphertextLetters: C.length,
        bestShift: r[0].shift,
        best: r[0],
        top3: r.slice(0, 3),
        confidence:
          r[1].chiSquared / r[0].chiSquared > 2 ? "high" : "low (text too short or not English)",
        keySpace: 26,
        lesson: "Only 26 keys: exhaustive search is instant.",
      };
    }
    need(C.length >= 80, "Vigenere analysis needs >= 80 letters");
    const cols = (L) =>
        Array.from({ length: L }, (_, c) => [...C].filter((_, k) => k % L === c).join("")),
      scores = Array.from({ length: 11 }, (_, k) => {
        const L = k + 2,
          avg = cols(L).reduce((t, s) => t + ic(s), 0) / L;
        return { keyLength: L, avgIndexOfCoincidence: round(avg, 4) };
      }),
      maxIc = Math.max(...scores.map((s) => s.avgIndexOfCoincidence)),
      L = scores.find((s) => s.avgIndexOfCoincidence >= maxIc - 0.006).keyLength;
    const keyRec = cols(L).map(
        (s) =>
          Array.from({ length: 26 }, (_, k) => [k, chi(shift(s, k))]).sort(
            (a, b) => a[1] - b[1],
          )[0][0],
      ),
      K = keyRec.map((k) => String.fromCharCode(65 + k)).join(""),
      plain = [...C].map((c, k) => shift(c, keyRec[k % L])).join("");
    return {
      ciphertextLetters: C.length,
      indexOfCoincidenceByKeyLength: scores,
      estimatedKeyLength: L,
      recoveredKey: K,
      matchesDemoKey: !i.ciphertext.trim()
        ? K === key || K.startsWith(key) || key.startsWith(K.slice(0, key.length))
        : null,
      plaintextPreview: plain.slice(0, 120),
      referenceIc: { english: 0.066, random: 0.038 },
      lesson:
        "IC near 0.066 means each column is a single Caesar cipher. Long keys and short messages resist this; one-time pads and modern ciphers (AES) do not have this weakness.",
    };
  },
});
