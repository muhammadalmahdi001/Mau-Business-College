import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// Check-digit schemes: Luhn (cards/IMEI), EAN-13/UPC-A, ISBN-10/13, plus error-detection experiments (single digit, transposition).
const luhn = (s) => {
  let t = 0,
    d = false;
  for (let k = s.length - 1; k >= 0; k--) {
    let n = +s[k];
    if (d) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    t += n;
    d = !d;
  }
  return t % 10 === 0;
};
const luhnDigit = (p) => {
  for (let c = 0; c < 10; c++) if (luhn(p + c)) return c;
};
const gs1 = (p) => {
  let t = 0;
  [...p].reverse().forEach((x, k) => (t += +x * (k % 2 === 0 ? 3 : 1)));
  return (10 - (t % 10)) % 10;
};
const isbn10 = (s) => {
  let t = 0;
  for (let k = 0; k < 9; k++) t += (10 - k) * +s[k];
  const c = (11 - (t % 11)) % 11;
  return c === 10 ? "X" : String(c);
};
const SCHEME = {
  luhn: { len: [13, 19], check: (s) => luhn(s), digit: (p) => String(luhnDigit(p)) },
  ean13: {
    len: [13, 13],
    check: (s) => String(gs1(s.slice(0, 12))) === s[12],
    digit: (p) => String(gs1(p)),
  },
  upca: {
    len: [12, 12],
    check: (s) => String(gs1(s.slice(0, 11))) === s[11],
    digit: (p) => String(gs1(p)),
  },
  isbn10: {
    len: [10, 10],
    check: (s) => isbn10(s.slice(0, 9)) === s[9].toUpperCase(),
    digit: (p) => isbn10(p),
  },
};
export default svc({
  id: "ICTL-110",
  lab: "ICTL",
  title: "Check-digit validation & error-detection lab (Luhn, EAN/UPC, ISBN)",
  summary:
    "Validates identifiers with the correct check-digit algorithm, computes the missing digit for a partial number, and measures which single-digit errors and adjacent transpositions each scheme detects.",
  fields: [
    f("scheme", "text", "ean13", "", Object.keys(SCHEME)),
    f("number", "text", "4006381333931"),
    f("partial", "text", "400638133393"),
    f("syntheticTestNumber", "text", "79927398713", "Luhn test number"),
  ],
  run(i) {
    const S = SCHEME[i.scheme];
    need(S, "unknown scheme");
    const n = i.number.replace(/[\s-]/g, "");
    need(
      /^[0-9]+[0-9Xx]?$/.test(n) && n.length >= S.len[0] && n.length <= S.len[1],
      `${i.scheme} needs ${S.len[0] === S.len[1] ? S.len[0] : S.len.join("-")} characters`,
    );
    const valid = S.check(n),
      p = i.partial.replace(/[\s-]/g, "");
    need(/^\d+$/.test(p), "partial must be digits");
    const full = p + S.digit(p),
      base = S.len[1] === 19 ? i.syntheticTestNumber : full.length === S.len[1] ? full : n;
    let single = 0,
      singleTot = 0,
      trans = 0,
      transTot = 0;
    const body = base.replace(/X/i, "0");
    if (S.check(base)) {
      for (let k = 0; k < body.length; k++)
        for (let d = 0; d < 10; d++)
          if (String(d) !== body[k]) {
            singleTot++;
            if (!S.check(body.slice(0, k) + d + body.slice(k + 1))) single++;
          }
      for (let k = 0; k + 1 < body.length; k++)
        if (body[k] !== body[k + 1]) {
          transTot++;
          if (!S.check(body.slice(0, k) + body[k + 1] + body[k] + body.slice(k + 2))) trans++;
        }
    }
    return {
      scheme: i.scheme,
      number: n,
      valid,
      verdict: valid
        ? "Check digit correct (format valid; says nothing about whether the item/account really exists)"
        : "INVALID check digit: likely typing error",
      completedFromPartial: { partial: p, checkDigit: S.digit(p), full },
      errorDetection: transTot
        ? {
            testedOn: base,
            singleDigitErrorsDetected: `${single}/${singleTot} (${Math.round((single / singleTot) * 1000) / 10}%)`,
            adjacentTranspositionsDetected: `${trans}/${transTot} (${Math.round((trans / transTot) * 1000) / 10}%)`,
          }
        : "error-detection test skipped (base number invalid)",
      note: "Luhn misses the 09<->90 transposition; ISBN-10 (mod 11) catches all single errors and transpositions. Use only synthetic test numbers in class.",
    };
  },
});
