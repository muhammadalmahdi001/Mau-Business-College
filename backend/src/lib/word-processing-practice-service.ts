// A42 SKL007 — word-processing practice. The learner submits their document as text with # headings (or a structure exported from their editor); it is checked for heading styles and order, lists, tables, table of contents, length, font, spacing, page numbers, citations and image alt text.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { docModelFromText } from "./a42-skl-rules.js";
import type { Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "word_processing", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  a: { text?: string; model?: Record<string, unknown> },
  startedAt?: Date,
) => submit(actor, id, a, startedAt, "word_processing");
export const browse = (actor: Actor) => list(actor, { kind: "word_processing" });
export const analyse = (text: string) => ({ model: docModelFromText(text.slice(0, 100_000)) });
