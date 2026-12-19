// A41 WEL014 — the student support resource catalogue: every published resource of every kind in one searchable list, with filters by kind and tag, "most helpful" ranking from the learner's thumbs, and a per-resource helpful rate for staff. Support services are listed here too (counselling, health unit, financial aid).
import { prisma } from "./prisma.js";
import { RESOURCE_KINDS, rankForStudent } from "./a41-wel-rules.js";
import { audiencesFor, view, openCategories } from "./wellbeing-resource-kit.js";
import { mustBeRole, pct, type Actor } from "./a41-kit.js";
export const kinds = () => RESOURCE_KINDS;
export async function catalogue(actor: Actor, o: { kind?: string; tag?: string; q?: string }) {
  const rows = await prisma.wellbeingResource.findMany({
    where: {
      published: true,
      audience: { in: audiencesFor(actor.role) },
      ...(o.kind ? { kind: o.kind } : {}),
      ...(o.q
        ? {
            OR: [
              { title: { contains: o.q, mode: "insensitive" } },
              { summary: { contains: o.q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    take: 300,
  });
  const filtered = o.tag
    ? rows.filter((r) => ((r.tags as string[]) ?? []).includes(o.tag!.toLowerCase()))
    : rows;
  const votes = await prisma.wellbeingResourceView.groupBy({
    by: ["resourceId", "helpful"],
    where: { resourceId: { in: filtered.map((r) => r.id) }, helpful: { not: null } },
    _count: { _all: true },
  });
  const help = new Map<string, { up: number; down: number }>();
  for (const v of votes) {
    const e = help.get(v.resourceId) ?? { up: 0, down: 0 };
    v.helpful ? (e.up += v._count._all) : (e.down += v._count._all);
    help.set(v.resourceId, e);
  }
  const ranked = rankForStudent(
    filtered,
    actor.role === "STUDENT" ? await openCategories(actor.id) : [],
  );
  return {
    total: ranked.length,
    items: ranked.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      summary: r.summary,
      url: r.url,
      hasBody: !!r.body,
      tags: r.tags,
      recommended: r.recommended,
      helpfulPct: pct(
        help.get(r.id)?.up ?? 0,
        (help.get(r.id)?.up ?? 0) + (help.get(r.id)?.down ?? 0),
      ),
    })),
  };
}
export async function open(actor: Actor, id: string) {
  const r = await prisma.wellbeingResource.findFirst({
    where: { id, published: true, audience: { in: audiencesFor(actor.role) } },
  });
  if (!r) return null;
  await view(actor.id, id);
  return r;
}
export const rate = (actor: Actor, id: string, helpful: boolean) => view(actor.id, id, helpful);
export async function usage(actor: Actor) {
  mustBeRole(actor, [
    "COUNSELLOR",
    "SUPER_ADMIN",
    "PRINCIPAL",
    "QA_OFFICER",
    "PROGRAMME_COORDINATOR",
  ]);
  const g = await prisma.wellbeingResourceView.groupBy({
    by: ["resourceId"],
    _count: { _all: true },
    orderBy: { _count: { resourceId: "desc" } },
    take: 20,
  });
  const rs = new Map(
    (
      await prisma.wellbeingResource.findMany({
        where: { id: { in: g.map((x) => x.resourceId) } },
        select: { id: true, title: true, kind: true },
      })
    ).map((r) => [r.id, r]),
  );
  return g.map((x) => ({
    resourceId: x.resourceId,
    title: rs.get(x.resourceId)?.title,
    kind: rs.get(x.resourceId)?.kind,
    views: x._count._all,
  }));
}
