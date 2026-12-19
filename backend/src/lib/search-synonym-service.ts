// A41 SRCH012 — synonym support. Built-in groups (assignment/homework/coursework, exam/test …) plus groups the institution adds. Editors add, retire and preview groups; `expand` shows what a query becomes.
import { prisma } from "./prisma.js";
import {
  DEFAULT_SYNONYMS,
  expandTokens,
  normalize,
  synonymGroupProblem,
  tokenize,
} from "./a41-srch-rules.js";
import { loadSynonyms } from "./search-engine-kit.js";
import { audit, fail, mustBeRole, type Actor } from "./a41-kit.js";
const EDIT = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "LIBRARIAN",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "QA_OFFICER",
];
export async function list() {
  const rows = await prisma.searchSynonymGroup.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return {
    builtIn: DEFAULT_SYNONYMS,
    custom: rows.map((r) => ({ id: r.id, terms: r.terms, note: r.note, active: r.active })),
  };
}
export async function add(actor: Actor, terms: string[], note?: string) {
  mustBeRole(actor, EDIT);
  const bad = synonymGroupProblem(terms);
  if (bad) return fail(400, bad);
  const n = terms.map(normalize);
  const dup = (
    await prisma.searchSynonymGroup.findMany({ where: { active: true }, take: 500 })
  ).find((g) => (g.terms as string[]).map(normalize).join("|") === [...n].join("|"));
  if (dup) return fail(409, "That group already exists.");
  const row = await prisma.searchSynonymGroup.create({
    data: { terms: n, note: note?.slice(0, 200) ?? null, createdById: actor.id },
  });
  await audit(actor.id, "SEARCH_SYNONYM_ADDED", "SearchSynonymGroup", row.id, { terms: n });
  return row;
}
export async function retire(actor: Actor, id: string) {
  mustBeRole(actor, EDIT);
  const r = await prisma.searchSynonymGroup.updateMany({ where: { id }, data: { active: false } });
  if (!r.count) return fail(404, "Group not found.");
  await audit(actor.id, "SEARCH_SYNONYM_RETIRED", "SearchSynonymGroup", id, {});
  return { retired: true };
}
export async function expand(q: string) {
  const syn = await loadSynonyms(),
    t = tokenize(q),
    m = expandTokens(t, syn);
  return { tokens: t, expansion: [...m].map(([token, alternatives]) => ({ token, alternatives })) };
}
