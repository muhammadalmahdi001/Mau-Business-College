// Batch 35 (AUTH-10): a small QR code encoder so the MFA setup can show a scannable code. No third-party code.
// Byte mode, error correction level M, versions 1-10 (up to 213 bytes), automatic mask choice. Output is SVG built from
// attributes only (no inline style), so the strict CSP is untouched. Verified by decoding with OpenCV in the Python tests.

// per version at level M: [ecc codewords per block, blocks in group 1, data codewords per block in group 1, blocks in group 2, data codewords per block in group 2]
const M_BLOCKS = [
  null,
  [10, 1, 16, 0, 0],
  [16, 1, 28, 0, 0],
  [26, 1, 44, 0, 0],
  [18, 2, 32, 0, 0],
  [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0],
  [18, 4, 31, 0, 0],
  [22, 2, 38, 2, 39],
  [22, 3, 36, 2, 37],
  [26, 4, 43, 1, 44],
];
const ALIGN = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];
export const MAX_VERSION = 10;

// ---- GF(256) and Reed-Solomon ----
const EXP = new Array(512),
  LOG = new Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function generator(deg) {
  let g = [1];
  for (let i = 0; i < deg; i++) {
    const n = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      n[j] ^= g[j];
      n[j + 1] ^= mul(g[j], EXP[i]);
    }
    g = n;
  }
  return g;
}
function rsRemainder(data, deg) {
  const g = generator(deg),
    r = new Array(deg).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    if (f) for (let i = 0; i < deg; i++) r[i] ^= mul(g[i + 1], f);
  }
  return r;
}

const dataCapacity = (v) => {
  const [, g1, d1, g2, d2] = M_BLOCKS[v];
  return g1 * d1 + g2 * d2;
};
export const capacity = (v) => dataCapacity(v) - (v < 10 ? 2 : 3); // bytes: mode+count header costs 12 or 20 bits

export function utf8(text) {
  return Array.from(new TextEncoder().encode(String(text)));
}

export function pickVersion(len) {
  for (let v = 1; v <= MAX_VERSION; v++) if (len <= capacity(v)) return v;
  throw new Error(
    `That is too long for a QR code here (${len} bytes; the limit is ${capacity(MAX_VERSION)}).`,
  );
}

function dataCodewords(bytes, v) {
  const bits = [];
  const put = (val, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const cap = dataCapacity(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; out.length < dataCapacity(v); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

function interleave(data, v) {
  const [ecc, g1, d1, g2, d2] = M_BLOCKS[v],
    blocks = [];
  let at = 0;
  for (let i = 0; i < g1 + g2; i++) {
    const n = i < g1 ? d1 : d2;
    const d = data.slice(at, at + n);
    at += n;
    blocks.push({ d, e: rsRemainder(d, ecc) });
  }
  const out = [],
    maxD = Math.max(d1, g2 ? d2 : 0);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecc; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

// ---- matrix ----
function bch(value, poly, bitsLen) {
  let r = value << bitsLen;
  const top = (n) => 31 - Math.clz32(n);
  while (r && top(r) >= top(poly)) r ^= poly << (top(r) - top(poly));
  return r;
}

function build(v, codewords) {
  const n = 17 + 4 * v;
  const mod = Array.from({ length: n }, () => new Array(n).fill(false)),
    fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, dark, isFn = true) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    mod[r][c] = dark;
    if (isFn) fn[r][c] = true;
  };
  const finder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++)
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        set(
          r0 + dr,
          c0 + dc,
          inside &&
            (dr === 0 ||
              dr === 6 ||
              dc === 0 ||
              dc === 6 ||
              (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)),
        );
      }
  };
  finder(0, 0);
  finder(0, n - 7);
  finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const pos = ALIGN[v];
  for (const r of pos)
    for (const c of pos) {
      if (
        (r === 6 && c === 6) ||
        (r === 6 && c === pos[pos.length - 1]) ||
        (r === pos[pos.length - 1] && c === 6)
      )
        continue;
      for (let dr = -2; dr <= 2; dr++)
        for (let dc = -2; dc <= 2; dc++)
          set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  set(n - 8, 8, true); // the always-dark module
  for (let i = 0; i < 9; i++) {
    fn[8][i] = true;
    fn[i][8] = true;
  } // format areas (written later)
  for (let i = 0; i < 8; i++) {
    fn[8][n - 1 - i] = true;
    fn[n - 1 - i][8] = true;
  }
  if (v >= 7) {
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 3; j++) {
        fn[i][n - 11 + j] = true;
        fn[n - 11 + j][i] = true;
      }
  }

  // data bits, zig-zag from the bottom right, skipping the vertical timing column
  const bits = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >>> i) & 1);
  const remainder = v >= 2 && v <= 6 ? 7 : 0;
  for (let i = 0; i < remainder; i++) bits.push(0);
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++)
      for (let j = 0; j < 2; j++) {
        const c = right - j,
          up = ((right + 1) & 2) === 0,
          r = up ? n - 1 - vert : vert;
        if (!fn[r][c] && k < bits.length) mod[r][c] = bits[k++] === 1;
      }
  }
  return { n, mod, fn };
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function applyFormat(m, n, mask, v) {
  const fmt = ((((0b00 << 3) | mask) << 10) | bch((0b00 << 3) | mask, 0x537, 10)) ^ 0x5412; // level M = 00
  const bit = (i) => ((fmt >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
  m[7][8] = bit(6);
  m[8][8] = bit(7);
  m[8][7] = bit(8);
  for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) m[8][n - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) m[n - 15 + i][8] = bit(i);
  m[n - 8][8] = true;
  if (v >= 7) {
    const info = (v << 12) | bch(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const b = ((info >>> i) & 1) === 1,
        a = n - 11 + (i % 3),
        q = Math.floor(i / 3);
      m[q][a] = b;
      m[a][q] = b;
    }
  }
}

function penalty(m, n) {
  let p = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < n; a++) {
      let run = 1;
      for (let b = 1; b < n; b++) {
        const cur = pass ? m[b][a] : m[a][b],
          prev = pass ? m[b - 1][a] : m[a][b - 1];
        if (cur === prev) {
          run++;
          if (run === 5) p += 3;
          else if (run > 5) p++;
        } else run = 1;
      }
      for (let b = 0; b + 10 < n; b++) {
        const g = (i) => (pass ? m[b + i][a] : m[a][b + i]);
        const w1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0],
          w2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
        if (w1.every((x, i) => (g(i) ? 1 : 0) === x)) p += 40;
        if (w2.every((x, i) => (g(i) ? 1 : 0) === x)) p += 40;
      }
    }
  }
  for (let r = 0; r + 1 < n; r++)
    for (let c = 0; c + 1 < n; c++)
      if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
  let dark = 0;
  for (const row of m) for (const x of row) if (x) dark++;
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

// Returns a square array of booleans (true = dark), without the quiet zone.
export function encode(text) {
  const bytes = utf8(text),
    v = pickVersion(bytes.length);
  const { n, mod, fn } = build(v, interleave(dataCodewords(bytes, v), v));
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const m = mod.map((row, r) => row.map((x, c) => (fn[r][c] ? x : x !== MASKS[mask](r, c))));
    applyFormat(m, n, mask, v);
    const p = penalty(m, n);
    if (!best || p < best.p) best = { p, m, mask };
  }
  return { version: v, size: n, mask: best.mask, modules: best.m };
}

// SVG with a white quiet zone of 4 modules. Attributes only. `label` becomes the accessible name.
export function qrSvg(text, { scale = 5, label = "QR code" } = {}) {
  const { size, modules } = encode(text),
    q = 4,
    dim = size + 2 * q;
  let d = "";
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r][c]) {
        c++;
        continue;
      }
      let e = c;
      while (e < size && modules[r][e]) e++;
      d += `M${c + q} ${r + q}h${e - c}v1h${-(e - c)}z`;
      c = e;
    }
  }
  const name = String(label).replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${dim * scale}" height="${dim * scale}" role="img" aria-label="${name}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>`;
}
