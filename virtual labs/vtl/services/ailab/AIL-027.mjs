import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
const STOP = new Set(
  "the a an of to in on at for and or is are was were be been it its this that with as by from has have had will would can could should may might not no do does did into than then so if but about over under after before".split(
    " ",
  ),
);
export default svc({
  id: "AIL-027",
  lab: "AILAB",
  title: "Hallucination & source-grounding evaluator",
  summary:
    "Splits an AI answer into claims and tests each against approved source passages by content-word coverage and numeric agreement; flags unsupported or contradicted claims and computes groundedness.",
  fields: [
    f("sources", "json", [
      "The Kenya National Examinations Council was established in 1980. It administers KCSE and KCPE examinations. KCSE is taken after four years of secondary education.",
    ]),
    f(
      "answer",
      "area",
      "KNEC was established in 1980. It administers the KCSE examination. KCSE is taken after six years of secondary education. KNEC is headquartered in Mombasa.",
    ),
    f("threshold", "number", 0.6),
  ],
  run(i) {
    const sents = (t) =>
        String(t)
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
      words = (s) =>
        s
          .toLowerCase()
          .match(/[a-z0-9]+/g)
          ?.filter((w) => !STOP.has(w)) || [],
      NW = {
        zero: 0,
        one: 1,
        two: 2,
        three: 3,
        three: 3,
        four: 4,
        five: 5,
        six: 6,
        seven: 7,
        eight: 8,
        nine: 9,
        ten: 10,
        eleven: 11,
        twelve: 12,
      },
      nums = (s) => [
        ...(s.match(/\d+(\.\d+)?/g) || []),
        ...(
          s
            .toLowerCase()
            .match(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g) ||
          []
        ).map((w) => String(NW[w])),
      ],
      src = i.sources.flatMap(sents).map((s) => ({ s, w: new Set(words(s)), n: nums(s) }));
    need(src.length, "no source passages");
    const ABBR = { knec: ["kenya", "national", "examinations", "council"] };
    const claims = sents(i.answer)
      .map((c) => {
        const w = words(c),
          nn = nums(c);
        if (!w.length) return null;
        let best = { cov: 0 };
        for (const s of src) {
          const cov =
            w.filter((x) => s.w.has(x) || (ABBR[x] && ABBR[x].every((y) => s.w.has(y)))).length /
            w.length;
          if (cov > best.cov) best = { cov, s: s.s, n: s.n };
        }
        const bad = nn.filter((x) => !best.n?.includes(x));
        const status =
          best.cov >= i.threshold && !bad.length
            ? "supported"
            : best.cov >= i.threshold && bad.length
              ? "contradicted (numbers disagree)"
              : "unsupported";
        return {
          claim: c,
          status,
          coverage: round(best.cov, 2),
          nearestSource: best.s,
          mismatchedNumbers: bad,
        };
      })
      .filter(Boolean);
    return {
      claims,
      groundednessPct: round(
        (claims.filter((c) => c.status === "supported").length / claims.length) * 100,
        0,
      ),
      unsupported: claims.filter((c) => c.status !== "supported").length,
      guidance:
        "A human reviewer must confirm flagged claims; lexical overlap cannot detect subtle paraphrased contradictions.",
    };
  },
});
