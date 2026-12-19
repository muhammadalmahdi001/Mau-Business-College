import { createHash, createHmac } from "node:crypto";
export class VErr extends Error {
  constructor(m, d, status = 422) {
    super(m);
    this.status = status;
    this.details = d;
  }
}
export const need = (c, m, d) => {
  if (!c) throw new VErr(m, d);
};
export const forbid = (c, m) => {
  if (!c) throw new VErr(m, undefined, 403);
};
export const round = (x, d = 2) =>
  Number.isFinite(x) ? Math.round(x * 10 ** d + Number.EPSILON * Math.sign(x)) / 10 ** d : x;
export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const mean = (a) => sum(a) / a.length;
export const sha = (s) => createHash("sha256").update(s).digest("hex");
export const hmac = (k, s) => createHmac("sha256", k).update(s).digest("hex");
export const csv = (text) => {
  const rows = String(text)
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(",").map((c) => c.trim()));
  const head = rows.shift();
  need(head && head.length, "CSV needs a header row");
  return {
    head,
    rows,
    records: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))),
  };
};
// deterministic PRNG (mulberry32) seeded from any string/number
export const rng = (seed) => {
  let a = parseInt(sha(String(seed)).slice(0, 8), 16) >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.norm = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return r;
};
// ---- IPv4 ----
export const ip2n = (s) => {
  const p = String(s).trim().split(".");
  need(
    p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255),
    `Invalid IPv4 address: ${s}`,
  );
  return (((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3]) >>> 0;
};
export const n2ip = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
export const maskOf = (l) => (l === 0 ? 0 : (0xffffffff << (32 - l)) >>> 0);
export const maskLen = (m) => {
  const s = String(m).trim().replace("/", "");
  if (/^\d+$/.test(s)) {
    need(+s <= 32, `Invalid prefix length: ${m}`);
    return +s;
  }
  const inv = ~ip2n(s) >>> 0;
  need((inv & (inv + 1)) === 0, `Non-contiguous subnet mask: ${m}`);
  return 32 - Math.log2(inv + 1);
};
export const parseCidr = (s) => {
  const [a, l] = String(s).trim().split("/");
  need(l !== undefined && /^\d+$/.test(l) && +l <= 32, `Invalid CIDR: ${s}`);
  const ip = ip2n(a),
    len = +l,
    mask = maskOf(len),
    net = (ip & mask) >>> 0;
  return { ip, len, mask, net, bcast: (net | (~mask >>> 0)) >>> 0, size: 2 ** (32 - len) };
};
export const inNet = (ip, c) => (ip & c.mask) >>> 0 === c.net;
export const cidrStr = (c) => `${n2ip(c.net)}/${c.len}`;
