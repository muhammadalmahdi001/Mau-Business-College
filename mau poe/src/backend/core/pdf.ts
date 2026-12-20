/** Minimal PDF 1.4 writer (Helvetica text, A4, automatic pagination) used for report exports. */
const esc = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7e]/g, (c) => {
      const b = c.charCodeAt(0);
      return b < 256 ? "\\" + b.toString(8).padStart(3, "0") : "?";
    });
export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
}
export function buildPdf(pages: PdfLine[][], title: string): Uint8Array {
  const objs: string[] = [];
  const pageIds: number[] = [];
  const n = pages.length;
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`,
  );
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objs.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  );
  pages.forEach((lines, i) => {
    let y = 800;
    const ops: string[] = ["BT"];
    for (const l of lines) {
      const size = l.size ?? 11;
      y -= size + 5;
      ops.push(`/${l.bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 50 ${y} Tm (${esc(l.text)}) Tj`);
    }
    ops.push("ET", `BT /F1 8 Tf 1 0 0 1 50 30 Tm (${esc(title)}  -  page ${i + 1} of ${n}) Tj ET`);
    const stream = ops.join("\n");
    pageIds.push(5 + i * 2);
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
    );
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out +=
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
