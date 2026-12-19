// A41 SRCH015 — keeps the index current. `reconcileKind` compares one kind's live rows with the index (new, changed text, removed) and applies only the differences; `touch` refreshes or removes a single item (called when a lesson, assignment or glossary term is saved); the sweep runs `reconcile` on a timer.
import { prisma } from "./prisma.js";
import { collect, INDEX_KINDS, type Kind, type Row } from "./search-indexing-service.js";
import { audit, chunk, mustBeRole, type Actor } from "./a41-kit.js";
const same = (
  a: Row,
  b: { title: string; body: string; keywords: string; visibility: string; courseId: string | null },
) =>
  a.title === b.title &&
  a.body === b.body &&
  a.keywords === b.keywords &&
  a.visibility === b.visibility &&
  a.courseId === b.courseId;
export async function reconcileKind(kind: Kind) {
  const live = await collect[kind](),
    have = new Map(
      (await prisma.searchIndexEntry.findMany({ where: { kind }, take: 100000 })).map((e) => [
        e.refId,
        e,
      ]),
    ),
    liveIds = new Set(live.map((r) => r.refId));
  const toWrite = live.filter((r) => {
      const h = have.get(r.refId);
      return !h || !same(r, h);
    }),
    toRemove = [...have.values()].filter((h) => !liveIds.has(h.refId));
  let added = 0,
    changed = 0;
  for (const part of chunk(toWrite, 100))
    await prisma.$transaction(
      part.map((r) => {
        have.has(r.refId) ? changed++ : added++;
        return prisma.searchIndexEntry.upsert({
          where: { kind_refId: { kind: r.kind, refId: r.refId } },
          create: { ...r, updatedAt: new Date() },
          update: {
            courseId: r.courseId,
            title: r.title,
            body: r.body,
            keywords: r.keywords,
            visibility: r.visibility,
            updatedAt: new Date(),
          },
        });
      }),
    );
  let removed = 0;
  for (const part of chunk(
    toRemove.map((t) => t.id),
    500,
  ))
    removed += (await prisma.searchIndexEntry.deleteMany({ where: { id: { in: part } } })).count;
  return { kind, added, changed, removed };
}
export async function reconcile(actor: Actor | null, kinds: Kind[] = INDEX_KINDS) {
  if (actor) mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"]);
  const started = Date.now(),
    res: Awaited<ReturnType<typeof reconcileKind>>[] = [];
  let error: string | null = null;
  try {
    for (const k of kinds) res.push(await reconcileKind(k));
  } catch (e) {
    error = (e as Error).message.slice(0, 300);
  }
  const sum = (f: "added" | "changed" | "removed") => res.reduce((n, r) => n + r[f], 0);
  const run = await prisma.searchIndexRun.create({
    data: {
      mode: "incremental",
      indexed: sum("added") + sum("changed"),
      removed: sum("removed"),
      durationMs: Date.now() - started,
      error,
    },
  });
  if (actor) await audit(actor.id, "SEARCH_INDEX_RECONCILED", "SearchIndexRun", run.id, { res });
  return { runId: run.id, changes: res, error };
}
/** Refresh or drop one item right after it is saved or deleted. */
export async function touch(kind: Kind, refId: string) {
  const rows = await collect[kind](),
    row = rows.find((r) => r.refId === refId);
  if (!row) {
    const d = await prisma.searchIndexEntry.deleteMany({ where: { kind, refId } });
    return { action: "removed", count: d.count };
  }
  await prisma.searchIndexEntry.upsert({
    where: { kind_refId: { kind, refId } },
    create: { ...row, updatedAt: new Date() },
    update: {
      courseId: row.courseId,
      title: row.title,
      body: row.body,
      keywords: row.keywords,
      visibility: row.visibility,
      updatedAt: new Date(),
    },
  });
  return { action: "upserted", count: 1 };
}
export async function staleCount() {
  const live = await Promise.all(
    INDEX_KINDS.map(async (k) => ({ k, n: (await collect[k]()).length })),
  );
  const idx = await prisma.searchIndexEntry.groupBy({ by: ["kind"], _count: { _all: true } });
  const m = new Map(idx.map((i) => [i.kind, i._count._all]));
  return live.map(({ k, n }) => ({
    kind: k,
    live: n,
    indexed: m.get(k) ?? 0,
    drift: Math.abs(n - (m.get(k) ?? 0)),
  }));
}
