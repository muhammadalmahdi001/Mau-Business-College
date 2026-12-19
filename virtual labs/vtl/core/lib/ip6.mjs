// IPv6 maths on BigInt (128-bit), RFC 4291 parsing and RFC 5952 canonical text form.
import { need } from "../util.mjs";
export const parse6 = (s) => {
  s = String(s).trim().toLowerCase();
  need(/^[0-9a-f:]+$/.test(s) && !s.includes(":::"), `Invalid IPv6 address: ${s}`);
  const d = s.split("::");
  need(d.length <= 2, `Invalid IPv6 address (two "::"): ${s}`);
  const side = (x) => (x === "" ? [] : x.split(":")),
    a = side(d[0]),
    b = d.length === 2 ? side(d[1]) : [];
  if (d.length === 1) need(a.length === 8, `IPv6 needs 8 groups: ${s}`);
  else need(a.length + b.length <= 7, `Too many groups: ${s}`);
  const g = d.length === 1 ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
  need(
    g.every((x) => /^[0-9a-f]{1,4}$/.test(x)),
    `Invalid IPv6 group in ${s}`,
  );
  return g.reduce((v, x) => (v << 16n) + BigInt(parseInt(x, 16)), 0n);
};
export const groups6 = (v) =>
  Array.from({ length: 8 }, (_, i) => Number((v >> BigInt(16 * (7 - i))) & 0xffffn));
export const full6 = (v) =>
  groups6(v)
    .map((x) => x.toString(16).padStart(4, "0"))
    .join(":");
export const comp6 = (v) => {
  const g = groups6(v);
  let best = { s: -1, l: 0 },
    cur = null;
  g.forEach((x, i) => {
    if (x === 0) {
      if (!cur) cur = { s: i, l: 0 };
      cur.l++;
      if (cur.l > best.l) best = { ...cur };
    } else cur = null;
  });
  const h = g.map((x) => x.toString(16));
  return best.l < 2
    ? h.join(":")
    : `${h.slice(0, best.s).join(":")}::${h.slice(best.s + best.l).join(":")}`;
};
export const mask6 = (len) => ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - len)) - 1n);
export const cidr6 = (s) => {
  const [a, l] = String(s).trim().split("/");
  need(l !== undefined && /^\d+$/.test(l) && +l <= 128, `Invalid IPv6 prefix: ${s}`);
  const v = parse6(a),
    len = +l,
    net = v & mask6(len);
  return { v, len, net, last: net | ((1n << BigInt(128 - len)) - 1n) };
};
