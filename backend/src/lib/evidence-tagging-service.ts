// A41 PORT006 — evidence tagging. A learner tags their own portfolio items (max 8 tags per item, normalised to lower-case words); tags are searchable across the learner's portfolio and a tag cloud shows what they use most.
import { prisma } from "./prisma.js";
import { normTag, tagProblem } from "./a41-port-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { ownItem, studentOfUser } from "./portfolio-kit.js";
export async function add(actor: Actor, itemId: string, tags: string[]) {
  await ownItem(actor, itemId);
  const have = (
      await prisma.portfolioTag.findMany({ where: { itemId }, select: { tag: true } })
    ).map((t) => t.tag),
    bad = tagProblem(tags, have);
  if (bad) return fail(400, bad);
  for (const t of new Set(tags.map(normTag).filter(Boolean)))
    await prisma.portfolioTag.upsert({
      where: { itemId_tag: { itemId, tag: t } },
      create: { itemId, tag: t, createdById: actor.id },
      update: {},
    });
  return forItem(actor, itemId);
}
export async function remove(actor: Actor, itemId: string, tag: string) {
  await ownItem(actor, itemId);
  await prisma.portfolioTag.deleteMany({ where: { itemId, tag: normTag(tag) } });
  return forItem(actor, itemId);
}
export async function forItem(actor: Actor, itemId: string) {
  await ownItem(actor, itemId);
  return (await prisma.portfolioTag.findMany({ where: { itemId }, orderBy: { tag: "asc" } })).map(
    (t) => t.tag,
  );
}
export async function findByTag(actor: Actor, tag: string) {
  const st = await studentOfUser(actor.id),
    mine = await prisma.portfolioItem.findMany({
      where: { studentId: st.id },
      select: { id: true, title: true, category: true, reviewStatus: true },
      take: 300,
    });
  const hit = new Set(
    (
      await prisma.portfolioTag.findMany({
        where: { tag: normTag(tag), itemId: { in: mine.map((i) => i.id) } },
        select: { itemId: true },
      })
    ).map((t) => t.itemId),
  );
  return mine.filter((i) => hit.has(i.id));
}
export async function cloud(actor: Actor) {
  const st = await studentOfUser(actor.id),
    ids = (
      await prisma.portfolioItem.findMany({
        where: { studentId: st.id },
        select: { id: true },
        take: 300,
      })
    ).map((i) => i.id),
    g = await prisma.portfolioTag.groupBy({
      by: ["tag"],
      where: { itemId: { in: ids } },
      _count: { _all: true },
      orderBy: { _count: { tag: "desc" } },
      take: 40,
    });
  return g.map((x) => ({ tag: x.tag, items: x._count._all }));
}
