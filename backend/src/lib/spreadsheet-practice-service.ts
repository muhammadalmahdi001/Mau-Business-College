// A42 SKL006 — spreadsheet practice. A small sheet with given cells; the learner enters formulas, which are evaluated safely on the server (SUM, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, IF, arithmetic, ranges) and compared with the expected values; some cells must be formulas, not typed numbers.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { evalGrid } from "./a42-skl-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "spreadsheet", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  cells: Record<string, string | number>,
  startedAt?: Date,
) => submit(actor, id, { cells }, startedAt, "spreadsheet");
export const browse = (actor: Actor) => list(actor, { kind: "spreadsheet" });
export function evaluate(cells: Record<string, string | number>) {
  const keys = Object.keys(cells);
  if (keys.length > 400) return fail(413, "At most 400 cells.");
  for (const k of keys)
    if (!/^[A-Z]{1,2}\d{1,3}$/.test(k.toUpperCase()))
      return fail(400, `"${k}" is not a cell reference like B7.`);
  return { values: evalGrid(Object.fromEntries(keys.map((k) => [k.toUpperCase(), cells[k]]))) };
}
