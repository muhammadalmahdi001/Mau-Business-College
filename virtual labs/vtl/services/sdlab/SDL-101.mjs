import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { safeRegex } from "../../core/lib/text.mjs";
// Longest-match-by-rule-order lexer with line/column tracking, error recovery and token statistics.
export default svc({
  id: "SDL-101",
  lab: "SDLAB",
  title: "Lexer builder: token rules, line/column tracking & lexical errors",
  summary:
    "Tokenises source text with learner-defined ordered regex rules (ReDoS-guarded), reports each token with line/column, collects lexical errors with recovery, and flags rule-ordering mistakes (keywords shadowed by identifiers).",
  fields: [
    f("source", "area", 'let total = price * 3 + 12.5;\nif (total >= 100) { print("big"); } @'),
    f("rules", "json", [
      { name: "KEYWORD", pattern: "(let|if|print)\\b" },
      { name: "IDENT", pattern: "[A-Za-z_]\\w*" },
      { name: "NUMBER", pattern: "\\d+(\\.\\d+)?" },
      { name: "STRING", pattern: '"[^"\\n]*"' },
      { name: "OP", pattern: ">=|<=|==|[-+*/=<>]" },
      { name: "PUNCT", pattern: "[(){};,]" },
      { name: "WS", pattern: "\\s+", skip: true },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.rules) && i.rules.length && i.rules.length <= 30, "rules: 1-30 entries");
    need(i.source.length <= 20000, "source limited to 20000 chars");
    const R = i.rules.map((r) => ({ ...r, re: safeRegex(r.pattern, "y") }));
    const toks = [],
      errors = [];
    let pos = 0,
      line = 1,
      col = 1,
      steps = 0;
    while (pos < i.source.length && steps++ < 50000) {
      let hit = null;
      for (const r of R) {
        r.re.lastIndex = pos;
        const m = r.re.exec(i.source);
        if (m && m[0].length > 0) {
          hit = { r, text: m[0] };
          break;
        }
      }
      const adv = (t) => {
        for (const ch of t) {
          if (ch === "\n") {
            line++;
            col = 1;
          } else col++;
        }
        pos += t.length;
      };
      if (!hit) {
        errors.push({
          line,
          col,
          char: i.source[pos],
          message: `Unexpected character ${JSON.stringify(i.source[pos])}`,
        });
        adv(i.source[pos]);
        continue;
      }
      if (!hit.r.skip) toks.push({ type: hit.r.name, text: hit.text, line, col });
      adv(hit.text);
    }
    const warnings = [];
    R.forEach((a, ai) =>
      R.forEach((b, bi) => {
        if (bi > ai && !a.skip)
          for (const w of ["let", "if", "print"]) {
            a.re.lastIndex = 0;
            if (
              b.name === "KEYWORD" &&
              a.name !== "KEYWORD" &&
              a.re.test(w) &&
              a.re.lastIndex === w.length
            )
              warnings.push(
                `Rule ${a.name} precedes KEYWORD and matches "${w}": keywords will be tokenised as ${a.name}. Put KEYWORD first.`,
              );
          }
      }),
    );
    const stats = {};
    toks.forEach((t) => (stats[t.type] = (stats[t.type] || 0) + 1));
    return {
      tokenCount: toks.length,
      tokens: toks.slice(0, 300),
      truncated: toks.length > 300,
      stats,
      errors,
      warnings: [...new Set(warnings)],
      clean: errors.length === 0,
    };
  },
});
