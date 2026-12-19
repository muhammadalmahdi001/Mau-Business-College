import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const enc = (d) => {
  const [d1, d2, d3, d4] = d,
    p1 = d1 ^ d2 ^ d4,
    p2 = d1 ^ d3 ^ d4,
    p3 = d2 ^ d3 ^ d4;
  return [p1, p2, d1, p3, d2, d3, d4];
};
export default svc({
  id: "ICTL-203",
  lab: "ICTL",
  title: "Hamming(7,4) & SECDED(8,4) error correction: encode, inject errors, syndrome decode",
  summary:
    "Encodes four data bits into a Hamming(7,4) codeword with parity at positions 1, 2 and 4, injects one or two bit flips of your choice, computes the syndrome that points to the flipped position, corrects single errors and, with the extra overall parity bit (SECDED), distinguishes a correctable single error from a detectable but uncorrectable double error.",
  fields: [
    f("dataBits", "text", "1011"),
    f("flipPositions", "json", [5]),
    f("useOverallParity", "text", "yes", "SECDED", ["yes", "no"]),
  ],
  run(i) {
    need(/^[01]{4}$/.test(i.dataBits), "dataBits: exactly four 0/1 digits");
    need(
      Array.isArray(i.flipPositions) &&
        i.flipPositions.length <= 3 &&
        i.flipPositions.every((p) => Number.isInteger(p) && p >= 1 && p <= 8) &&
        new Set(i.flipPositions).size === i.flipPositions.length,
      "flipPositions: up to 3 distinct positions in 1..8",
    );
    const sec = i.useOverallParity === "yes";
    if (!sec)
      need(
        i.flipPositions.every((p) => p <= 7),
        "position 8 exists only with SECDED",
      );
    const d = [...i.dataBits].map(Number),
      cw = enc(d);
    if (sec) cw.push(cw.reduce((a, b) => a ^ b, 0));
    const rx = cw.map((b, k) => (i.flipPositions.includes(k + 1) ? b ^ 1 : b)),
      s1 = rx[0] ^ rx[2] ^ rx[4] ^ rx[6],
      s2 = rx[1] ^ rx[2] ^ rx[5] ^ rx[6],
      s3 = rx[3] ^ rx[4] ^ rx[5] ^ rx[6],
      syn = s1 + 2 * s2 + 4 * s3,
      par = sec ? rx.reduce((a, b) => a ^ b, 0) : null;
    let verdict,
      fixed = [...rx];
    if (!syn && (!sec || !par))
      verdict = i.flipPositions.length
        ? "NO ERROR DETECTED (the flips cancelled to a valid codeword: an undetected error)"
        : "no error";
    else if (sec && !syn && par) {
      verdict = "single error in the overall parity bit (position 8): data unaffected";
      fixed[7] ^= 1;
    } else if (!sec || par) {
      verdict = `single-bit error at position ${syn}: corrected`;
      fixed[syn - 1] ^= 1;
    } else
      verdict = `DOUBLE ERROR detected (syndrome ${syn} but overall parity is even): cannot correct, request retransmission`;
    const out = [fixed[2], fixed[4], fixed[5], fixed[6]].join("");
    return {
      dataBits: i.dataBits,
      codeword: cw.join(""),
      layout: sec ? "p1 p2 d1 p3 d2 d3 d4 | overall" : "p1 p2 d1 p3 d2 d3 d4",
      received: rx.join(""),
      flipped: i.flipPositions,
      syndromeBits: `${s3}${s2}${s1}`,
      syndromeValue: syn,
      overallParityOfReceived: par,
      verdict,
      corrected: fixed.join(""),
      recoveredData: out,
      dataRecoveredCorrectly: out === i.dataBits,
      overheadPct: Math.round(((sec ? 4 : 3) / 4) * 100),
      reading:
        "The syndrome is the binary position of the flipped bit. Hamming(7,4) corrects any single error but silently miscorrects a double error; SECDED adds one parity bit to detect doubles, as ECC memory does.",
    };
  },
});
