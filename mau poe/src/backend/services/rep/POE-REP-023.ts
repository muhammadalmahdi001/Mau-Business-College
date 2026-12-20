import { defineService, ensure } from "../../core/service";
import { buildPdf, type PdfLine } from "../../core/pdf";
import { toBase64 } from "../../core/zip";

export interface PdfSection {
  heading: string;
  lines: string[];
}
export interface PdfReportOutput {
  base64: string;
  bytes: number;
  pages: number;
  fileName: string;
}

const wrap = (s: string, width: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const w of s.split(/\s+/)) {
    if ((line + " " + w).trim().length > width) {
      out.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out.length ? out : [""];
};

/** Builds a real multi-page PDF report (title, generation stamp, sections, word-wrapped lines, page footer); text is escaped so content cannot break the file. */
export default defineService<
  {
    title: string;
    subtitle?: string;
    generatedAt: string;
    sections: PdfSection[];
    fileBaseName: string;
    linesPerPage?: number;
  },
  PdfReportOutput
>(
  {
    code: "POE-REP-023",
    name: "Support PDF reports",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "internal_verifier",
      "centre_manager",
      "auditor",
      "registrar",
    ],
  },
  ({ title, subtitle, generatedAt, sections, fileBaseName, linesPerPage = 48 }) => {
    ensure(title.trim().length > 0, "a report needs a title");
    ensure(
      /^[A-Za-z0-9_-]{1,60}$/.test(fileBaseName),
      "file name may use letters, digits, - and _ only",
    );
    ensure(linesPerPage >= 10 && linesPerPage <= 80, "lines per page must be 10 to 80");
    const all: PdfLine[] = [
      { text: title, size: 18, bold: true },
      ...(subtitle ? [{ text: subtitle, size: 12 }] : []),
      { text: `Generated ${generatedAt}`, size: 9 },
      { text: "" },
    ];
    for (const s of sections) {
      all.push({ text: s.heading, size: 13, bold: true });
      for (const l of s.lines) wrap(l, 90).forEach((t) => all.push({ text: t }));
      all.push({ text: "" });
    }
    const pages: PdfLine[][] = [];
    for (let i = 0; i < all.length; i += linesPerPage) pages.push(all.slice(i, i + linesPerPage));
    ensure(pages.length <= 500, "report is too long for one PDF");
    const bytes = buildPdf(pages, title);
    return {
      base64: toBase64(bytes),
      bytes: bytes.length,
      pages: pages.length,
      fileName: `${fileBaseName}.pdf`,
    };
  },
);
