import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const W = (s, fs) => {
  const g = {
    i: 0.28,
    l: 0.28,
    j: 0.28,
    t: 0.36,
    f: 0.36,
    r: 0.4,
    " ": 0.3,
    m: 0.88,
    w: 0.82,
    M: 0.9,
    W: 0.95,
  };
  return [...s].reduce((a, c) => a + (g[c] ?? (c >= "A" && c <= "Z" ? 0.68 : 0.55)), 0) * fs;
};
export default svc({
  id: "GDL-204",
  lab: "GDLAB",
  title:
    "Optimal line breaking: greedy vs minimum-raggedness dynamic programming with justification gaps",
  summary:
    "Breaks a paragraph into lines of a given measure two ways: the greedy fit most word processors use and the globally optimal minimum-badness breaking (cubic penalty on unused space, as in Knuth-Plass) that evens out the right edge, reporting each line's fill, the total badness and how word spacing would stretch if the text were justified.",
  fields: [
    f(
      "text",
      "area",
      "Typography is the craft of arranging type so that written language is legible, readable and appealing when displayed. The arrangement involves selecting typefaces, point sizes, line lengths, line spacing and letter spacing.",
    ),
    f("measurePt", "number", 260),
    f("fontSizePt", "number", 11),
  ],
  run(i) {
    const words = i.text.trim().split(/\s+/);
    need(
      words.length >= 5 && i.measurePt >= 60 && i.fontSizePt >= 6 && i.fontSizePt <= 40,
      "at least 5 words; measure >= 60pt; font 6-40pt",
    );
    const sp = W(" ", i.fontSizePt),
      w = words.map((x) => W(x, i.fontSizePt));
    need(
      w.every((x) => x <= i.measurePt),
      "a word is wider than the line: widen the measure or shrink the font",
    );
    const n = words.length,
      len = (a, b) => w.slice(a, b).reduce((s, x) => s + x, 0) + sp * (b - a - 1),
      bad = (a, b) => {
        const gap = i.measurePt - len(a, b);
        return b === n ? 0 : gap < 0 ? Infinity : (gap / i.measurePt) ** 3 * 1000;
      };
    const greedy = [];
    for (let a = 0; a < n; ) {
      let b = a + 1;
      while (b < n && len(a, b + 1) <= i.measurePt) b++;
      greedy.push([a, b]);
      a = b;
    }
    const best = Array(n + 1).fill(Infinity),
      prev = Array(n + 1).fill(0);
    best[0] = 0;
    for (let b = 1; b <= n; b++)
      for (let a = b - 1; a >= 0; a--) {
        if (len(a, b) > i.measurePt) break;
        const c = best[a] + bad(a, b);
        if (c < best[b]) {
          best[b] = c;
          prev[b] = a;
        }
      }
    const opt = [];
    for (let b = n; b > 0; b = prev[b]) opt.unshift([prev[b], b]);
    const rep = (L) => {
      const rows = L.map(([a, b]) => {
          const fill = len(a, b) / i.measurePt,
            last = b === n,
            extra = b - a > 1 ? (i.measurePt - len(a, b)) / (b - a - 1) : 0;
          return {
            text: words.slice(a, b).join(" "),
            fillPct: round(fill * 100, 1),
            justifiedWordGapChangePct: last ? null : round((extra / sp) * 100, 0),
          };
        }),
        body = L.slice(0, -1).map(([a, b]) => bad(a, b));
      return {
        lines: rows,
        lineCount: L.length,
        totalBadness: round(
          body.reduce((s, x) => s + x, 0),
          1,
        ),
        worstLineFillPct: round(Math.min(...rows.slice(0, -1).map((r) => r.fillPct)), 1),
        maxStretchPct: Math.max(0, ...rows.map((r) => r.justifiedWordGapChangePct ?? 0)),
      };
    };
    const g = rep(greedy),
      o = rep(opt);
    return {
      measurePt: i.measurePt,
      greedy: g,
      optimal: o,
      improvementPct: g.totalBadness ? round((1 - o.totalBadness / g.totalBadness) * 100, 1) : 0,
      sameLineCount: g.lineCount === o.lineCount,
      note: "Optimal breaking looks at the whole paragraph, so it may pull a word down to avoid one very loose line. Glyph widths here are average estimates; real layout uses the font's metrics and hyphenation.",
    };
  },
});
