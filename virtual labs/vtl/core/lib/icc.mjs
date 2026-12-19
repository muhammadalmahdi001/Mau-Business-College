// ICC profile reader and colour engine: header/tag parsing, matrix/TRC RGB profiles, lut8/lut16 (mft1/mft2) A2B/B2A tables, multilinear CLUT interpolation,
// XYZ/Lab (D50), black-point compensation, CIEDE2000, and RGB->CMYK separation by inverting the printer's A2B table.
import { VErr } from "../util.mjs";
import { nelderMead } from "./optim.mjs";
export const D50 = [0.9642, 1.0, 0.8249];
const s15 = (b, o) => b.readInt32BE(o) / 65536,
  tag4 = (b, o) => b.toString("latin1", o, o + 4);
export function parseProfile(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < 132) throw new VErr("too small to be an ICC profile");
  if (tag4(b, 36) !== "acsp") throw new VErr('not an ICC profile (missing "acsp" signature)');
  const size = b.readUInt32BE(0);
  if (size > b.length)
    throw new VErr(`profile is truncated: header says ${size} bytes, file has ${b.length}`);
  const p = {
      version: `${b[8]}.${b[9] >> 4}`,
      cls: tag4(b, 12),
      space: tag4(b, 16).trim(),
      pcs: tag4(b, 20).trim(),
      intent: b.readUInt32BE(64),
      tags: {},
      buf: b,
    },
    n = b.readUInt32BE(128);
  if (n > 200 || 132 + n * 12 > b.length) throw new VErr("corrupt tag table");
  for (let k = 0; k < n; k++) {
    const o = 132 + k * 12,
      off = b.readUInt32BE(o + 4),
      len = b.readUInt32BE(o + 8);
    if (off + len > b.length) throw new VErr(`tag ${tag4(b, o)} runs past the end of the file`);
    p.tags[tag4(b, o)] = { off, len, type: tag4(b, off) };
  }
  const d = p.tags.desc;
  if (d) {
    try {
      if (d.type === "desc") {
        const l = b.readUInt32BE(d.off + 8);
        p.description = b.toString("latin1", d.off + 12, d.off + 12 + l - 1);
      } else if (d.type === "mluc") {
        const l = b.readUInt32BE(d.off + 20),
          o2 = b.readUInt32BE(d.off + 24);
        p.description = Buffer.from(b.subarray(d.off + o2, d.off + o2 + l))
          .swap16()
          .toString("utf16le");
      }
    } catch {
      /* description is optional */
    }
  }
  return p;
}
function curve(b, off) {
  const t = tag4(b, off);
  if (t === "curv") {
    const n = b.readUInt32BE(off + 8);
    if (n === 0) return { f: (x) => x, size: 12 };
    if (n === 1) {
      const g = b.readUInt16BE(off + 12) / 256;
      return { f: (x) => Math.pow(x, g), size: 14, gamma: g };
    }
    const tb = Array.from({ length: n }, (_, k) => b.readUInt16BE(off + 12 + k * 2) / 65535);
    return {
      f: (x) => {
        const p = Math.min(Math.max(x, 0), 1) * (n - 1),
          i = Math.min(n - 2, Math.floor(p));
        return tb[i] + (tb[i + 1] - tb[i]) * (p - i);
      },
      size: 12 + n * 2,
    };
  }
  if (t === "para") {
    const ty = b.readUInt16BE(off + 8),
      c = [...Array([1, 3, 4, 5, 7][ty] ?? 1)].map((_, k) => s15(b, off + 12 + k * 4)),
      [g, a, bb, cc, d, e, ff] = c;
    const F = [
      (x) => Math.pow(x, g),
      (x) => (x >= -bb / a ? Math.pow(a * x + bb, g) : 0),
      (x) => (x >= -bb / a ? Math.pow(a * x + bb, g) + cc : cc),
      (x) => (x >= d ? Math.pow(a * x + bb, g) : cc * x),
      (x) => (x >= d ? Math.pow(a * x + bb, g) + e : cc * x + ff),
    ][ty];
    return { f: F, size: 12 + c.length * 4 };
  }
  throw new VErr(`unsupported curve type "${t}"`);
}
export function matrixTrc(p) {
  const T = p.tags;
  if (!(T.rXYZ && T.gXYZ && T.bXYZ && T.rTRC && T.gTRC && T.bTRC)) return null;
  const xyz = (t) => [s15(p.buf, t.off + 8), s15(p.buf, t.off + 12), s15(p.buf, t.off + 16)],
    M = [xyz(T.rXYZ), xyz(T.gXYZ), xyz(T.bXYZ)],
    crv = [T.rTRC, T.gTRC, T.bTRC].map((t) => curve(p.buf, t.off));
  return { M, crv };
}
const inv3 = (m) => {
  const [[a, b, c], [d, e, f], [g, h, i]] = m,
    A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g,
    det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new VErr("singular colorant matrix");
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
};
export function rgbToXyz(mt, rgb) {
  const lin = rgb.map((v, k) => mt.crv[k].f(Math.min(Math.max(v, 0), 1)));
  return [0, 1, 2].map((j) => lin[0] * mt.M[0][j] + lin[1] * mt.M[1][j] + lin[2] * mt.M[2][j]);
}
// inverse TRC by bisection (monotonic curves)
const invCurve = (c, y) => {
  let lo = 0,
    hi = 1;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (c.f(m) < y) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
};
export function xyzToRgb(mt, xyz, clip = true) {
  const Mi = inv3(mt.M.map((r) => r)),
    T = [0, 1, 2].map((j) => xyz[0] * Mi[0][j] + xyz[1] * Mi[1][j] + xyz[2] * Mi[2][j]);
  const lin = [0, 1, 2].map((k) => T[k]);
  const raw = lin.map((v, k) => invCurve(mt.crv[k], Math.min(Math.max(v, 0), 1)));
  const out = raw.map((v) => Math.min(Math.max(v, 0), 1));
  const inGamut = lin.every((v) => v >= -0.0005 && v <= 1.0005);
  return { rgb: clip ? out : raw, inGamut };
}
// Our matrix is applied row-vector style: XYZ = sum(lin[k] * M[k]); inverse uses the transpose relation.
export function xyzToLab(xyz, w = D50) {
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116),
    [x, y, z] = [xyz[0] / w[0], xyz[1] / w[1], xyz[2] / w[2]].map(f);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function labToXyz(lab, w = D50) {
  const fy = (lab[0] + 16) / 116,
    fx = fy + lab[1] / 500,
    fz = fy - lab[2] / 200,
    fi = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  return [fi(fx) * w[0], (lab[0] > 8 ? fy ** 3 : lab[0] / (24389 / 27)) * w[1], fi(fz) * w[2]];
}
export function deltaE2000(l1, l2) {
  const [L1, a1, b1] = l1,
    [L2, a2, b2] = l2,
    rad = Math.PI / 180,
    C1 = Math.hypot(a1, b1),
    C2 = Math.hypot(a2, b2),
    Cb = (C1 + C2) / 2,
    G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7))),
    ap1 = (1 + G) * a1,
    ap2 = (1 + G) * a2,
    Cp1 = Math.hypot(ap1, b1),
    Cp2 = Math.hypot(ap2, b2),
    hp = (b, a) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360),
    hp1 = hp(b1, ap1),
    hp2 = hp(b2, ap2);
  const dLp = L2 - L1,
    dCp = Cp2 - Cp1;
  let dhp = 0;
  if (Cp1 * Cp2 !== 0) {
    dhp = hp2 - hp1;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dhp / 2) * rad),
    Lb = (L1 + L2) / 2,
    Cpb = (Cp1 + Cp2) / 2;
  let hb = hp1 + hp2;
  if (Cp1 * Cp2 === 0) hb = hp1 + hp2;
  else if (Math.abs(hp1 - hp2) <= 180) hb = (hp1 + hp2) / 2;
  else hb = (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2;
  const T =
      1 -
      0.17 * Math.cos((hb - 30) * rad) +
      0.24 * Math.cos(2 * hb * rad) +
      0.32 * Math.cos((3 * hb + 6) * rad) -
      0.2 * Math.cos((4 * hb - 63) * rad),
    dth = 30 * Math.exp(-(((hb - 275) / 25) ** 2)),
    Rc = 2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7)),
    Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2),
    Sc = 1 + 0.045 * Cpb,
    Sh = 1 + 0.015 * Cpb * T,
    Rt = -Math.sin(2 * dth * rad) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}
// ---- lut8 / lut16 ----
export function parseLut(p, tagName) {
  const t = p.tags[tagName];
  if (!t) return null;
  const b = p.buf,
    ty = t.type;
  if (ty === "mAB " || ty === "mBA ")
    throw new VErr(
      `${tagName} is a version-4 lutAToB/lutBToA table: export the profile as ICC v2 (lut16) - v4 tables are not supported yet`,
    );
  if (ty !== "mft1" && ty !== "mft2") throw new VErr(`${tagName}: unsupported table type "${ty}"`);
  const o = t.off,
    inCh = b[o + 8],
    outCh = b[o + 9],
    grid = b[o + 10];
  if (inCh < 1 || inCh > 4 || outCh < 1 || outCh > 4 || grid < 2)
    throw new VErr(`${tagName}: invalid channel/grid counts`);
  const lut16 = ty === "mft2";
  let q = o + 48,
    inN = 256,
    outN = 256;
  if (lut16) {
    inN = b.readUInt16BE(q);
    outN = b.readUInt16BE(q + 2);
    q += 4;
  }
  const rd = lut16 ? (k) => b.readUInt16BE(q + k * 2) / 65535 : (k) => b[q + k] / 255,
    sz = lut16 ? 2 : 1,
    take = (n) => {
      const a = Array.from({ length: n }, (_, k) => rd(k));
      q += n * sz;
      return a;
    };
  const needed = inN * inCh + grid ** inCh * outCh + outN * outCh;
  if (q + needed * sz > o + t.len + 4)
    throw new VErr(`${tagName}: table is shorter than its header claims`);
  const inT = Array.from({ length: inCh }, () => take(inN)),
    clut = take(grid ** inCh * outCh),
    outT = Array.from({ length: outCh }, () => take(outN));
  return { inCh, outCh, grid, inT, clut, outT, lut16, pcsLab: p.pcs === "Lab" || p.pcs === "LAB" };
}
const interp1 = (tb, x) => {
  const n = tb.length,
    p = Math.min(Math.max(x, 0), 1) * (n - 1),
    i = Math.min(n - 2, Math.floor(p));
  return tb[i] + (tb[i + 1] - tb[i]) * (p - i);
};
export function evalLut(l, input) {
  const x = input.map((v, k) => interp1(l.inT[k], v)),
    g = l.grid,
    pos = x.map((v) => Math.min(Math.max(v, 0), 1) * (g - 1)),
    i0 = pos.map((v) => Math.min(g - 2, Math.floor(v))),
    fr = pos.map((v, k) => v - i0[k]),
    out = new Array(l.outCh).fill(0);
  for (let c = 0; c < 1 << l.inCh; c++) {
    let w = 1,
      idx = 0;
    for (let k = 0; k < l.inCh; k++) {
      const hi = (c >> k) & 1;
      w *= hi ? fr[k] : 1 - fr[k];
      idx = idx * g + i0[k] + hi;
    }
    if (w === 0) continue;
    for (let j = 0; j < l.outCh; j++) out[j] += w * l.clut[idx * l.outCh + j];
  }
  return out.map((v, j) => interp1(l.outT[j], v));
}
// Lab encodings: legacy v2 lut16 (L 0..65280 -> 0..100, a/b offset 32768 / 256), lut8 (L/255*100, a/b = v*255-128)
export const decodeLab = (l, v) =>
  l.lut16
    ? [((v[0] * 65535) / 65280) * 100, (v[1] * 65535) / 256 - 128, (v[2] * 65535) / 256 - 128]
    : [v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128];
export const encodeLab = (l, lab) =>
  l.lut16
    ? [
        ((lab[0] / 100) * 65280) / 65535,
        ((lab[1] + 128) * 256) / 65535,
        ((lab[2] + 128) * 256) / 65535,
      ]
    : [lab[0] / 100, (lab[1] + 128) / 255, (lab[2] + 128) / 255];
export class Device {
  // a CMYK (or RGB-by-LUT) printer profile viewed as device -> Lab
  constructor(p, intent = 1) {
    this.p = p;
    const names = { 0: "A2B0", 1: "A2B1", 2: "A2B2" };
    this.lut = parseLut(p, names[intent]) || parseLut(p, "A2B0");
    if (!this.lut)
      throw new VErr("profile has no A2B0/A2B1 table: it is not a LUT-based printer profile");
    if (!this.lut.pcsLab) throw new VErr("only Lab-PCS printer profiles are supported");
    this.n = this.lut.inCh;
  }
  toLab(dev) {
    return decodeLab(this.lut, evalLut(this.lut, dev));
  }
  // find device values that reproduce `lab` (inverse of A2B) within the ink limit; returns {dev, dE, inGamut}
  fromLab(lab, { maxInk = 3.0, starts } = {}) {
    const lo = new Array(this.n).fill(0),
      hi = new Array(this.n).fill(1),
      cost = (d) => {
        const dd = d.map((v) => Math.min(1, Math.max(0, v))),
          dE = deltaE2000(this.toLab(dd), lab),
          ink = dd.reduce((a, b) => a + b, 0);
        return dE + (ink > maxInk ? (ink - maxInk) * 40 : 0) + 0.15 * dd[3] * 0;
      };
    let best = null;
    const seeds = starts || [
      this.naive(lab),
      [0.5, 0.5, 0.5, 0.2],
      [0.1, 0.1, 0.1, 0],
      [0.8, 0.2, 0.2, 0.1],
      [0.2, 0.8, 0.2, 0.1],
      [0.2, 0.2, 0.8, 0.1],
    ];
    for (const s of seeds) {
      const r = nelderMead(cost, s.slice(0, this.n), { step: 0.15, iters: 220, lo, hi, tol: 1e-6 });
      if (!best || r.f < best.f) best = r;
      if (best.f < 0.4) break;
    }
    const dev = best.x.map((v) => Math.min(1, Math.max(0, v))),
      got = this.toLab(dev);
    return { dev, achievedLab: got, dE: deltaE2000(got, lab), ink: dev.reduce((a, b) => a + b, 0) };
  }
  naive(lab) {
    const [L, a, b] = lab,
      k = Math.max(0, 1 - L / 100) * 0.6,
      c = Math.max(0, -a / 100) + Math.max(0, -b / 100) * 0.3,
      m = Math.max(0, a / 100) + Math.max(0, -b / 100) * 0.3,
      y = Math.max(0, b / 100);
    return [Math.min(1, c), Math.min(1, m), Math.min(1, y), Math.min(1, k)];
  }
}
export function bpcXyz(xyz, srcBlack, dstBlack, white = D50) {
  return xyz.map((v, k) => {
    const s = white[k] - srcBlack[k];
    return s === 0 ? v : ((v - srcBlack[k]) / s) * (white[k] - dstBlack[k]) + dstBlack[k];
  });
}
// ---- synthetic profiles (teaching/test): real, valid ICC bytes ----
const w32 = (b, o, v) => b.writeUInt32BE(v >>> 0, o),
  wS15 = (b, o, v) => b.writeInt32BE(Math.round(v * 65536), o);
function assemble(header, tags) {
  const n = tags.length;
  let off = 132 + n * 12;
  const parts = [],
    table = Buffer.alloc(4 + n * 12);
  w32(table, 0, n);
  tags.forEach((t, k) => {
    const pad = (4 - (t.data.length % 4)) % 4;
    w32(table, 4 + k * 12, 0);
    table.write(t.sig, 4 + k * 12, "latin1");
    w32(table, 8 + k * 12, off);
    w32(table, 12 + k * 12, t.data.length);
    parts.push(t.data, Buffer.alloc(pad));
    off += t.data.length + pad;
  });
  const body = Buffer.concat([table, ...parts]),
    h = Buffer.alloc(128);
  h.write("lcms", 4, "latin1");
  h[8] = header.major || 2;
  h[9] = 0x20;
  h.write(header.cls, 12, "latin1");
  h.write(header.space.padEnd(4), 16, "latin1");
  h.write(header.pcs.padEnd(4), 20, "latin1");
  h.write("acsp", 36, "latin1");
  w32(h, 64, header.intent ?? 1);
  wS15(h, 68, 0.9642);
  wS15(h, 72, 1);
  wS15(h, 76, 0.8249);
  const out = Buffer.concat([h, body]);
  w32(out, 0, out.length);
  return out;
}
const xyzTag = (v) => {
    const b = Buffer.alloc(20);
    b.write("XYZ ", 0, "latin1");
    v.forEach((x, k) => wS15(b, 8 + k * 4, x));
    return b;
  },
  descTag = (s) => {
    const b = Buffer.alloc(12 + s.length + 1 + 4 + 4 + 2 + 1 + 67);
    b.write("desc", 0, "latin1");
    w32(b, 8, s.length + 1);
    b.write(s, 12, "latin1");
    return b;
  };
const paraSrgb = () => {
  const b = Buffer.alloc(12 + 5 * 4);
  b.write("para", 0, "latin1");
  b.writeUInt16BE(3, 8);
  [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].forEach((v, k) => wS15(b, 12 + k * 4, v));
  return b;
};
export function buildSrgbProfile() {
  return assemble({ cls: "mntr", space: "RGB", pcs: "XYZ" }, [
    { sig: "desc", data: descTag("VTL synthetic sRGB (D50)") },
    { sig: "wtpt", data: xyzTag(D50) },
    { sig: "rXYZ", data: xyzTag([0.436, 0.2225, 0.0139]) },
    { sig: "gXYZ", data: xyzTag([0.3851, 0.7169, 0.0971]) },
    { sig: "bXYZ", data: xyzTag([0.1431, 0.0606, 0.7141]) },
    { sig: "rTRC", data: paraSrgb() },
    { sig: "gTRC", data: paraSrgb() },
    { sig: "bTRC", data: paraSrgb() },
  ]);
}
// Analytic CMYK press model (dot gain + multiplicative inks on sRGB-ish primaries), tabulated into a 9^4 lut16 Lab A2B1 table.
export function syntheticCmykLab(c, m, y, k) {
  const gain = (v) => Math.min(1, v + 0.18 * Math.sin(Math.PI * v)),
    cc = gain(c),
    mm = gain(m),
    yy = gain(y),
    kk = gain(k),
    paper = [0.93, 0.93, 0.9],
    ink = {
      c: [0.05, 0.62, 0.9],
      m: [0.88, 0.1, 0.5],
      y: [0.97, 0.9, 0.08],
      k: [0.04, 0.04, 0.045],
    },
    ch = [0, 1, 2].map(
      (j) =>
        paper[j] *
        (1 - cc * (1 - ink.c[j])) *
        (1 - mm * (1 - ink.m[j])) *
        (1 - yy * (1 - ink.y[j])) *
        (1 - kk * (1 - ink.k[j])),
    ),
    lin = ch,
    M = [
      [0.436, 0.2225, 0.0139],
      [0.3851, 0.7169, 0.0971],
      [0.1431, 0.0606, 0.7141],
    ];
  return xyzToLab([0, 1, 2].map((j) => lin[0] * M[0][j] + lin[1] * M[1][j] + lin[2] * M[2][j]));
}
export function buildCmykProfile(grid = 9) {
  const inN = 2,
    outN = 2,
    head = Buffer.alloc(52 + inN * 4 * 0);
  const n = grid ** 4 * 3,
    tb = Buffer.alloc(4 + 4 * 2 * 2 + 3 * 2 * 2 + n * 2);
  const lutHdr = Buffer.alloc(52);
  lutHdr.write("mft2", 0, "latin1");
  lutHdr[8] = 4;
  lutHdr[9] = 3;
  lutHdr[10] = grid;
  [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, k) => wS15(lutHdr, 12 + k * 4, v));
  lutHdr.writeUInt16BE(inN, 48);
  lutHdr.writeUInt16BE(outN, 50);
  const data = Buffer.alloc(52 + 4 * inN * 2 + n * 2 + 3 * outN * 2);
  lutHdr.copy(data);
  let q = 52;
  for (let c = 0; c < 4; c++) {
    data.writeUInt16BE(0, q);
    data.writeUInt16BE(65535, q + 2);
    q += 4;
  }
  for (let a = 0; a < grid; a++)
    for (let b = 0; b < grid; b++)
      for (let c = 0; c < grid; c++)
        for (let d = 0; d < grid; d++) {
          const lab = syntheticCmykLab(
            a / (grid - 1),
            b / (grid - 1),
            c / (grid - 1),
            d / (grid - 1),
          );
          data.writeUInt16BE(Math.round(Math.min(65280, Math.max(0, (lab[0] / 100) * 65280))), q);
          data.writeUInt16BE(Math.round(Math.min(65535, Math.max(0, (lab[1] + 128) * 256))), q + 2);
          data.writeUInt16BE(Math.round(Math.min(65535, Math.max(0, (lab[2] + 128) * 256))), q + 4);
          q += 6;
        }
  for (let c = 0; c < 3; c++) {
    data.writeUInt16BE(0, q);
    data.writeUInt16BE(65535, q + 2);
    q += 4;
  }
  void head;
  void tb;
  return assemble({ cls: "prtr", space: "CMYK", pcs: "Lab", intent: 1 }, [
    { sig: "desc", data: descTag("VTL synthetic CMYK press (teaching profile)") },
    { sig: "wtpt", data: xyzTag(D50) },
    { sig: "A2B0", data },
    { sig: "A2B1", data },
  ]);
}
