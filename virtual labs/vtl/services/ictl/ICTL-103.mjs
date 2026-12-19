import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// Number representation lab: bases, signed encodings, fixed-width overflow, IEEE-754 field decomposition.
const bits = (v, w) => BigInt.asUintN(w, BigInt(v)).toString(2).padStart(w, "0");
const ieee = (x, dbl) => {
  const dv = new DataView(new ArrayBuffer(8));
  dbl ? dv.setFloat64(0, x) : dv.setFloat32(0, x);
  const w = dbl ? 64 : 32,
    eb = dbl ? 11 : 8,
    b = [...Array(w / 8).keys()].map((k) => dv.getUint8(k).toString(2).padStart(8, "0")).join(""),
    s = b[0],
    e = b.slice(1, 1 + eb),
    m = b.slice(1 + eb),
    E = parseInt(e, 2),
    bias = 2 ** (eb - 1) - 1;
  return {
    bits: `${s} ${e} ${m}`,
    sign: s === "1" ? "negative" : "positive",
    exponentRaw: E,
    exponentUnbiased: E === 0 ? 1 - bias : E === 2 ** eb - 1 ? "special (Inf/NaN)" : E - bias,
    mantissaBits: m,
    class:
      E === 0
        ? /^0+$/.test(m)
          ? "zero"
          : "subnormal"
        : E === 2 ** eb - 1
          ? /^0+$/.test(m)
            ? "infinity"
            : "NaN"
          : "normal",
    storedValue: dbl ? dv.getFloat64(0) : dv.getFloat32(0),
  };
};
export default svc({
  id: "ICTL-103",
  lab: "ICTL",
  title: "Number systems, two's complement & IEEE-754 workbench",
  summary:
    "Converts an integer to binary/octal/hex, shows sign-magnitude, one's and two's complement at a chosen width, performs signed addition with overflow detection, and decomposes a decimal into IEEE-754 single/double fields showing representation error.",
  fields: [
    f("integer", "number", -45),
    f("bitWidth", "number", 8),
    f("addend", "number", 100),
    f("real", "number", 0.1),
  ],
  run(i) {
    need(
      Number.isInteger(i.integer) && Number.isInteger(i.addend),
      "integer and addend must be whole numbers",
    );
    need([4, 8, 16, 32].includes(i.bitWidth), "bitWidth must be 4, 8, 16 or 32");
    const w = i.bitWidth,
      lo = -(2 ** (w - 1)),
      hi = 2 ** (w - 1) - 1,
      fits = (v) => v >= lo && v <= hi;
    const n = i.integer,
      mag = Math.abs(n);
    const out = {
      decimal: n,
      binary: n < 0 ? "-" + mag.toString(2) : n.toString(2),
      octal: n < 0 ? "-" + mag.toString(8) : n.toString(8),
      hex: (n < 0 ? "-" : "") + mag.toString(16).toUpperCase(),
      width: w,
      signedRange: [lo, hi],
      fitsInWidth: fits(n),
    };
    if (fits(n)) {
      out.twosComplement = bits(n, w);
      out.onesComplement = n < 0 ? bits(~mag & (2 ** w - 1), w).replace(/^/, "") : bits(n, w);
      out.signMagnitude = (n < 0 ? "1" : "0") + mag.toString(2).padStart(w - 1, "0");
      out.method =
        n < 0 ? `Invert bits of ${mag} (${bits(mag, w)}) then add 1` : "Non-negative: plain binary";
    } else out.error = `${n} does not fit in ${w}-bit two's complement`;
    if (fits(n) && fits(i.addend)) {
      const raw = n + i.addend,
        wrapped = Number(BigInt.asIntN(w, BigInt(raw)));
      out.addition = {
        a: bits(n, w),
        b: bits(i.addend, w),
        mathematicalSum: raw,
        storedResult: wrapped,
        resultBits: bits(wrapped, w),
        overflow: raw !== wrapped,
        rule: "Signed overflow happens when both operands have the same sign and the result has the opposite sign.",
      };
    }
    out.ieee754Single = ieee(i.real, false);
    out.ieee754Double = ieee(i.real, true);
    out.representationError = {
      requested: i.real,
      singleStores: Math.fround(i.real),
      singleError: Math.fround(i.real) - i.real,
      doubleError:
        "binary fractions such as 0.1 repeat forever (0.0001100110011...) so they are rounded",
      exactInBinary: Number.isInteger(i.real * 2 ** 20),
    };
    return out;
  },
});
