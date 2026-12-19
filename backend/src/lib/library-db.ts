// A6b (LIB010, LIB011, LIB019, LIB020, LIB025, LIB036) — database side of the library: access checks, bookmarks,
// personal reading lists, resource edit/remove and the usage report. Rules live in the library-*.ts pure files.
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { accessFor, canOpen, redactResource, type RestrictedAccess } from "./library-access.js";
import { aggregateUsage, usageTotals, windowStart } from "./library-analytics.js";
import { cleanMetadata, normaliseEdit, type ResourceEdit } from "./library-metadata.js";
import { applyLibraryPolicies, assertIdentifiersFree, syncMeta } from "./library-policy-core.js"; // A36 LIB013/029/034/035
import { snapshotResource } from "./resource-version-service.js"; // A36 LIB038

export class LibraryError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

/** What restricted resources this user may open: everything for staff, otherwise their grants among the given ids. */
export async function accessForUser(
  user: { id: string; role: string },
  resourceIds: string[],
): Promise<RestrictedAccess> {
  if (accessFor(user.role, []) === "all") return "all";
  if (!resourceIds.length) return new Set<string>();
  const grants = await prisma.libraryAccessGrant.findMany({
    where: { userId: user.id, resourceId: { in: resourceIds } },
    select: { resourceId: true },
  });
  return accessFor(
    user.role,
    grants.map((g) => g.resourceId),
  );
}

/** Staff see everything; others only the restricted resources they hold a grant for (all grants, for searches that don't know the ids up front). */
export async function restrictedAccessFor(user: {
  id: string;
  role: string;
}): Promise<RestrictedAccess> {
  if (accessFor(user.role, []) === "all") return "all";
  const grants = await prisma.libraryAccessGrant.findMany({
    where: { userId: user.id },
    select: { resourceId: true },
  });
  return accessFor(
    user.role,
    grants.map((g) => g.resourceId),
  );
}

export async function requireOpenableResource(
  user: { id: string; role: string },
  resourceId: string,
) {
  const resource = await prisma.libraryResource.findUnique({ where: { id: resourceId } });
  if (!resource) throw new LibraryError("Resource not found.", 404, "NOT_FOUND");
  const access = await accessForUser(user, [resource.id]);
  if (!canOpen(resource, access))
    throw new LibraryError("You don't have access to this restricted resource.", 403, "RESTRICTED");
  return resource;
}

/** Redacts a list of full resources for this reader (bookmarks, reading lists, search hits). */
export async function redactForUser<
  T extends {
    id: string;
    licence?: string | null;
    fileUrl?: string | null;
    externalUrl?: string | null;
    content?: string | null;
  },
>(user: { id: string; role: string }, resources: T[]) {
  const access = await accessForUser(
    user,
    resources.filter((r) => r.licence === "restricted").map((r) => r.id),
  );
  return applyLibraryPolicies(
    user,
    resources.map((r) => redactResource(r, access)),
  ); // A36 approval gate, download policy, licence notice
}

// ----- bookmarks -----------------------------------------------------------

export async function addBookmark(
  user: { id: string; role: string },
  resourceId: string,
  note?: string,
) {
  const resource = await requireOpenableResource(user, resourceId);
  const existing = await prisma.libraryBookmark.findUnique({
    where: { userId_resourceId: { userId: user.id, resourceId } },
  });
  const bookmark = await prisma.libraryBookmark.upsert({
    where: { userId_resourceId: { userId: user.id, resourceId } },
    update: note !== undefined ? { note: note.trim() || null } : {},
    create: { userId: user.id, resourceId, note: note?.trim() || null },
  });
  // LIB036: only a new bookmark counts as usage — re-saving or editing the note is not another bookmark.
  if (!existing)
    await prisma.libraryUsageEvent.create({
      data: { resourceId: resource.id, userId: user.id, action: "bookmark" },
    });
  return { bookmark, created: !existing };
}

// ----- reading lists -------------------------------------------------------

export const MAX_READING_LISTS = 50;
export const MAX_ITEMS_PER_LIST = 200;

export async function ownedList(userId: string, listId: string) {
  // A list that is not yours looks like a missing list (KSEC-007).
  const list = await prisma.readingList.findFirst({ where: { id: listId, userId } });
  if (!list) throw new LibraryError("Reading list not found.", 404, "NOT_FOUND");
  return list;
}

export async function createReadingList(userId: string, title: string) {
  const t = title.trim();
  if (!t) throw new LibraryError("Give the list a title.");
  if (t.length > 120) throw new LibraryError("A list title can be at most 120 characters.");
  if ((await prisma.readingList.count({ where: { userId } })) >= MAX_READING_LISTS)
    throw new LibraryError(`You can keep at most ${MAX_READING_LISTS} reading lists.`, 409);
  const clash = await prisma.readingList.findFirst({
    where: { userId, title: { equals: t, mode: "insensitive" } },
    select: { id: true },
  });
  if (clash)
    throw new LibraryError("You already have a reading list with that title.", 409, "DUPLICATE");
  return prisma.readingList.create({ data: { userId, title: t } });
}

export async function addToReadingList(
  user: { id: string; role: string },
  listId: string,
  resourceId: string,
) {
  const list = await ownedList(user.id, listId);
  await requireOpenableResource(user, resourceId);
  const dup = await prisma.readingListItem.findFirst({
    where: { readingListId: list.id, resourceId },
    select: { id: true },
  });
  if (dup) throw new LibraryError("That resource is already on this list.", 409, "DUPLICATE");
  if (
    (await prisma.readingListItem.count({ where: { readingListId: list.id } })) >=
    MAX_ITEMS_PER_LIST
  )
    throw new LibraryError(`A list can hold at most ${MAX_ITEMS_PER_LIST} resources.`, 409);
  return prisma.readingListItem.create({ data: { readingListId: list.id, resourceId } });
}

export async function removeFromReadingList(userId: string, listId: string, resourceId: string) {
  const list = await ownedList(userId, listId);
  const { count } = await prisma.readingListItem.deleteMany({
    where: { readingListId: list.id, resourceId },
  });
  if (!count) throw new LibraryError("That resource is not on this list.", 404, "NOT_FOUND");
}

export async function deleteReadingList(userId: string, listId: string) {
  const list = await ownedList(userId, listId);
  await prisma.$transaction([
    prisma.readingListItem.deleteMany({ where: { readingListId: list.id } }),
    prisma.readingList.delete({ where: { id: list.id } }),
  ]);
}

export async function renameReadingList(userId: string, listId: string, title: string) {
  const list = await ownedList(userId, listId);
  const t = title.trim();
  if (!t || t.length > 120) throw new LibraryError("A list title must be 1–120 characters.");
  const clash = await prisma.readingList.findFirst({
    where: { userId, id: { not: list.id }, title: { equals: t, mode: "insensitive" } },
    select: { id: true },
  });
  if (clash)
    throw new LibraryError("You already have a reading list with that title.", 409, "DUPLICATE");
  return prisma.readingList.update({ where: { id: list.id }, data: { title: t } });
}

// ----- catalogue management (LIB010 / LIB011) --------------------------------

export async function updateResource(
  actorId: string,
  id: string,
  edit: ResourceEdit & { metadata?: Record<string, string> | null },
) {
  const existing = await prisma.libraryResource.findUnique({ where: { id } });
  if (!existing) throw new LibraryError("Resource not found.", 404, "NOT_FOUND");
  const { metadata, ...rest } = edit;
  const data: Record<string, unknown> = normaliseEdit(rest);
  if (data.title === "") throw new LibraryError("A resource needs a title.");
  if (metadata !== undefined) {
    const { metadata: cleaned, errors } = cleanMetadata(
      (data.type as string | undefined) ?? existing.type,
      metadata,
    );
    if (errors.length) throw new LibraryError(errors.join(" "));
    data.metadata = cleaned ?? Prisma.DbNull;
  } else if (data.type && data.type !== existing.type) {
    // A type change drops metadata keys that don't belong to the new type.
    const { metadata: cleaned } = cleanMetadata(
      data.type as string,
      existing.metadata as Record<string, string> | null,
    );
    data.metadata = cleaned ?? Prisma.DbNull;
  }
  {
    const md = (
      data.metadata && data.metadata !== Prisma.DbNull ? data.metadata : (existing.metadata ?? {})
    ) as Record<string, string>;
    try {
      await assertIdentifiersFree({ isbn: md.isbn, doi: md.doi, handle: md.handle }, id);
    } catch (e) {
      throw new LibraryError((e as Error).message, (e as { status?: number }).status ?? 400);
    }
  } // A36 LIB013
  await snapshotResource({ id: actorId }, existing as never, "Edited"); // A36 LIB038
  const updated = await prisma.libraryResource.update({ where: { id }, data });
  await syncMeta(updated); // A36 LIB012/013
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "LIBRARY_RESOURCE_UPDATED",
      entityType: "LibraryResource",
      entityId: id,
      metadata: { fields: Object.keys(edit) },
    },
  });
  return updated;
}

export async function deleteResource(actorId: string, id: string) {
  const existing = await prisma.libraryResource.findUnique({
    where: { id },
    select: { id: true, title: true },
  });
  if (!existing) throw new LibraryError("Resource not found.", 404, "NOT_FOUND");
  await prisma.$transaction([
    prisma.libraryAnnotation.deleteMany({ where: { resourceId: id } }),
    prisma.libraryBookmark.deleteMany({ where: { resourceId: id } }),
    prisma.readingListItem.deleteMany({ where: { resourceId: id } }),
    prisma.libraryAccessGrant.deleteMany({ where: { resourceId: id } }),
    // usage history is kept for analytics only while the resource exists; the event table has a hard FK to it
    prisma.libraryUsageEvent.deleteMany({ where: { resourceId: id } }),
    prisma.libraryResource.delete({ where: { id } }),
  ]);
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "LIBRARY_RESOURCE_DELETED",
      entityType: "LibraryResource",
      entityId: id,
      metadata: { title: existing.title },
    },
  });
}

export async function grantAccess(actorId: string, resourceId: string, userId: string) {
  const [resource, user] = await Promise.all([
    prisma.libraryResource.findUnique({
      where: { id: resourceId },
      select: { id: true, licence: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true } }),
  ]);
  if (!resource) throw new LibraryError("Resource not found.", 404, "NOT_FOUND");
  if (!user) throw new LibraryError("User not found.", 404, "NOT_FOUND");
  if (resource.licence !== "restricted")
    throw new LibraryError(
      "Only restricted resources need an access grant.",
      409,
      "NOT_RESTRICTED",
    );
  const dup = await prisma.libraryAccessGrant.findUnique({
    where: { userId_resourceId: { userId, resourceId } },
  });
  if (dup) throw new LibraryError("Access was already granted to this user.", 409, "DUPLICATE");
  const grant = await prisma.libraryAccessGrant.create({
    data: { userId, resourceId, grantedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "LIBRARY_ACCESS_GRANTED",
      entityType: "LibraryResource",
      entityId: resourceId,
      metadata: { granteeId: userId },
    },
  });
  return grant;
}

export async function revokeAccess(actorId: string, resourceId: string, userId: string) {
  const { count } = await prisma.libraryAccessGrant.deleteMany({ where: { resourceId, userId } });
  if (!count) throw new LibraryError("That user has no grant for this resource.", 404, "NOT_FOUND");
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "LIBRARY_ACCESS_REVOKED",
      entityType: "LibraryResource",
      entityId: resourceId,
      metadata: { granteeId: userId },
    },
  });
}

// ----- usage report (LIB036) -------------------------------------------------

export async function usageReport(days: number | null) {
  const since = windowStart(days);
  const where = since ? { occurredAt: { gte: since } } : {};
  const [groups, readers, catalogueSize] = await Promise.all([
    prisma.libraryUsageEvent.groupBy({
      by: ["resourceId", "action"],
      where,
      _count: { _all: true },
    }),
    prisma.libraryUsageEvent.findMany({ where, distinct: ["userId"], select: { userId: true } }),
    prisma.libraryResource.count(),
  ]);
  const resources = await prisma.libraryResource.findMany({
    where: { id: { in: [...new Set(groups.map((g) => g.resourceId))] } },
    select: { id: true, title: true },
  });
  const rows = aggregateUsage(groups, new Map(resources.map((r) => [r.id, r.title])));
  return { windowDays: days, rows, totals: usageTotals(rows, catalogueSize, readers.length) };
}
