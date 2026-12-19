// A6b (LIB025) — licensed-access rules for the library. Pure (no database imports).
//
// Gap closed: only GET /library and GET /library/:id/view checked the "restricted" licence. The federated search,
// bookmarks, reading lists, semantic search and the AI librarian all returned a restricted resource's fileUrl,
// externalUrl and full-text excerpt to any signed-in user. Every response now passes through redactResource.

export const LIBRARY_STAFF_ROLES = ["LIBRARIAN", "ICT_ADMIN", "SUPER_ADMIN"] as const;

export function isLibraryStaff(role: string | null | undefined): boolean {
  return (LIBRARY_STAFF_ROLES as readonly string[]).includes(role ?? "");
}

/** "all" for staff, otherwise the set of restricted resource ids the user holds a grant for. */
export type RestrictedAccess = "all" | ReadonlySet<string>;

export function accessFor(
  role: string | null | undefined,
  grantedIds: Iterable<string>,
): RestrictedAccess {
  return isLibraryStaff(role) ? "all" : new Set(grantedIds);
}

export function canOpen(
  resource: { id: string; licence?: string | null },
  access: RestrictedAccess,
): boolean {
  if (resource.licence !== "restricted") return true;
  return access === "all" || access.has(resource.id);
}

type Protectable = {
  id: string;
  licence?: string | null;
  fileUrl?: string | null;
  externalUrl?: string | null;
  content?: string | null;
};

/**
 * Keeps the catalogue entry discoverable (title, author, subject, type) but withholds everything that opens or quotes
 * the resource when the reader has no access.
 */
export function redactResource<T extends Protectable>(
  resource: T,
  access: RestrictedAccess,
): T & { accessRestricted: boolean } {
  if (canOpen(resource, access)) return { ...resource, accessRestricted: false };
  return { ...resource, fileUrl: null, externalUrl: null, content: null, accessRestricted: true };
}
