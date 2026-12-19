// B3-103: dependency-free PDF writer (PDF 1.4, Helvetica, A4, wrapped tables with repeating headers and page numbers) published as ctx.b3.pdf, plus a "table → PDF" export for any list the user is already allowed to see.
const W = { narrow: new Set("iljtf.,;:'|! I[]()-/\\"), wide: new Set('mwMW@%'), upper: /[A-Z]/, digit: /\d/ };
const cw = ch =>
  W.narrow.has(ch)
    ? 0.28
    : W.wide.has(ch)
      ? 0.85
      : W.upper.test(ch)
        ? 0.67
        : W.digit.test(ch)
          ? 0.556
          : ch === ' '
            ? 0.278
            : 0.5;
export const textW = (s, size) => [...String(s)].reduce((a, ch) => a + cw(ch), 0) * size;
const enc = s => {
  let o = '';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    o +=
      c === 40 || c === 41 || c === 92
        ? '\\' + ch
        : c >= 32 && c < 127
          ? ch
          : c >= 160 && c < 256
            ? '\\' + c.toString(8).padStart(3, '0')
            : c === 8211 || c === 8212
              ? '-'
              : c === 8217 || c === 8216
                ? "'"
                : c === 8220 || c === 8221
                  ? '"'
                  : c === 0x2713
                    ? 'v'
                    : ' ';
  }
  return o;
};
export const wrap = (s, width, size) => {
  const out = [];
  for (const para of String(s ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (textW(t, size) <= width) {
        line = t;
        continue;
      }
      if (line) out.push(line);
      let w = word;
      while (textW(w, size) > width && w.length > 1) {
        let k = w.length;
        while (k > 1 && textW(w.slice(0, k), size) > width) k--;
        out.push(w.slice(0, k));
        w = w.slice(k);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
};
// doc: { title, subtitle?, footer?, blocks: [{type:'h', text}|{type:'p', text}|{type:'table', cols:[{key,label,w?}], rows}|{type:'kv', pairs:[[k,v]]}|{type:'space', h}] }
export function buildPdf(doc) {
  const PW = 595,
    PH = 842,
    M = 40,
    cwid = PW - 2 * M;
  const pages = [];
  let ops, y;
  const newPage = () => {
    ops = [];
    pages.push(ops);
    y = PH - M;
    if (pages.length > 1) {
      ops.push(`BT /F2 9 Tf ${M} ${y} Td (${enc(doc.title)}) Tj ET`);
      y -= 16;
    }
  };
  const text = (s, x, size, bold = false) =>
    ops.push(`BT /F${bold ? 2 : 1} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${enc(s)}) Tj ET`);
  const need = h => {
    if (y - h < M + 20) newPage();
  };
  newPage();
  text(doc.title, M, 16, true);
  y -= 20;
  if (doc.subtitle) {
    for (const l of wrap(doc.subtitle, cwid, 10)) {
      text(l, M, 10);
      y -= 13;
    }
  }
  y -= 6;
  for (const b of doc.blocks || []) {
    if (b.type === 'h') {
      need(30);
      y -= 8;
      text(b.text, M, 12, true);
      y -= 16;
    } else if (b.type === 'p')
      for (const l of wrap(b.text, cwid, 10)) {
        need(14);
        text(l, M, 10);
        y -= 13;
      }
    else if (b.type === 'space') y -= b.h || 10;
    else if (b.type === 'kv')
      for (const [k, v] of b.pairs) {
        const ls = wrap(v, cwid - 150, 10);
        need(13 * ls.length);
        text(k, M, 10, true);
        ls.forEach((l, i) => {
          text(l, M + 150, 10);
          y -= 13;
        });
      }
    else if (b.type === 'table') {
      const cols = b.cols;
      const wsum = cols.reduce((a, c) => a + (c.w || 1), 0);
      const ws = cols.map(c => ((c.w || 1) / wsum) * cwid);
      const head = () => {
        need(30);
        ops.push(`0.9 g ${M} ${(y - 4).toFixed(1)} ${cwid} 16 re f 0 g`);
        let x = M + 3;
        cols.forEach((c, i) => {
          text(wrap(c.label, ws[i] - 6, 9)[0] || '', x, 9, true);
          x += ws[i];
        });
        y -= 16;
      };
      head();
      for (const r of b.rows) {
        const cells = cols.map((c, i) => wrap(r[c.key] ?? '', ws[i] - 6, 9).slice(0, 6));
        const lines = Math.max(1, ...cells.map(c => c.length));
        if (y - lines * 11 < M + 20) {
          newPage();
          head();
        }
        let x = M + 3;
        cells.forEach((c, i) => {
          c.forEach((l, k) =>
            ops.push(`BT /F1 9 Tf ${x.toFixed(1)} ${(y - k * 11).toFixed(1)} Td (${enc(l)}) Tj ET`),
          );
          x += ws[i];
        });
        y -= lines * 11 + 3;
        ops.push(`0.85 G ${M} ${(y + 1.5).toFixed(1)} m ${PW - M} ${(y + 1.5).toFixed(1)} l S 0 G`);
      }
      if (!b.rows.length) {
        text('(no rows)', M + 3, 9);
        y -= 14;
      }
      y -= 6;
    }
  }
  const total = pages.length;
  pages.forEach((p, i) =>
    p.push(
      `BT /F1 8 Tf ${M} 24 Td (${enc((doc.footer ? doc.footer + '  |  ' : '') + 'Page ' + (i + 1) + ' of ' + total)}) Tj ET`,
    ),
  );
  const objs = [];
  const add = s => objs.push(s) && objs.length;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const p of pages) {
    const c = p.join('\n');
    const cid = add(`<< /Length ${Buffer.byteLength(c, 'latin1')} >>\nstream\n${c}\nendstream`);
    const pid = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`,
    );
    kids.push(pid + ' 0 R');
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  const info = add(
    `<< /Title (${enc(doc.title)}) /Producer (MAU Business College Live Class) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`,
  );
  let out = '%PDF-1.4\n';
  const off = [];
  objs.forEach((o, i) => {
    off.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x0 = Buffer.byteLength(out, 'latin1');
  out +=
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${x0}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
export default {
  id: 'pdf-writer',
  order: 170,
  group: 'reports',
  codes: { 'B3-103': ['B', 'PDF writer engine + table-to-PDF export (A4, wrapped tables, page numbers)'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Table → PDF',
    summary:
      'Turns rows you already have on screen into a PDF. Paste a title and a JSON array of rows; columns are taken from the first row. Up to 2,000 rows. Nothing is stored.',
    actions: [
      {
        id: 'pdf',
        label: 'Make PDF',
        method: 'POST',
        path: '/api/v1/b3/export/pdf',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'rows', label: 'Rows (JSON array of objects)', type: 'json' },
        ],
        render: { type: 'download', file: 'export.pdf' },
      },
    ],
  },
  init(ctx) {
    ctx.b3.pdf = { build: buildPdf, wrap, textW };
    ctx.route('POST', '/api/v1/b3/export/pdf', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { title: 'str:1..120', rows: 'arr:0..2000' });
      const rows = b.rows.filter(x => x && typeof x === 'object');
      const keys = [...new Set(rows.slice(0, 20).flatMap(x => Object.keys(x)))].slice(0, 10);
      return {
        __raw: {
          body: buildPdf({
            title: b.title,
            subtitle: `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC for ${r.user.name}`,
            blocks: [
              {
                type: 'table',
                cols: keys.map(k => ({ key: k, label: k })),
                rows: rows.map(x =>
                  Object.fromEntries(
                    keys.map(k => [k, typeof x[k] === 'object' ? JSON.stringify(x[k]) : x[k]]),
                  ),
                ),
              },
            ],
          }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="export.pdf"',
          },
        },
      };
    });
  },
};
