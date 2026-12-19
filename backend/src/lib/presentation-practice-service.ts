// A42 SKL008 — presentation practice. The learner submits their slides as an outline (title, bullets, notes, images with alt text); it is checked for slide count, a title slide, titles on every slide, bullets per slide and words per bullet, speaker notes, alt text and a closing slide.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "presentation", i);
export const open = forLearner;
export const answer = (actor: Actor, id: string, slides: unknown[], startedAt?: Date) =>
  Array.isArray(slides) && slides.length <= 60
    ? submit(actor, id, { slides }, startedAt, "presentation")
    : fail(400, "Send 1 to 60 slides.");
export const browse = (actor: Actor) => list(actor, { kind: "presentation" });
