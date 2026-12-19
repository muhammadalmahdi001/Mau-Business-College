// A small vector PDF writer for whiteboard pages (no dependencies). Draws the same prims the board draws, so a handout
// printed from the PDF matches the screen: paths, ellipses, text in the PDF standard fonts, and JPEG / PNG pictures.
import zlib from 'node:zlib';
import { textWidth } from '../../frontend/js/room/board/lib/scene.js';

const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
// Characters the standard Latin fonts lack, drawn from the Symbol font instead.
const SYM = {
  α: 'a',
  β: 'b',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  θ: 'q',
  λ: 'l',
  μ: 'm',
  π: 'p',
  ρ: 'r',
  σ: 's',
  τ: 't',
  φ: 'f',
  ω: 'w',
  Δ: 'D',
  Ω: 'W',
  Σ: 'S',
  Π: 'P',
  Θ: 'Q',
  Φ: 'F',
  '∞': '\xa5',
  '≤': '\xa3',
  '≥': '\xb3',
  '≠': '\xb9',
  '≈': '\xbb',
  '→': '\xae',
  '←': '\xac',
  '⇒': '\xde',
  '∑': '\xe5',
  '∏': '\xd5',
  '∫': '\xf2',
  '√': '\xd6',
  '−': '-',
  '—': '-',
  '…': '...',
};
const WIN = { '•': 0x95, '–': 0x96, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '€': 0x80 };
const FONTS = {
  sans: ['F1', 'F2', 'Helvetica', 'Helvetica-Bold'],
  serif: ['F3', 'F4', 'Times-Roman', 'Times-Bold'],
  mono: ['F5', 'F6', 'Courier', 'Courier-Bold'],
  hand: ['F7', 'F8', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
};
const n = v => (Math.round(v * 100) / 100).toString();
const hex = c => {
  if (!c || c === 'none' || c === 'transparent') return null;
  let h = String(c).replace('#', '');
  if (h.length === 3)
    h = h
      .split('')
      .map(x => x + x)
      .join('');
  const a = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
  const r = parseInt(h.slice(0, 2), 16) / 255,
    g = parseInt(h.slice(2, 4), 16) / 255,
    b = parseInt(h.slice(4, 6), 16) / 255;
  return Number.isFinite(r + g + b) ? { r, g, b, a } : null;
};
const esc = s => s.replace(/[\\()]/g, m => '\\' + m);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function charW(ch, family, size, bold) {
  const code = ch.charCodeAt(0);
  if (family === 'mono') return 0.6 * size;
  const base = code >= 32 && code <= 126 ? HELV[code - 32] / 1000 : 0.55;
  return base * size * (family === 'serif' ? 0.93 : 1) * (bold ? 1.04 : 1);
}
export const pdfTextWidth = (s, family, size, bold) =>
  [...s].reduce((w, ch) => w + (SYM[ch] ? 0.58 * size : charW(ch, family, size, bold)), 0);

// Splits text into runs that use the Symbol font or the text font.
function runsOf(s) {
  const out = [];
  for (const ch of s) {
    const sym = SYM[ch] && SYM[ch] !== '-' && SYM[ch] !== '...' ? SYM[ch] : null;
    const last = out[out.length - 1];
    const piece = sym ?? (SYM[ch] || ch);
    const kind = sym ? 'sym' : 'txt';
    if (last && last.kind === kind) last.s += piece;
    else out.push({ kind, s: piece });
  }
  return out;
}
function encodeWin(s) {
  const bytes = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    bytes.push(WIN[ch] ?? (c < 256 ? c : 63));
  }
  return Buffer.from(bytes);
}
const pdfStr = buf =>
  '(' +
  [...buf]
    .map(b =>
      b === 40 || b === 41 || b === 92
        ? '\\' + String.fromCharCode(b)
        : b < 32 || b > 126
          ? '\\' + b.toString(8).padStart(3, '0')
          : String.fromCharCode(b),
    )
    .join('') +
  ')';

function smoothSegments(pts, closed) {
  // returns drawing ops for a path through pts using the same midpoint quadratic smoothing the board uses
  const ops = [];
  if (pts.length < 3 || closed) {
    pts.forEach((p, i) => ops.push(i ? ['l', p] : ['m', p]));
    if (closed) ops.push(['h']);
    return ops;
  }
  ops.push(['m', pts[0]]);
  let cur = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i],
      e = mid(pts[i], pts[i + 1]);
    ops.push([
      'c',
      [cur[0] + (2 / 3) * (c[0] - cur[0]), cur[1] + (2 / 3) * (c[1] - cur[1])],
      [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])],
      e,
    ]);
    cur = e;
  }
  ops.push(['l', pts[pts.length - 1]]);
  return ops;
}

export class PdfDoc {
  constructor() {
    this.pages = [];
    this.images = [];
  }
  // prims: board prims; box: the world rectangle shown; bg: background colour; resolveImage(src) -> {data:Buffer,mime}|null
  addPage({ prims, box, bg = '#ffffff', title = '', resolveImage, maxW = 842, background }) {
    const k = Math.min(1, maxW / box.w);
    const W = box.w * k,
      H = box.h * k;
    const gs = new Map();
    const xo = [];
    const X = x => (x - box.x) * k,
      Y = y => H - (y - box.y) * k;
    let s = '';
    const col = (c, stroke) => {
      const h = hex(c);
      if (!h) return false;
      s += `${n(h.r)} ${n(h.g)} ${n(h.b)} ${stroke ? 'RG' : 'rg'}\n`;
      return true;
    };
    const alpha = a => {
      if (a == null || a >= 1) return false;
      const key = n(a);
      if (!gs.has(key)) gs.set(key, 'G' + gs.size);
      s += `/${gs.get(key)} gs\n`;
      return true;
    };
    const bgc = hex(bg);
    if (bgc) s += `${n(bgc.r)} ${n(bgc.g)} ${n(bgc.b)} rg 0 0 ${n(W)} ${n(H)} re f\n`;
    if (background) s += background({ X, Y, k, W, H, box });
    const pathOps = ops => {
      for (const o of ops) {
        if (o[0] === 'm') s += `${n(X(o[1][0]))} ${n(Y(o[1][1]))} m\n`;
        else if (o[0] === 'l') s += `${n(X(o[1][0]))} ${n(Y(o[1][1]))} l\n`;
        else if (o[0] === 'c')
          s += `${n(X(o[1][0]))} ${n(Y(o[1][1]))} ${n(X(o[2][0]))} ${n(Y(o[2][1]))} ${n(X(o[3][0]))} ${n(Y(o[3][1]))} c\n`;
        else s += 'h\n';
      }
    };
    const paint = (fillOk, strokeOk) => (fillOk && strokeOk ? 'B' : fillOk ? 'f' : strokeOk ? 'S' : 'n');
    for (const m of prims) {
      s += 'q\n';
      const a = alpha(m.op);
      if (m.t === 'path' && m.pts.length) {
        const f = m.fill ? col(m.fill, false) : false;
        const st = m.stroke && (m.w || 0) > 0 ? col(m.stroke, true) : false;
        if (st) s += `${n((m.w || 1) * k)} w 1 J 1 j\n`;
        if (m.dash) s += `[${m.dash.map(d => n(d * k)).join(' ')}] 0 d\n`;
        if (m.pts.length === 1) {
          const p = m.pts[0];
          if (m.stroke) col(m.stroke, false);
          s += `${n(X(p[0]) - ((m.w || 2) * k) / 2)} ${n(Y(p[1]) - ((m.w || 2) * k) / 2)} ${n((m.w || 2) * k)} ${n((m.w || 2) * k)} re f\n`;
        } else {
          pathOps(
            m.smooth
              ? smoothSegments(m.pts, m.closed)
              : m.pts.map((p, i) => (i ? ['l', p] : ['m', p])).concat(m.closed ? [['h']] : []),
          );
          s += paint(f && m.closed, st) + '\n';
        }
      } else if (m.t === 'ellipse') {
        const f = m.fill ? col(m.fill, false) : false;
        const st = m.stroke && (m.w || 0) > 0 ? col(m.stroke, true) : false;
        if (st) s += `${n((m.w || 1) * k)} w\n`;
        if (m.dash) s += `[${m.dash.map(d => n(d * k)).join(' ')}] 0 d\n`;
        const pts = [];
        const full = m.a0 == null || m.a1 == null || Math.abs(m.a1 - m.a0) >= 2 * Math.PI - 1e-6;
        const a0 = full ? 0 : m.a0,
          a1 = full ? 2 * Math.PI : m.a1;
        const steps = Math.max(
          16,
          Math.ceil((Math.abs(a1 - a0) / (2 * Math.PI)) * Math.min(120, 24 + Math.max(m.rx, m.ry) / 2)),
        );
        const cr = Math.cos(m.rot || 0),
          sr = Math.sin(m.rot || 0);
        for (let i = 0; i <= steps; i++) {
          const t = a0 + ((a1 - a0) * i) / steps;
          const ex = m.rx * Math.cos(t),
            ey = m.ry * Math.sin(t);
          pts.push([m.c[0] + ex * cr - ey * sr, m.c[1] + ex * sr + ey * cr]);
        }
        pathOps(pts.map((p, i) => (i ? ['l', p] : ['m', p])).concat(full ? [['h']] : []));
        s += paint(f && full, st) + '\n';
      } else if (m.t === 'text' && m.s) {
        const fam = FONTS[m.font] ? m.font : 'sans';
        const fname = FONTS[fam][m.bold ? 1 : 0];
        const size = m.size * k;
        const w = pdfTextWidth(m.s, fam, m.size, m.bold) * k;
        const x0 = m.anchor === 'middle' ? -w / 2 : m.anchor === 'end' ? -w : 0;
        if (m.halo) {
          // the halo is drawn as a thick white outline under the text
          col(m.halo, true);
          s += `${n(size * 0.28)} w 1 j 1 Tr\n`;
        }
        const draw = () => {
          s += 'BT\n';
          const cos = Math.cos(-(m.rot || 0)),
            sin = Math.sin(-(m.rot || 0));
          s += `${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(X(m.p[0]))} ${n(Y(m.p[1]))} Tm\n`;
          let dx = x0;
          for (const run of runsOf(m.s)) {
            const f = run.kind === 'sym' ? 'F9' : fname;
            const str = run.kind === 'sym' ? Buffer.from(run.s, 'latin1') : encodeWin(run.s);
            s += `1 0 0 1 ${n(dx)} 0 Td /${f} ${n(size)} Tf ${pdfStr(str)} Tj 1 0 0 1 ${n(-dx)} 0 Td\n`;
            dx += pdfTextWidth(run.s, fam, m.size, m.bold) * k;
          }
          s += 'ET\n';
        };
        if (m.halo) {
          draw();
          s += '0 Tr\n';
        }
        col(m.color || '#000000', false);
        draw();
        if (m.under) {
          col(m.color || '#000000', true);
          s += `${n(size / 14)} w ${n(X(m.p[0]) + x0)} ${n(Y(m.p[1]) - size * 0.12)} m ${n(X(m.p[0]) + x0 + w)} ${n(Y(m.p[1]) - size * 0.12)} l S\n`;
        }
      } else if (m.t === 'img') {
        const img = resolveImage?.(m.src);
        const reg = img && this.registerImage(img);
        if (reg) {
          const idx = xo.length;
          xo.push(reg);
          s += `${n(m.w * k)} 0 0 ${n(m.h * k)} ${n(X(m.p[0]))} ${n(Y(m.p[1] + m.h))} cm /Im${idx} Do\n`;
        } else {
          col('#eef2f0', false);
          col('#9aa8a2', true);
          s += `${n(X(m.p[0]))} ${n(Y(m.p[1] + m.h))} ${n(m.w * k)} ${n(m.h * k)} re B\n`;
        }
      }
      void a;
      s += 'Q\n';
    }
    this.pages.push({ W, H, content: s, gs, xo, title });
  }
  registerImage({ data, mime }) {
    if (mime === 'image/jpeg') {
      let i = 2,
        w = 0,
        h = 0,
        comps = 3;
      while (i < data.length) {
        if (data[i] !== 0xff) return null;
        const marker = data[i + 1];
        const len = data.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xc3) {
          h = data.readUInt16BE(i + 5);
          w = data.readUInt16BE(i + 7);
          comps = data[i + 9];
          break;
        }
        i += 2 + len;
      }
      if (!w) return null;
      return {
        w,
        h,
        filter: 'DCTDecode',
        cs: comps === 1 ? 'DeviceGray' : comps === 4 ? 'DeviceCMYK' : 'DeviceRGB',
        body: data,
        decode: comps === 4 ? '/Decode [1 0 1 0 1 0 1 0]' : '',
      };
    }
    if (mime === 'image/png') {
      if (data.readUInt32BE(0) !== 0x89504e47) return null;
      let p = 8,
        w = 0,
        h = 0,
        depth = 8,
        ct = 2,
        inter = 0;
      const idat = [];
      while (p < data.length) {
        const len = data.readUInt32BE(p),
          type = data.toString('latin1', p + 4, p + 8);
        if (type === 'IHDR') {
          w = data.readUInt32BE(p + 8);
          h = data.readUInt32BE(p + 12);
          depth = data[p + 16];
          ct = data[p + 17];
          inter = data[p + 20];
        } else if (type === 'IDAT') idat.push(data.subarray(p + 8, p + 8 + len));
        else if (type === 'IEND') break;
        p += 12 + len;
      }
      if (inter || depth !== 8 || (ct !== 2 && ct !== 0)) return null; // alpha and palette pictures are shown as a frame
      const colors = ct === 2 ? 3 : 1;
      return {
        w,
        h,
        filter: 'FlateDecode',
        cs: ct === 2 ? 'DeviceRGB' : 'DeviceGray',
        body: Buffer.concat(idat),
        decode: `/DecodeParms << /Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${w} >>`,
      };
    }
    return null;
  }
  toBuffer() {
    const objs = [];
    const add = body => objs.push(body) && objs.length;
    const fontObj = (name, subtype = 'Type1') =>
      add(
        Buffer.from(
          `<< /Type /Font /Subtype /${subtype} /BaseFont /${name} ${name === 'Symbol' ? '' : '/Encoding /WinAnsiEncoding'} >>`,
        ),
      );
    const fids = {};
    for (const fam of Object.values(FONTS)) {
      fids[fam[0]] = fontObj(fam[2]);
      fids[fam[1]] = fontObj(fam[3]);
    }
    fids.F9 = fontObj('Symbol');
    const fontRes = Object.entries(fids)
      .map(([k, v]) => `/${k} ${v} 0 R`)
      .join(' ');
    const catalog = add(Buffer.from('')); // placeholder 1-based index fixed below
    const pagesObj = add(Buffer.from(''));
    const pageIds = [];
    for (const pg of this.pages) {
      const xobjs = pg.xo.map(r => {
        const id = add(
          Buffer.concat([
            Buffer.from(
              `<< /Type /XObject /Subtype /Image /Width ${r.w} /Height ${r.h} /ColorSpace /${r.cs} /BitsPerComponent 8 /Filter /${r.filter} ${r.decode} /Length ${r.body.length} >>\nstream\n`,
            ),
            r.body,
            Buffer.from('\nendstream'),
          ]),
        );
        return id;
      });
      const stream = zlib.deflateSync(Buffer.from(pg.content, 'latin1'));
      const cid = add(
        Buffer.concat([
          Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`),
          stream,
          Buffer.from('\nendstream'),
        ]),
      );
      const gsRes = [...pg.gs].map(([a, nme]) => `/${nme} << /ca ${a} /CA ${a} >>`).join(' ');
      const xr = xobjs.map((id, i) => `/Im${i} ${id} 0 R`).join(' ');
      const pid = add(
        Buffer.from(
          `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${n(pg.W)} ${n(pg.H)}] /Contents ${cid} 0 R /Resources << /Font << ${fontRes} >> /ExtGState << ${gsRes} >> /XObject << ${xr} >> >> >>`,
        ),
      );
      pageIds.push(pid);
    }
    objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
    objs[pagesObj - 1] = Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map(i => i + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`,
    );
    const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
    const offs = [];
    let pos = parts[0].length;
    objs.forEach((o, i) => {
      offs.push(pos);
      const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
      parts.push(b);
      pos += b.length;
    });
    let xref =
      `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
      offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
    parts.push(Buffer.from(xref));
    return Buffer.concat(parts);
  }
}
void textWidth;
