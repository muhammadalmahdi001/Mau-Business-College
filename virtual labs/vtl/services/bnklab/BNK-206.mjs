import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const DEF = {
  2: ["PAN", "llvar", 19],
  3: ["Processing code", "n", 6],
  4: ["Amount, transaction", "n", 12],
  7: ["Transmission date & time", "n", 10],
  11: ["STAN", "n", 6],
  12: ["Local time", "n", 6],
  13: ["Local date", "n", 4],
  37: ["Retrieval reference number", "an", 12],
  38: ["Authorisation ID", "an", 6],
  39: ["Response code", "an", 2],
  41: ["Terminal ID", "ans", 8],
  49: ["Currency code", "n", 3],
};
const RC = {
  "00": "Approved",
  "05": "Do not honour",
  14: "Invalid card number",
  51: "Insufficient funds",
  54: "Expired card",
  55: "Incorrect PIN",
  91: "Issuer unavailable",
};
const luhn = (s) => {
  let t = 0,
    d = false;
  for (let k = s.length - 1; k >= 0; k--) {
    let x = +s[k];
    if (d) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    t += x;
    d = !d;
  }
  return t % 10 === 0;
};
const build = (mti, F) => {
  let bm = 0n,
    body = "";
  for (const k of Object.keys(F)
    .map(Number)
    .sort((a, b) => a - b)) {
    need(DEF[k], `field ${k} not in this lab's field dictionary`);
    const [nm, ty, len] = DEF[k],
      v = String(F[k]);
    if (ty === "llvar") {
      need(/^\d{1,19}$/.test(v), "PAN must be 1-19 digits");
      body += String(v.length).padStart(2, "0") + v;
    } else {
      need(
        v.length === len && (ty !== "n" || /^\d+$/.test(v)),
        `field ${k} (${nm}) must be ${len} ${ty === "n" ? "digits" : "characters"}`,
      );
      body += v;
    }
    bm |= 1n << BigInt(64 - k);
  }
  return mti + bm.toString(16).toUpperCase().padStart(16, "0") + body;
};
const parse = (m) => {
  need(
    m.length >= 20 && /^\d{4}[0-9A-F]{16}/.test(m),
    "message must start with a 4-digit MTI and 16 hex bitmap characters",
  );
  const mti = m.slice(0, 4),
    bm = BigInt("0x" + m.slice(4, 20));
  let p = 20;
  const F = {};
  for (let k = 2; k <= 64; k++)
    if ((bm >> BigInt(64 - k)) & 1n) {
      need(DEF[k], `field ${k} is set in the bitmap but not defined here`);
      const [, ty, len] = DEF[k];
      if (ty === "llvar") {
        const l = +m.slice(p, p + 2);
        need(l >= 1 && p + 2 + l <= m.length, "bad LLVAR length");
        F[k] = m.slice(p + 2, p + 2 + l);
        p += 2 + l;
      } else {
        need(p + len <= m.length, `field ${k} truncated`);
        F[k] = m.slice(p, p + len);
        p += len;
      }
    }
  need(p === m.length, `${m.length - p} unparsed trailing characters`);
  return { mti, F, bm };
};
export default svc({
  id: "BNK-206",
  lab: "BNKLAB",
  title: "ISO 8583 card message: build & parse (bitmap, LLVAR PAN), Luhn check, PAN masking",
  summary:
    "Builds an ISO 8583-style ASCII authorisation message from field values with the correct primary bitmap and length-prefixed PAN, parses a message back field by field with the dictionary, validates the PAN with Luhn, masks it for logging and interprets the response code and message type class.",
  fields: [
    f("mti", "text", "0200"),
    f("fields", "json", {
      2: "4111111111111111",
      3: "000000",
      4: "000000150000",
      7: "1029101530",
      11: "123456",
      12: "131530",
      13: "1029",
      37: "629112345678",
      41: "TERM0001",
      49: "404",
    }),
    f("parseThis", "text", "", "leave empty to parse the message just built"),
  ],
  run(i) {
    need(/^\d{4}$/.test(i.mti), "MTI is 4 digits");
    const msg = build(i.mti, i.fields),
      P = parse(i.parseThis.trim() || msg),
      pan = P.F[2],
      mti = P.mti,
      cls =
        { 0: "ISO 8583:1987", 1: "ISO 8583:1993", 2: "ISO 8583:2003" }[+mti[0]] ||
        "unknown version",
      fn =
        { 1: "authorisation", 2: "financial", 4: "reversal", 8: "network management" }[+mti[1]] ||
        "other",
      dir =
        { 0: "request", 1: "request response", 2: "advice", 3: "advice response" }[+mti[2]] ||
        "other";
    return {
      built: i.parseThis.trim() ? null : msg,
      length: (i.parseThis.trim() || msg).length,
      mti: { value: mti, version: cls, messageClass: fn, direction: dir },
      primaryBitmapHex: (i.parseThis.trim() || msg).slice(4, 20),
      fieldsPresent: Object.keys(P.F).map(Number),
      parsed: Object.fromEntries(
        Object.entries(P.F).map(([k, v]) => [
          `F${k} ${DEF[k][0]}`,
          k == 2
            ? `${v.slice(0, 6)}${"*".repeat(Math.max(0, v.length - 10))}${v.slice(-4)}`
            : k == 4
              ? `${v} (= ${(+v / 100).toFixed(2)})`
              : v,
        ]),
      ),
      panCheck: pan
        ? {
            length: pan.length,
            luhnValid: luhn(pan),
            maskedForLogs: `${pan.slice(0, 6)}${"*".repeat(Math.max(0, pan.length - 10))}${pan.slice(-4)}`,
          }
        : "no PAN present",
      responseCode: P.F[39]
        ? { code: P.F[39], meaning: RC[P.F[39]] || "see scheme code table" }
        : null,
      roundTripEqual: i.parseThis.trim() ? null : build(P.mti, P.F) === msg,
      security: "Never log full PANs, PINs or track data (PCI DSS): store masked values only.",
    };
  },
});
