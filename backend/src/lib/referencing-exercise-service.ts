// A42 SKL005 — referencing exercises. The learner writes the reference for a given source in APA, Harvard or IEEE; it is marked on authors, year, title, publisher and the exact pattern, with the expected form shown after a miss. A live formatter lets them see the correct pattern for any source.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { format, type Source } from "./a38-lib-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "referencing", i);
export const open = forLearner;
export const answer = (actor: Actor, id: string, reference: string, startedAt?: Date) =>
  submit(actor, id, { reference }, startedAt, "referencing");
export const browse = (actor: Actor) => list(actor, { kind: "referencing" });
export const preview = (style: string, source: Source) => {
  if (!["apa", "harvard", "ieee"].includes(style)) return fail(400, "Styles: apa, harvard, ieee.");
  return { style, reference: format(style as "apa", source) };
};
