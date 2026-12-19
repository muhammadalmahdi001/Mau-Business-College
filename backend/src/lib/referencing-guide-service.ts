// A38 LIB033 — referencing and plagiarism-awareness resources. A working citation builder (APA 7, Harvard, IEEE) turns the fields of a book, journal article or web page into a reference-list entry and
// an in-text citation; a similarity-score helper explains what a plagiarism-checker percentage means and what to do; the written guides (kind "referencing") are served from the library guides.
import { fail } from "./a35-kit.js";
import {
  STYLES,
  citeProblem,
  format,
  inText,
  similarityBand,
  type Source,
} from "./a38-lib-rules.js";
import { list as listGuides } from "./research-skills-service.js";
export function cite(style: string, s: Source, n = 1) {
  if (!STYLES.includes(style)) return fail(400, `Styles: ${STYLES.join(", ")}.`);
  const bad = citeProblem(s);
  if (bad) return fail(400, bad);
  const st = style as "apa" | "harvard" | "ieee";
  return { style, reference: format(st, s), inText: inText(st, s, n) };
}
export function bibliography(style: string, sources: Source[]) {
  if (!STYLES.includes(style)) return fail(400, `Styles: ${STYLES.join(", ")}.`);
  if (!sources.length || sources.length > 100) return fail(400, "Give 1 to 100 sources.");
  for (const [i, s] of sources.entries()) {
    const bad = citeProblem(s);
    if (bad) return fail(400, `Source ${i + 1}: ${bad}`);
  }
  const st = style as "apa" | "harvard" | "ieee",
    rows = sources.map((s, i) => ({ s, i }));
  if (st !== "ieee") rows.sort((a, b) => a.s.authors[0].localeCompare(b.s.authors[0]));
  return {
    style,
    entries: rows.map(({ s, i }) => (st === "ieee" ? `[${i + 1}] ` : "") + format(st, s)),
  };
}
export const explainSimilarity = (pct: number) =>
  !Number.isFinite(pct) || pct < 0 || pct > 100
    ? fail(400, "A similarity score is 0 to 100.")
    : {
        percent: pct,
        ...similarityBand(pct),
        reminder:
          "A score is a prompt to check your citations, not a verdict. Quoted and referenced text is expected to match.",
      };
export const guides = () => listGuides("referencing");
export const awareness = () => ({
  whatIsPlagiarism: [
    "Copying words or ideas without saying where they came from",
    "Paraphrasing too closely without a citation",
    "Submitting work done by someone else, or submitting your own earlier work again without permission",
  ],
  howToAvoid: [
    "Note the source as you take notes",
    "Put quotations in quotation marks and cite them",
    "Paraphrase in your own words, then still cite",
    "Use the citation builder for every source in your reference list",
  ],
  consequences:
    "Academic misconduct is handled under the college's integrity policy; first cases are usually a resubmission with a warning.",
});
