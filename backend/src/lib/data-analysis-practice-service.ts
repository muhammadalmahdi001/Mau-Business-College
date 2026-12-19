// A42 SKL011 — data-analysis practice. A dataset and questions (mean, median, mode, min, max, range, sum, count, standard deviation, percent above a value); the expected answers are computed from the data on the server, so there is no hidden key to leak, and answers are accepted within a stated tolerance.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { stat } from "./a42-skl-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "data_analysis", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  answers: Record<string, number | string>,
  startedAt?: Date,
) => submit(actor, id, answers, startedAt, "data_analysis");
export const browse = (actor: Actor) => list(actor, { kind: "data_analysis" });
export const describe = (dataset: number[]) => {
  if (
    !Array.isArray(dataset) ||
    dataset.length < 3 ||
    dataset.length > 5000 ||
    dataset.some((n) => !Number.isFinite(n))
  )
    return fail(400, "Send 3 to 5000 numbers.");
  return Object.fromEntries(
    ["count", "min", "max", "mean", "median", "mode", "range", "stdev"].map((f) => [
      f,
      Math.round(stat(f, dataset) * 1000) / 1000,
    ]),
  );
};
