// B3-106: dependency-free .xlsx writer (OOXML in a hand-built ZIP: bold header, frozen header row, column widths, real numbers) published as ctx.b3.xlsx, plus a "table → Excel" export.
import zlib from 'node:zlib';
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export const crc32 = buf => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export const zip = files => {
  const parts = [],
    cen = [];
  let off = 0;
  const d = new Date(),
    dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content),
      comp = zlib.deflateRawSync(data),
      nm = Buffer.from(name),
      crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(tm, 10);
    lh.writeUInt16LE(dt, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(tm, 12);
    ch.writeUInt16LE(dt, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE(off, 42);
    cen.push(ch, nm);
    off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
};
const X = s =>
  String(s)
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = i => {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};
// sheets: [{name, cols:[{key,label,w?}], rows:[{}]}]
export const buildXlsx = sheets => {
  const names = sheets.map((s, i) =>
    X(
      String(s.name || 'Sheet' + (i + 1))
        .replace(/[\[\]*?:\/\\]/g, '_')
        .slice(0, 31),
    ),
  );
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6E6E6"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  };
  sheets.forEach((s, i) => {
    const cell = (v, r, c, st) => {
      const ref = colName(c) + r;
      if (typeof v === 'number' && Number.isFinite(v))
        return `<c r="${ref}"${st ? ` s="${st}"` : ''}><v>${v}</v></c>`;
      if (v === null || v === undefined || v === '') return '';
      return `<c r="${ref}" t="inlineStr"${st ? ` s="${st}"` : ''}><is><t xml:space="preserve">${X(typeof v === 'object' ? JSON.stringify(v) : v)}</t></is></c>`;
    };
    const widths = s.cols.map(
      (c, k) =>
        c.w ||
        Math.min(
          50,
          Math.max(
            10,
            String(c.label).length + 2,
            ...s.rows.slice(0, 60).map(r => String(r[c.key] ?? '').length + 2),
          ),
        ),
    );
    const rows = [
      `<row r="1">${s.cols.map((c, k) => cell(c.label, 1, k, 1)).join('')}</row>`,
      ...s.rows.map(
        (r, j) => `<row r="${j + 2}">${s.cols.map((c, k) => cell(r[c.key], j + 2, k)).join('')}</row>`,
      ),
    ];
    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
  });
  return zip(files);
};
export default {
  id: 'xlsx-writer',
  order: 170.3,
  group: 'reports',
  codes: { 'B3-106': ['B', 'XLSX writer engine + table-to-Excel export (real numbers, frozen bold header)'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Table → Excel',
    summary:
      'Turns rows you already have into an .xlsx workbook (numbers stay numbers). Paste a JSON array of objects; up to 5,000 rows. Nothing is stored.',
    actions: [
      {
        id: 'xlsx',
        label: 'Make Excel file',
        method: 'POST',
        path: '/api/v1/b3/export/xlsx',
        fields: [
          { name: 'title', label: 'Sheet name' },
          { name: 'rows', label: 'Rows (JSON array of objects)', type: 'json' },
        ],
        render: { type: 'download', file: 'export.xlsx' },
      },
    ],
  },
  init(ctx) {
    ctx.b3.xlsx = { build: buildXlsx, zip };
    ctx.route('POST', '/api/v1/b3/export/xlsx', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { title: 'str:1..31', rows: 'arr:0..5000' });
      const rows = b.rows.filter(x => x && typeof x === 'object');
      const keys = [...new Set(rows.slice(0, 30).flatMap(x => Object.keys(x)))].slice(0, 40);
      return {
        __raw: {
          body: buildXlsx([{ name: b.title, cols: keys.map(k => ({ key: k, label: k })), rows }]),
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-disposition': 'attachment; filename="export.xlsx"',
          },
        },
      };
    });
  },
};
