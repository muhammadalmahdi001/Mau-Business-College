// A42 SKL009 — accounting practice. Journal mode: the learner posts double-entry journal entries (each must balance) and the resulting account balances are compared with the expected ones. Trial-balance mode: the learner lists debit and credit balances which must agree and match the expected total and accounts.
import { author, submit, forLearner, list } from "./a42-skl-core.js";
import { balances, entryProblem, type Entry } from "./a42-skl-rules.js";
import { fail, type Actor } from "./a42-kit.js";
export const create = (actor: Actor, i: Parameters<typeof author>[2]) =>
  author(actor, "accounting", i);
export const open = forLearner;
export const answer = (
  actor: Actor,
  id: string,
  a: { entries?: Entry[]; trialBalance?: unknown[] },
  startedAt?: Date,
) => submit(actor, id, a, startedAt, "accounting");
export const browse = (actor: Actor) => list(actor, { kind: "accounting" });
export function checkEntries(entries: Entry[]) {
  if (!Array.isArray(entries) || entries.length > 100) return fail(400, "Send 1 to 100 entries.");
  return {
    entries: entries.map((e, i) => ({ entry: i + 1, problem: entryProblem(e) })),
    balances: balances(entries.filter((e) => !entryProblem(e))),
  };
}
