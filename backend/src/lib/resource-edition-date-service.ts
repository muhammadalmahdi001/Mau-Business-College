// A36 LIB012 — edition and publication-date metadata: validated (YYYY, YYYY-MM, YYYY-MM-DD; not absurdly far ahead), written into the resource's own metadata and the indexed copy, with a version entry.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { editionProblem, parsePublicationDate } from "./a36-lib-rules.js";
import { resourceOf, staffOnly, syncMeta, type Actor } from "./library-policy-core.js";
import { snapshotResource } from "./resource-version-service.js";
export async function setEditionAndDate(
  actor: Actor,
  resourceId: string,
  input: { edition?: string | null; publicationDate?: string | null },
  now = new Date(),
) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  const bad = editionProblem(input.edition, input.publicationDate, now);
  if (bad) return fail(400, bad);
  await snapshotResource(actor, r, "Edition / publication date changed");
  const md = { ...((r.metadata ?? {}) as Record<string, string>) };
  if (input.edition !== undefined)
    input.edition ? (md.edition = input.edition.trim()) : delete md.edition;
  if (input.publicationDate !== undefined) {
    if (input.publicationDate) {
      md.publicationDate = input.publicationDate.trim();
      md.year = String(parsePublicationDate(input.publicationDate)!.getUTCFullYear());
    } else delete md.publicationDate;
  }
  const u = await prisma.libraryResource.update({
    where: { id: resourceId },
    data: { metadata: md },
  });
  await syncMeta(u);
  await audit(actor.id, "LIBRARY_EDITION_SET", "LibraryResource", resourceId);
  return {
    id: u.id,
    edition: md.edition ?? null,
    publicationDate: md.publicationDate ?? null,
    year: md.year ?? null,
  };
}
