import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "GDL-104",
  lab: "GDLAB",
  title: "Layout grid generator: columns, gutters, margins & SVG overlay",
  summary:
    "Calculates column widths, gutter and margin positions for a page or screen grid, snaps a list of elements to the grid and reports which elements are misaligned, with an SVG overlay.",
  fields: [
    f("pageWidth", "number", 794),
    f("pageHeight", "number", 1123),
    f("columns", "number", 12),
    f("gutter", "number", 16),
    f("marginX", "number", 48),
    f("marginY", "number", 48),
    f("elements", "json", [
      { name: "Header", x: 48, y: 48, w: 698, h: 80 },
      { name: "Sidebar", x: 48, y: 150, w: 183, h: 400 },
      { name: "Body", x: 250, y: 150, w: 400, h: 400 },
    ]),
  ],
  run(i) {
    const inner = i.pageWidth - 2 * i.marginX,
      col = (inner - (i.columns - 1) * i.gutter) / i.columns;
    need(col > 0 && i.columns >= 1 && i.columns <= 24, "columns 1-24 and positive column width");
    const cols = Array.from({ length: i.columns }, (_, k) => ({
        col: k + 1,
        x: round(i.marginX + k * (col + i.gutter), 2),
        w: round(col, 2),
      })),
      snapX = (x) => {
        const near = cols.reduce((b, c) => (Math.abs(c.x - x) < Math.abs(b.x - x) ? c : b));
        return near;
      },
      els = i.elements.map((e) => {
        const s = snapX(e.x),
          spanN = Math.max(1, Math.round((e.w + i.gutter) / (col + i.gutter))),
          idealW = spanN * col + (spanN - 1) * i.gutter,
          dx = Math.abs(e.x - s.x),
          dw = Math.abs(e.w - idealW);
        return {
          element: e.name,
          startsAtColumn: s.col,
          spans: spanN,
          offBy: { x: round(dx, 1), width: round(dw, 1) },
          aligned: dx < 1 && dw < 1,
          snapped: { x: s.x, w: round(idealW, 2) },
        };
      }),
      svg = `<svg viewBox="0 0 ${i.pageWidth} ${i.pageHeight}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="none" stroke="currentColor" opacity=".3"/>${cols.map((c) => `<rect x="${c.x}" y="${i.marginY}" width="${c.w}" height="${i.pageHeight - 2 * i.marginY}" fill="#e53935" opacity=".12"/>`).join("")}${i.elements.map((e) => `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="none" stroke="#1e6fb8" stroke-width="2"/><text x="${e.x + 4}" y="${e.y + 14}" font-size="12" fill="currentColor">${e.name}</text>`).join("")}</svg>`;
    return {
      columnWidth: round(col, 3),
      columns: cols,
      elements: els,
      misaligned: els.filter((e) => !e.aligned).map((e) => e.element),
      svg,
    };
  },
});
