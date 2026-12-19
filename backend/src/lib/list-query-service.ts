// A38 LMS032 — configurable pagination, filtering, sorting and search. `parse()` turns ?page ?size ?sort ?q into safe values using the institution's page-size policies (LMS027) and a per-list
// whitelist of sortable fields; `meta()` builds the paging block; people can save and reuse filter/sort views per screen. Used by the new registry lists and available to every list route.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { listQuery } from "./a38-lms-rules.js";
import { policy } from "./learning-policy-service.js";
export async function parse(
  q: Record<string, string | undefined>,
  sortable: string[],
  defaultSort = "-createdAt",
) {
  const [maxPage, defaultPage] = await Promise.all([
    policy<number>("list.maxPageSize"),
    policy<number>("list.defaultPageSize"),
  ]);
  return listQuery(q, { sortable, defaultSort, maxPage, defaultPage });
}
export const meta = (total: number, p: { page: number; size: number }) => ({
  total,
  page: p.page,
  size: p.size,
  pages: Math.max(1, Math.ceil(total / p.size)),
  hasNext: p.page * p.size < total,
});
export async function defaults() {
  const [max, def] = await Promise.all([
    policy<number>("list.maxPageSize"),
    policy<number>("list.defaultPageSize"),
  ]);
  return {
    defaultPageSize: def,
    maxPageSize: max,
    sizes: [10, 25, 50, 100, 200].filter((n) => n <= max),
  };
}
export async function saveView(
  userId: string,
  scope: string,
  name: string,
  query: Record<string, unknown>,
) {
  if (!/^[a-z0-9._-]{2,50}$/.test(scope))
    return fail(400, "Scope is the list's code, e.g. students.list.");
  if (name.trim().length < 2 || name.length > 60)
    return fail(400, "Name the view (2-60 characters).");
  if (JSON.stringify(query).length > 2000) return fail(400, "That view is too large.");
  if ((await prisma.savedListView.count({ where: { userId } })) >= 50)
    return fail(409, "You can keep 50 saved views.");
  return prisma.savedListView.upsert({
    where: { userId_scope_name: { userId, scope, name: name.trim() } },
    create: { userId, scope, name: name.trim(), query: query as never },
    update: { query: query as never },
  });
}
export const myViews = (userId: string, scope?: string) =>
  prisma.savedListView.findMany({
    where: { userId, ...(scope ? { scope } : {}) },
    orderBy: { name: "asc" },
    take: 50,
  });
export async function removeView(userId: string, id: string) {
  const r = await prisma.savedListView.deleteMany({ where: { id, userId } });
  return r.count ? { removed: id } : fail(404, "No such saved view.");
}
