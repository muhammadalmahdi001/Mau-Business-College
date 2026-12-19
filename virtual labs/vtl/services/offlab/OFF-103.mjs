import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { levenshtein } from "../../core/lib/text.mjs";
export default svc({
  id: "OFF-103",
  lab: "OFFLAB",
  title: "Typing test scorer: gross/net WPM, accuracy and error classification",
  summary:
    "Scores a typing attempt against the source passage using edit distance: gross WPM (chars/5), net WPM after uncorrected errors, accuracy, and a breakdown of substitutions, omissions and insertions, with a pass/fail against a speed and accuracy standard.",
  fields: [
    f("source", "area", "The quick brown fox jumps over the lazy dog near the river bank."),
    f("typed", "area", "The quik brown fox jumps over the the lazy dog near river bank."),
    f("seconds", "number", 18),
    f("requiredNetWpm", "number", 35),
    f("requiredAccuracyPct", "number", 95),
  ],
  run(i) {
    need(i.source.length > 0 && i.seconds > 0, "source and seconds required");
    const a = i.source,
      b = i.typed,
      n = a.length,
      m = b.length,
      D = Array.from({ length: n + 1 }, (_, x) =>
        Array.from({ length: m + 1 }, (_, y) => (x === 0 ? y : y === 0 ? x : 0)),
      );
    for (let x = 1; x <= n; x++)
      for (let y = 1; y <= m; y++)
        D[x][y] = Math.min(
          D[x - 1][y] + 1,
          D[x][y - 1] + 1,
          D[x - 1][y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1),
        );
    let x = n,
      y = m,
      sub = 0,
      om = 0,
      ins = 0;
    while (x > 0 || y > 0) {
      if (x > 0 && y > 0 && D[x][y] === D[x - 1][y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1)) {
        if (a[x - 1] !== b[y - 1]) sub++;
        x--;
        y--;
      } else if (x > 0 && D[x][y] === D[x - 1][y] + 1) {
        om++;
        x--;
      } else {
        ins++;
        y--;
      }
    }
    const errs = D[n][m],
      min = i.seconds / 60,
      gross = m / 5 / min,
      net = Math.max(0, (m / 5 - errs) / min),
      acc = Math.max(0, ((n - errs) / n) * 100),
      wa = i.source.split(/\s+/),
      wb = i.typed.split(/\s+/),
      wordErrors = levenshtein(wa, wb);
    return {
      grossWpm: round(gross, 1),
      netWpm: round(net, 1),
      accuracyPct: round(acc, 1),
      errors: { total: errs, substitutions: sub, omissions: om, insertions: ins },
      wordLevelEdits: wordErrors,
      result: net >= i.requiredNetWpm && acc >= i.requiredAccuracyPct ? "PASS" : "FAIL",
      reasons: [
        net < i.requiredNetWpm ? `net speed ${round(net, 1)} < ${i.requiredNetWpm} WPM` : null,
        acc < i.requiredAccuracyPct
          ? `accuracy ${round(acc, 1)}% < ${i.requiredAccuracyPct}%`
          : null,
      ].filter(Boolean),
      method: "Standard word = 5 characters; net WPM = (characters/5 - errors) / minutes.",
    };
  },
});
