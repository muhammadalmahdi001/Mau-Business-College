import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const syl = (w) => {
  w = w.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
};
export default svc({
  id: "OFF-203",
  lab: "OFFLAB",
  title:
    "Readability analyser: Flesch, Flesch-Kincaid, Gunning Fog & SMOG with long-sentence and jargon flags",
  summary:
    "Counts sentences, words and syllables and computes Flesch Reading Ease, Flesch-Kincaid grade, Gunning Fog and SMOG, reports average sentence length and the share of long and complex words, lists the longest sentences to rewrite and states the audience level the text suits, with targets for notices, student guides and reports.",
  fields: [
    f(
      "text",
      "area",
      "The institution hereby notifies all students that, notwithstanding any prior communication, the examination timetable has been modified in order to accommodate the unforeseen unavailability of the invigilation personnel. Students must collect their new cards from the registry. Bring your ID.",
    ),
    f("targetGrade", "number", 9),
  ],
  run(i) {
    const t = i.text.replace(/\s+/g, " ").trim();
    need(t.length >= 40, "at least 40 characters of text");
    const sents = t.split(/(?<=[.!?])\s+(?=[A-Z"'(])/).filter(Boolean),
      words = t.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    need(words.length >= 10 && sents.length >= 1, "need at least 10 words");
    const sy = words.map(syl),
      S = sy.reduce((a, b) => a + b, 0),
      W = words.length,
      N = sents.length,
      cx = sy.filter((s) => s >= 3).length,
      fre = 206.835 - 1.015 * (W / N) - 84.6 * (S / W),
      fk = 0.39 * (W / N) - -11.8 * (S / W) - 15.59 - 2 * 0,
      fog = 0.4 * (W / N + 100 * (cx / W)),
      smog = N >= 3 ? 1.043 * Math.sqrt(cx * (30 / N)) + 3.1291 : null,
      band =
        fre >= 90
          ? "very easy (age 11)"
          : fre >= 70
            ? "easy"
            : fre >= 60
              ? "plain English (13-15 years)"
              : fre >= 50
                ? "fairly difficult (senior secondary)"
                : fre >= 30
                  ? "difficult (college)"
                  : "very difficult (graduate)",
      long = sents
        .map((s) => ({ s, w: (s.match(/[A-Za-z][A-Za-z'’-]*/g) || []).length }))
        .sort((a, b) => b.w - a.w)
        .slice(0, 3)
        .filter((x) => x.w > 20),
      jargon = [
        "hereby",
        "notwithstanding",
        "in order to",
        "pursuant",
        "aforementioned",
        "utilise",
        "commence",
        "ascertain",
        "prior to",
        "whereas",
      ].filter((j) => t.toLowerCase().includes(j));
    const grade = 0.39 * (W / N) + 11.8 * (S / W) - 15.59;
    return {
      sentences: N,
      words: W,
      syllables: S,
      avgWordsPerSentence: round(W / N, 1),
      avgSyllablesPerWord: round(S / W, 2),
      complexWordsPct: round((cx / W) * 100, 1),
      fleschReadingEase: round(fre, 1),
      readingBand: band,
      fleschKincaidGrade: round(grade, 1),
      gunningFog: round(fog, 1),
      smog: smog === null ? "needs >= 3 sentences" : round(smog, 1),
      meetsTargetGrade: grade <= i.targetGrade,
      longSentencesToSplit: long.map((x) => ({ words: x.w, sentence: x.s.slice(0, 160) })),
      jargonToReplace: jargon.map((j) => ({
        [j]: {
          hereby: "delete",
          notwithstanding: "despite",
          "in order to": "to",
          pursuant: "under",
          aforementioned: "this",
          utilise: "use",
          commence: "start",
          ascertain: "find out",
          "prior to": "before",
          whereas: "but",
        }[j],
      })),
      tip: "Notices to students should aim for grade 8-9: one idea per sentence under 20 words, active voice, everyday words. Syllable counting is heuristic, so treat scores as a guide of about +-1 grade.",
    };
  },
});
