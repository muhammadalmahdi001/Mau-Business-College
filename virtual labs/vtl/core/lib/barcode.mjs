// Code 128 symbol table, decoder (from bars, SVG or bit string), and GS1 EPC SGTIN-96 / GID-96 tag encoding.
import { VErr } from "../util.mjs";
export const PAT = [
  "11011001100",
  "11001101100",
  "11001100110",
  "10010011000",
  "10010001100",
  "10001001100",
  "10011001000",
  "10011000100",
  "10001100100",
  "11001001000",
  "11001000100",
  "11000100100",
  "10110011100",
  "10011011100",
  "10011001110",
  "10111001100",
  "10011101100",
  "10011100110",
  "11001110010",
  "11001011100",
  "11001001110",
  "11011100100",
  "11001110100",
  "11101101110",
  "11101001100",
  "11100101100",
  "11100100110",
  "11101100100",
  "11100110100",
  "11100110010",
  "11011011000",
  "11011000110",
  "11000110110",
  "10100011000",
  "10001011000",
  "10001000110",
  "10110001000",
  "10001101000",
  "10001100010",
  "11010001000",
  "11000101000",
  "11000100010",
  "10110111000",
  "10110001110",
  "10001101110",
  "10111011000",
  "10111000110",
  "10001110110",
  "11101110110",
  "11010001110",
  "11000101110",
  "11011101000",
  "11011100010",
  "11011101110",
  "11101011000",
  "11101000110",
  "11100010110",
  "11101101000",
  "11101100010",
  "11100011010",
  "11101111010",
  "11001000010",
  "11110001010",
  "10100110000",
  "10100001100",
  "10010110000",
  "10010000110",
  "10000101100",
  "10000100110",
  "10110010000",
  "10110000100",
  "10011010000",
  "10011000010",
  "10000110100",
  "10000110010",
  "11000010010",
  "11001010000",
  "11110111010",
  "11000010100",
  "10001111010",
  "10100111100",
  "10010111100",
  "10010011110",
  "10111100100",
  "10011110100",
  "10011110010",
  "11110100100",
  "11110010100",
  "11110010010",
  "11011011110",
  "11011110110",
  "11110110110",
  "10101111000",
  "10100011110",
  "10001011110",
  "10111101000",
  "10111100010",
  "11110101000",
  "11110100010",
  "10111011110",
  "10111101110",
  "11101011110",
  "11110101110",
  "11010000100",
  "11010010000",
  "11010011100",
];
export const STOPP = "1100011101011";
const SYMBOL_OF = new Map(PAT.map((b, v) => [b, v]));
const hamming = (a, b) => [...a].reduce((n, c, k) => n + (c !== b[k] ? 1 : 0), 0);
// Turn bar/space run widths (any unit) into the module bit string. The unit is calibrated on the 11-module start pattern.
export function runsToBits(runs, { startsWithBar = true } = {}) {
  if (!Array.isArray(runs) || runs.length < 20 || runs.some((r) => !(r > 0)))
    throw new VErr("need at least 20 positive run widths");
  const unit = runs.slice(0, 6).reduce((a, b) => a + b, 0) / 11;
  let bits = "";
  runs.forEach((r, k) => {
    const n = Math.max(1, Math.round(r / unit));
    bits += ((k % 2 === 0) === startsWithBar ? "1" : "0").repeat(n);
  });
  return { bits, unit };
}
export function svgToRuns(svg) {
  const bars = [
    ...String(svg).matchAll(/<rect[^>]*?x="([\d.]+)"[^>]*?width="([\d.]+)"[^>]*?fill="#000"/g),
  ]
    .map((m) => [+m[1], +m[2]])
    .sort((a, b) => a[0] - b[0]);
  if (bars.length < 10) throw new VErr("no barcode bars found in the SVG");
  const runs = [];
  bars.forEach(([x, w], k) => {
    if (k) runs.push(x - (bars[k - 1][0] + bars[k - 1][1]));
    runs.push(w);
  });
  return runs;
}
export function decode128(bits) {
  const out = { ok: false, errors: [], text: null, symbols: [], checksum: null };
  let b = String(bits).replace(/^0+/, "").replace(/0+$/, "");
  if (!b.endsWith(STOPP)) {
    out.errors.push(
      "stop pattern not found: the symbol is cut off or damaged at the right-hand end",
    );
    return out;
  }
  b = b.slice(0, -STOPP.length);
  if (b.length % 11) {
    out.errors.push(
      `${b.length} modules between start and stop is not a multiple of 11: a bar or space was mis-measured`,
    );
    return out;
  }
  const vals = [];
  for (let k = 0; k < b.length; k += 11) {
    const chunk = b.slice(k, k + 11);
    let v = SYMBOL_OF.get(chunk);
    if (v === undefined) {
      let best = null;
      PAT.forEach((p, q) => {
        const d = hamming(chunk, p);
        if (!best || d < best.d) best = { d, q };
      });
      out.errors.push(
        `symbol ${k / 11 + 1} (${chunk}) is not valid; closest valid value is ${best.q} (${best.d} module${best.d > 1 ? "s" : ""} different)`,
      );
      v = null;
    }
    vals.push(v);
  }
  out.symbols = vals;
  if (vals.includes(null)) return out;
  const start = vals[0];
  if (![103, 104, 105].includes(start)) {
    out.errors.push("first symbol is not a Code 128 start character");
    return out;
  }
  const data = vals.slice(1, -1),
    chk = vals.at(-1);
  let sum = start;
  data.forEach((v, k) => {
    sum += v * (k + 1);
  });
  out.checksum = { found: chk, expected: sum % 103, valid: chk === sum % 103 };
  if (!out.checksum.valid) {
    out.errors.push(
      `check character ${chk} does not match the computed ${sum % 103}: the read is unreliable (do not accept it)`,
    );
  }
  let set = { 103: "A", 104: "B", 105: "C" }[start],
    text = "",
    shift = false;
  for (const v of data) {
    if (v === 98 && set !== "C") {
      shift = true;
      continue;
    }
    if (v === 99) {
      set = "C";
      continue;
    }
    if (v === 100 && set !== "B") {
      set = "B";
      continue;
    }
    if (v === 101 && set !== "A") {
      set = "A";
      continue;
    }
    if (v >= 103) {
      out.errors.push("unexpected start/stop symbol inside the data");
      break;
    }
    const eff = shift ? (set === "A" ? "B" : "A") : set;
    shift = false;
    if (eff === "C") text += String(v).padStart(2, "0");
    else if (eff === "B") text += v < 96 ? String.fromCharCode(v + 32) : "";
    else text += v < 64 ? String.fromCharCode(v + 32) : v < 96 ? String.fromCharCode(v - 64) : "";
  }
  out.text = text;
  out.ok = out.errors.length === 0;
  out.subsetStart = { 103: "A", 104: "B", 105: "C" }[start];
  return out;
}
// ---------- GS1 EPC Tag Data Standard: SGTIN-96 and GID-96 ----------
const PART = [
  [40, 12, 4, 1],
  [37, 11, 7, 2],
  [34, 10, 10, 3],
  [30, 9, 14, 4],
  [27, 8, 17, 5],
  [24, 7, 20, 6],
  [20, 6, 24, 7],
];
const big = (n, bits) => BigInt(n).toString(2).padStart(bits, "0"),
  hex = (bin) =>
    BigInt("0b" + bin)
      .toString(16)
      .toUpperCase()
      .padStart(24, "0");
export const gtinCheck = (d13) => {
  let s = 0;
  [...d13].reverse().forEach((c, k) => {
    s += +c * (k % 2 === 0 ? 3 : 1);
  });
  return (10 - (s % 10)) % 10;
};
export function sgtin96({ filter = 1, companyPrefix, itemRef, serial }) {
  const cp = String(companyPrefix),
    ir = String(itemRef);
  if (!/^\d{6,12}$/.test(cp)) throw new VErr("companyPrefix must be 6-12 digits");
  const p = PART.findIndex((x) => x[1] === cp.length);
  if (ir.length !== PART[p][3] || !/^\d+$/.test(ir))
    throw new VErr(
      `itemRef (indicator digit + item reference) must be ${PART[p][3]} digits for a ${cp.length}-digit company prefix`,
    );
  if (!Number.isInteger(filter) || filter < 0 || filter > 7) throw new VErr("filter 0-7");
  const sn = BigInt(serial);
  if (sn < 0n || sn >= 2n ** 38n)
    throw new VErr("serial must fit in 38 bits (0 to 274,877,906,943)");
  if (BigInt(cp) >= 2n ** BigInt(PART[p][0]) || BigInt(ir) >= 2n ** BigInt(PART[p][2]))
    throw new VErr("company prefix or item reference too large for the partition");
  const bin =
    big(0x30, 8) +
    big(filter, 3) +
    big(p, 3) +
    big(cp, PART[p][0]) +
    big(ir, PART[p][2]) +
    big(sn, 38);
  return {
    hex: hex(bin),
    uri: `urn:epc:tag:sgtin-96:${filter}.${cp}.${ir}.${sn}`,
    gtin14: ir[0] + cp + ir.slice(1) + gtinCheck(ir[0] + cp + ir.slice(1)),
  };
}
export function decodeEpc(h) {
  const x = String(h).replace(/\s/g, "").toUpperCase();
  if (!/^[0-9A-F]{24}$/.test(x)) throw new VErr("an EPC is 24 hex digits (96 bits)");
  const bin = BigInt("0x" + x)
      .toString(2)
      .padStart(96, "0"),
    head = parseInt(bin.slice(0, 8), 2);
  if (head === 0x30) {
    const filter = parseInt(bin.slice(8, 11), 2),
      p = parseInt(bin.slice(11, 14), 2);
    if (p > 6) throw new VErr("invalid SGTIN partition value");
    const [cb, cd, ib, id] = PART[p],
      cp = BigInt("0b" + bin.slice(14, 14 + cb))
        .toString()
        .padStart(cd, "0"),
      ir = BigInt("0b" + bin.slice(14 + cb, 14 + cb + ib))
        .toString()
        .padStart(id, "0"),
      sn = BigInt("0b" + bin.slice(14 + cb + ib)).toString();
    const g = ir[0] + cp + ir.slice(1);
    return {
      scheme: "SGTIN-96",
      filter,
      companyPrefix: cp,
      itemRef: ir,
      serial: sn,
      gtin14: g + gtinCheck(g),
      uri: `urn:epc:tag:sgtin-96:${filter}.${cp}.${ir}.${sn}`,
    };
  }
  if (head === 0x35)
    return {
      scheme: "GID-96",
      generalManager: parseInt(bin.slice(8, 36), 2),
      objectClass: parseInt(bin.slice(36, 60), 2),
      serial: Number(BigInt("0b" + bin.slice(60))),
      uri: `urn:epc:tag:gid-96:${parseInt(bin.slice(8, 36), 2)}.${parseInt(bin.slice(36, 60), 2)}.${BigInt("0b" + bin.slice(60))}`,
    };
  throw new VErr(
    `unsupported EPC header 0x${head.toString(16)} (SGTIN-96 and GID-96 are supported)`,
  );
}
export function gid96({ generalManager, objectClass, serial }) {
  if (
    generalManager < 0 ||
    generalManager >= 2 ** 28 ||
    objectClass < 0 ||
    objectClass >= 2 ** 24 ||
    BigInt(serial) < 0n ||
    BigInt(serial) >= 2n ** 36n
  )
    throw new VErr("GID-96 field out of range (28 / 24 / 36 bits)");
  return {
    hex: hex(big(0x35, 8) + big(generalManager, 28) + big(objectClass, 24) + big(serial, 36)),
    uri: `urn:epc:tag:gid-96:${generalManager}.${objectClass}.${serial}`,
  };
}
