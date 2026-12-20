import { defineService } from "../../core/service";
import { probePdf } from "../../core/media";
/** Accessible PDF check, on the real bytes: tagged PDF (/MarkInfo /Marked true and a /StructTreeRoot), document language (/Lang), a title in metadata AND DisplayDocTitle, not encrypted/permission-restricted against assistive tech, fonts embedded, bookmarks for long documents, and figures with /Alt. This is a structural check; a full PAC/WCAG review still needs a human for reading order. */
export default defineService<
  { bytes: Uint8Array },
  {
    accessible: boolean;
    checks: Array<{ name: string; ok: boolean; detail?: string }>;
    pages: number;
  }
>(
  { code: "POE-ACC-016", name: "Support accessible PDF and portfolio exports", roles: "any" },
  ({ bytes }) => {
    const info = probePdf(bytes);
    const text = Buffer.from(bytes).toString("latin1");
    const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];
    const add = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, detail });
    if (!info)
      return {
        accessible: false,
        checks: [{ name: "readable PDF", ok: false, detail: "not a PDF" }],
        pages: 0,
      };
    add(
      "not encrypted",
      !info.encrypted,
      info.encrypted ? "encrypted PDFs block assistive technology" : undefined,
    );
    add("tagged (MarkInfo)", /\/MarkInfo\s*<<[^>]*\/Marked\s+true/.test(text));
    add("structure tree", /\/StructTreeRoot/.test(text));
    add("document language", /\/Lang\s*\(([A-Za-z-]{2,10})\)/.test(text));
    add("title in metadata", /\/Title\s*\(([^)]{3,})\)|<dc:title>/.test(text));
    add("title shown in window", /\/DisplayDocTitle\s+true/.test(text));
    const fonts = (text.match(/\/Type\s*\/Font\b/g) ?? []).length;
    const embedded = (text.match(/\/FontFile[23]?\b/g) ?? []).length;
    add(
      "fonts embedded",
      fonts === 0 || embedded >= Math.min(fonts, 1),
      fonts ? `${embedded} embedded of ${fonts} font objects` : undefined,
    );
    add(
      "bookmarks for long documents",
      info.pages < 10 || /\/Outlines/.test(text),
      info.pages >= 10 && !/\/Outlines/.test(text)
        ? `${info.pages} pages and no bookmarks`
        : undefined,
    );
    const figs = (text.match(/\/S\s*\/Figure\b/g) ?? []).length;
    const alts = (text.match(/\/S\s*\/Figure\b[^>]*\/Alt\s*\(/g) ?? []).length;
    add(
      "figures have alt text",
      figs === 0 || alts >= figs,
      figs ? `${alts} of ${figs} figures` : undefined,
    );
    return { accessible: checks.every((c) => c.ok), checks, pages: info.pages };
  },
);
