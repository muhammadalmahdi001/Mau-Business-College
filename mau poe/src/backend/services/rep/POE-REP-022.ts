import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";
import { bytesToBinaryString, toBase64, zipStore } from "../../core/zip";

export interface SheetColumn {
  key: string;
  header: string;
  type?: "text" | "number" | "boolean";
}
export interface SheetSpec {
  name: string;
  columns: SheetColumn[];
  rows: Array<Record<string, string | number | boolean | null>>;
}
export interface XlsxOutput {
  base64: string;
  bytes: number;
  sha256: string;
  sheets: number;
  rows: number;
  fileName: string;
}

const xe = (s: string) =>
  s
    .replace(
      /[<>&"']/g,
      (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!,
    )
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
const colName = (i: number) => {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/** Builds a genuine .xlsx workbook (inline strings, bold header row, widths from content); sheet names are validated and text is never interpreted as a formula. */
export default defineService<{ sheets: SheetSpec[]; fileBaseName: string }, XlsxOutput>(
  {
    code: "POE-REP-022",
    name: "Support spreadsheet exports",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "internal_verifier",
      "centre_manager",
      "auditor",
      "registrar",
    ],
  },
  ({ sheets, fileBaseName }) => {
    ensure(sheets.length > 0 && sheets.length <= 20, "a workbook needs 1 to 20 sheets");
    const names = new Set<string>();
    sheets.forEach((s) => {
      ensure(/^[^\[\]:*?\/\\]{1,31}$/.test(s.name), `invalid sheet name '${s.name}'`);
      ensure(!names.has(s.name.toLowerCase()), `sheet name '${s.name}' is used twice`);
      names.add(s.name.toLowerCase());
      ensure(
        s.columns.length > 0 && s.columns.length <= 200,
        `sheet '${s.name}' needs 1 to 200 columns`,
      );
      ensure(s.rows.length <= 100000, `sheet '${s.name}' has too many rows`);
    });
    ensure(
      /^[A-Za-z0-9_-]{1,60}$/.test(fileBaseName),
      "file name may use letters, digits, - and _ only",
    );
    const enc = new TextEncoder();
    const files: Array<{ name: string; data: Uint8Array }> = [];
    let totalRows = 0;
    const put = (name: string, text: string) => files.push({ name, data: enc.encode(text) });
    put(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    );
    put(
      "_rels/.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    );
    put(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    );
    put(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    );
    put(
      "xl/styles.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    );
    sheets.forEach((s, si) => {
      const widths = s.columns.map((c) =>
        Math.max(
          c.header.length,
          ...s.rows.slice(0, 500).map((r) => String(r[c.key] ?? "").length),
        ),
      );
      const cell = (
        ref: string,
        v: string | number | boolean | null | undefined,
        type: string | undefined,
        style = 0,
      ) => {
        if (v === null || v === undefined || v === "") return "";
        if (typeof v === "boolean") return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
        if ((type === "number" || typeof v === "number") && Number.isFinite(Number(v)))
          return `<c r="${ref}"><v>${Number(v)}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xe(String(v))}</t></is></c>`;
      };
      const head = `<row r="1">${s.columns.map((c, ci) => cell(colName(ci) + "1", c.header, "text", 1)).join("")}</row>`;
      const body = s.rows
        .map(
          (r, ri) =>
            `<row r="${ri + 2}">${s.columns.map((c, ci) => cell(colName(ci) + (ri + 2), r[c.key], c.type)).join("")}</row>`,
        )
        .join("");
      totalRows += s.rows.length;
      put(
        `xl/worksheets/sheet${si + 1}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, w + 2)}" customWidth="1"/>`).join("")}</cols><sheetData>${head}${body}</sheetData></worksheet>`,
      );
    });
    const bytes = zipStore(files);
    return {
      base64: toBase64(bytes),
      bytes: bytes.length,
      sha256: sha256Hex(bytesToBinaryString(bytes)),
      sheets: sheets.length,
      rows: totalRows,
      fileName: `${fileBaseName}.xlsx`,
    };
  },
);
