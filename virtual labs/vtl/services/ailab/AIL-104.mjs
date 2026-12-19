import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { words, STOP } from "../../core/lib/text.mjs";
export default svc({
  id: "AIL-104",
  lab: "AILAB",
  title: "Naive Bayes text classifier with Laplace smoothing",
  summary:
    "Trains multinomial Naive Bayes on labelled messages, classifies test messages using log-probabilities, reports accuracy and confusion counts, and lists the most spam-/ham-indicative words by log-odds so the model can be explained.",
  fields: [
    f("train", "json", [
      { text: "win free airtime now claim your prize", label: "spam" },
      { text: "urgent your account suspended verify now", label: "spam" },
      { text: "free loan approved send fee to claim", label: "spam" },
      { text: "congratulations you won claim free prize", label: "spam" },
      { text: "class timetable for network lab is attached", label: "ham" },
      { text: "please submit the assignment before friday", label: "ham" },
      { text: "meeting moved to room two see agenda", label: "ham" },
      { text: "your marks for the practical are uploaded", label: "ham" },
    ]),
    f("test", "json", [
      { text: "claim your free prize now", label: "spam" },
      { text: "the practical timetable is attached", label: "ham" },
      { text: "verify your account to avoid suspension", label: "spam" },
      { text: "submit lab assignment friday", label: "ham" },
    ]),
    f("alpha", "number", 1),
    f("removeStopwords", "number", 1),
  ],
  run(i) {
    need(i.alpha > 0, "alpha must be > 0");
    const tok = (t) => words(t).filter((w) => !i.removeStopwords || !STOP.has(w)),
      classes = [...new Set(i.train.map((d) => d.label))];
    need(classes.length >= 2 && i.train.length >= 4, "need >= 2 classes and >= 4 training docs");
    const V = new Set(),
      cnt = Object.fromEntries(classes.map((c) => [c, {}])),
      tot = Object.fromEntries(classes.map((c) => [c, 0])),
      nd = Object.fromEntries(classes.map((c) => [c, 0]));
    for (const d of i.train) {
      nd[d.label]++;
      for (const w of tok(d.text)) {
        V.add(w);
        cnt[d.label][w] = (cnt[d.label][w] || 0) + 1;
        tot[d.label]++;
      }
    }
    const lp = (c, w) => Math.log(((cnt[c][w] || 0) + i.alpha) / (tot[c] + i.alpha * V.size)),
      score = (text) =>
        Object.fromEntries(
          classes.map((c) => [
            c,
            Math.log(nd[c] / i.train.length) +
              tok(text)
                .filter((w) => V.has(w))
                .reduce((s, w) => s + lp(c, w), 0),
          ]),
        );
    const res = i.test.map((d) => {
        const s = score(d.text),
          mx = Math.max(...Object.values(s)),
          z = Object.values(s).reduce((a, v) => a + Math.exp(v - mx), 0),
          pred = Object.entries(s).sort((a, b) => b[1] - a[1])[0][0];
        return {
          text: d.text,
          actual: d.label,
          predicted: pred,
          confidencePct: round((Math.exp(s[pred] - mx) / z) * 100, 1),
          correct: pred === d.label,
          unknownWords: tok(d.text).filter((w) => !V.has(w)),
        };
      }),
      [A, B] = classes,
      odds = [...V]
        .map((w) => ({ word: w, logOdds: round(lp(A, w) - lp(B, w), 2) }))
        .sort((x, y) => y.logOdds - x.logOdds);
    return {
      classes,
      vocabularySize: V.size,
      priors: Object.fromEntries(classes.map((c) => [c, round(nd[c] / i.train.length, 3)])),
      predictions: res,
      accuracy: i.test.length ? round(res.filter((r) => r.correct).length / res.length, 3) : null,
      strongestIndicators: {
        [A]: odds.slice(0, 6),
        [B]: odds
          .slice(-6)
          .reverse()
          .map((o) => ({ ...o, logOdds: -o.logOdds })),
      },
      caveats: [
        "Words never seen in training are ignored: tiny datasets give unstable results",
        '"Naive" = assumes words are independent given the class; still a strong baseline for spam',
        "Evaluate on data the model has not seen",
      ],
    };
  },
});
