// A45 AI059 — citation display for source-grounded answers: markers like [2] in an answer are checked against the sources actually retrieved, markers that point at nothing are removed, and the answer comes back with numbered footnotes (title and link) and a notice about any part the sources do not back.
import {
  citationMarkers,
  stripInvalidMarkers,
  footnotes,
  citationNotice,
  type CiteSource,
} from "./a45-aitrust-rules.js";
import { groundingScore } from "./a45-ai-rules.js";
import { fail } from "./a45-ai-kit.js";

export type CitedAnswer = {
  text: string;
  footnotes: string[];
  used: number[];
  removedMarkers: number[];
  notice: string | null;
  supported: number;
  unsupported: number;
};
/** Builds what the learner sees: the answer without invented citations, plus the sources it really cited. */
export function present(answer: string, sources: (CiteSource & { text?: string })[]): CitedAnswer {
  if (answer.length > 40_000) fail(400, "That answer is too long to cite.");
  const stripped = stripInvalidMarkers(answer, sources.length);
  const used = citationMarkers(stripped.text).filter((n) => n >= 1 && n <= sources.length);
  const g = sources.some((s) => s.text)
    ? groundingScore(
        stripped.text,
        sources.map((s) => ({ id: String(s.n), text: s.text ?? "" })),
      )
    : null;
  const unsupported = g ? g.total - g.supported : 0;
  return {
    text: stripped.text,
    footnotes: footnotes(sources, used),
    used,
    removedMarkers: stripped.removed,
    notice: citationNotice(sources.length, used.length, unsupported),
    supported: g?.supported ?? 0,
    unsupported,
  };
}
/** Same, for an HTTP caller that sends the answer and the sources it was given. */
export async function render(
  answer: string,
  sources: { n: number; title: string; url: string; text?: string }[],
) {
  if (sources.length > 20) return fail(400, "At most 20 sources.");
  return present(answer, sources);
}
export const markers = (answer: string) => citationMarkers(answer);
