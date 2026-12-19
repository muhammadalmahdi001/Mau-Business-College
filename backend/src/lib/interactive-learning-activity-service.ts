// A42 SKL001 — interactive learning activities: multiple choice (single and multi-answer with partial credit), matching, ordering and fill-in-the-blank. Auto-graded with explanations, with answer keys never sent to the learner.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { fail, type Actor } from "./a42-kit.js";
import type { Kind } from "./a42-skl-rules.js";
const KS: Kind[] = ["multiple_choice", "matching", "ordering", "fill_blank"];
export const create = (actor: Actor, kind: string, i: Omit<Parameters<typeof author>[2], never>) =>
  KS.includes(kind as Kind)
    ? author(actor, kind as Kind, i)
    : fail(400, `Interactive kinds: ${KS.join(", ")}.`);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  answers: Record<string, unknown>,
  startedAt?: Date,
) => submit(actor, id, answers, startedAt);
export const browse = (actor: Actor, o: { courseId?: string; skill?: string } = {}) =>
  list(actor, { ...o });
