// A42 SKL004 — information-evaluation activities. Two lessons (the CRAAP test, spotting misinformation) plus source-evaluation exercises: the learner rates each source on currency, relevance, authority, accuracy and purpose and gives an overall verdict, with an explanation for each miss.
import { lessonsService } from "./a42-skill-lessons.js";
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import type { Actor } from "./a42-kit.js";
export const lessons = lessonsService("information_evaluation");
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "source_evaluation", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  answers: Record<string, unknown>,
  startedAt?: Date,
) => submit(actor, id, answers, startedAt, "source_evaluation");
export const browse = (actor: Actor) => list(actor, { kind: "source_evaluation" });
