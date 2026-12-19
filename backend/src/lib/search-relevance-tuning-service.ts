// A41 SRCH016 — relevance tuning. Editors set a weight, title boost and recency window per kind (bounded), and can PREVIEW a query under proposed weights next to the current ranking before saving. Every change is audited and can be reset.
import { prisma } from "./prisma.js";
import {
  DEFAULT_WEIGHT,
  KINDS,
  scoreEntry,
  sortResults,
  tokenize,
  normalize,
  weightProblem,
  type Entry,
  type Weights,
} from "./a41-srch-rules.js";
import { loadSynonyms, loadWeights } from "./search-engine-kit.js";
import { audit, fail, mustBeRole, type Actor } from "./a41-kit.js";
const EDIT = ["SUPER_ADMIN", "ICT_ADMIN", "LIBRARIAN", "QA_OFFICER", "PROGRAMME_COORDINATOR"];
export async function current() {
  const w = await loadWeights();
  return KINDS.map((k) => ({ kind: k, ...(w[k] ?? DEFAULT_WEIGHT), customised: !!w[k] }));
}
export async function set(
  actor: Actor,
  v: { kind: string; weight: number; titleBoost: number; recencyDays: number },
) {
  mustBeRole(actor, EDIT);
  const bad = weightProblem(v);
  if (bad) return fail(400, bad);
  const prev = (await loadWeights())[v.kind] ?? DEFAULT_WEIGHT;
  await prisma.searchRelevanceSetting.upsert({
    where: { kind: v.kind },
    create: { ...v, updatedById: actor.id },
    update: {
      weight: v.weight,
      titleBoost: v.titleBoost,
      recencyDays: v.recencyDays,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "SEARCH_RELEVANCE_SET", "SearchRelevanceSetting", v.kind, {
    from: prev,
    to: v,
  });
  return v;
}
export async function reset(actor: Actor, kind: string) {
  mustBeRole(actor, EDIT);
  const r = await prisma.searchRelevanceSetting.deleteMany({ where: { kind } });
  if (r.count) await audit(actor.id, "SEARCH_RELEVANCE_RESET", "SearchRelevanceSetting", kind, {});
  return { reset: r.count > 0 };
}
export async function preview(actor: Actor, q: string, proposed: Weights) {
  mustBeRole(actor, EDIT);
  for (const [kind, w] of Object.entries(proposed)) {
    const bad = weightProblem({ kind, ...w });
    if (bad) return fail(400, bad);
  }
  const tokens = tokenize(q);
  if (!tokens.length) return fail(400, "Type a query to preview.");
  const [syn, now, cur] = [await loadSynonyms(), new Date(), await loadWeights()];
  const rows = await prisma.searchIndexEntry.findMany({
    where: { OR: tokens.map((t) => ({ title: { contains: t, mode: "insensitive" as const } })) },
    take: 300,
  });
  const run = (w: Weights) =>
    sortResults(
      rows
        .map((r) => scoreEntry(r as unknown as Entry, tokens, syn, w, now, normalize(q)))
        .filter((x): x is NonNullable<typeof x> => !!x),
      "relevance",
    )
      .slice(0, 15)
      .map((s) => ({ kind: s.entry.kind, title: s.entry.title, score: s.score }));
  const before = run(cur),
    after = run({ ...cur, ...proposed });
  return {
    q,
    before,
    after,
    changed: before.map((b) => b.title).join("|") !== after.map((a) => a.title).join("|"),
  };
}
