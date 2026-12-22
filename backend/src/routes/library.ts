import { assertIdentifiersFree, syncMeta } from "../lib/library-policy-core.js"; // A36 LIB
import { announceNewInSubject } from "../lib/library-availability-notification-service.js"; // A36 LIB040
import { Router, type Response } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { federatedLibrarySearch } from "../lib/repositories/federated.js";
import { searchInternalCatalogue } from "../lib/repositories/internal-fulltext.js";
import { hasUserPermission } from "../lib/permissions.js";
import { callAiModel } from "../lib/ai-gateway.js";
import {
  applyFilter,
  buildFacets,
  hasFilter,
  parseCatalogueFilter,
} from "../lib/library-catalogue.js";
import {
  RESOURCE_TYPES,
  cleanMetadata,
  resourceMetadataKeysByType,
} from "../lib/library-metadata.js";
import {
  CITATION_STYLES,
  bibliography,
  cite,
  plain,
  type CitationStyle,
} from "../lib/library-citation.js";
import { parseWindowDays } from "../lib/library-analytics.js";
import {
  LibraryError,
  addBookmark,
  addToReadingList,
  createReadingList,
  deleteReadingList,
  deleteResource,
  grantAccess,
  redactForUser,
  restrictedAccessFor,
  removeFromReadingList,
  renameReadingList,
  requireOpenableResource,
  revokeAccess,
  updateResource,
  usageReport,
} from "../lib/library-db.js";

export { resourceMetadataKeysByType };
export const libraryRouter = Router();

function fail(res: Response, err: unknown) {
  if (err instanceof LibraryError)
    return res.status(err.status).json({ message: err.message, code: err.code });
  throw err;
}

// Repository connector status only, no query — lets ICT admin verify configuration without running a search.
// A6b: each status carries the last result count and response time so a slow or failing source is visible.
libraryRouter.get(
  "/repository-status",
  requireAuth,
  requireRole("LIBRARIAN", "ICT_ADMIN", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    const { statuses } = await federatedLibrarySearch("");
    res.json(statuses);
  },
);

// Federated search: internal catalogue plus any configured external repository, queried in parallel with a timeout each.
// A down or misconfigured repository shows up in `statuses` rather than silently vanishing or faking results.
libraryRouter.get("/federated", requireAuth, async (req: AuthedRequest, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 200) : "";
  const restrictedAccess = await restrictedAccessFor(req.user!);
  const { results, statuses } = await federatedLibrarySearch(q, { restrictedAccess });
  res.json({ results, statuses });
});

// Any signed-in user can search the library. LB038/LIB025 — a "restricted" resource's links and excerpt are withheld
// unless the requester is library/ICT staff or holds an explicit LibraryAccessGrant.
// LIB018 — filters: type, licence, subject, author, isbn, year / yearFrom / yearTo.
libraryRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 200) : "";
  const filter = parseCatalogueFilter(req.query);
  // Fetch a wider set first so filtering does not hide matches.
  const wide = await searchInternalCatalogue(q, hasFilter(filter) ? 400 : 100);
  res.json(await redactForUser(req.user!, applyFilter(wide, filter, 100)));
});

// LIB016/LIB017 — the categories (resource types), licence classes and subjects that actually exist, with counts.
libraryRouter.get("/facets", requireAuth, async (_req: AuthedRequest, res) => {
  const rows = await prisma.libraryResource.findMany({
    select: {
      id: true,
      title: true,
      author: true,
      type: true,
      subject: true,
      licence: true,
      addedAt: true,
      metadata: true,
    },
  });
  res.json(buildFacets(rows));
});

// A28 INT009 — reference list for several resources: alphabetical, de-duplicated, with the in-text form of each.
libraryRouter.post("/bibliography", requireAuth, async (req: AuthedRequest, res) => {
  const style = (
    typeof req.body?.style === "string" ? req.body.style.toLowerCase() : "apa"
  ) as CitationStyle;
  if (!CITATION_STYLES.includes(style))
    return res
      .status(400)
      .json({ message: `Choose a citation style: ${CITATION_STYLES.join(", ")}.` });
  const ids: string[] = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((x: unknown) => typeof x === "string")
    : [];
  if (ids.length === 0 || ids.length > 50)
    return res.status(400).json({ message: "Choose between 1 and 50 library resources." });
  const found = await prisma.libraryResource.findMany({ where: { id: { in: ids } } });
  const safe = await redactForUser(req.user!, found);
  res.json({
    style,
    count: safe.length,
    ...bibliography(
      safe.map((r) => ({ ...r, metadata: (r.metadata as Record<string, unknown> | null) ?? null })),
      style,
    ),
  });
});

// LIB014 — citation for one resource in APA 7, MLA 9 or Harvard (default APA).
libraryRouter.get("/:id/citation", requireAuth, async (req: AuthedRequest, res) => {
  const style = (
    typeof req.query.style === "string" ? req.query.style.toLowerCase() : "apa"
  ) as CitationStyle;
  if (!CITATION_STYLES.includes(style))
    return res
      .status(400)
      .json({ message: `Choose a citation style: ${CITATION_STYLES.join(", ")}.` });
  const resource = await prisma.libraryResource.findUnique({ where: { id: req.params.id } });
  if (!resource) return res.status(404).json({ message: "Resource not found." });
  const [safe] = await redactForUser(req.user!, [resource]); // a restricted resource can be cited, but never leaks its link
  const text = cite(
    { ...safe, metadata: (safe.metadata as Record<string, unknown> | null) ?? null },
    style,
  );
  res.json({ style, citation: text, plain: plain(text) });
});

// LB038 — grant a specific user access to a restricted resource.
const grantAccessSchema = z.object({ userId: z.string().min(1) });

libraryRouter.post(
  "/:resourceId/grant-access",
  requireAuth,
  requireRole("LIBRARIAN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = grantAccessSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide userId." });
    try {
      res
        .status(201)
        .json(await grantAccess(req.user!.id, req.params.resourceId, parsed.data.userId));
    } catch (err) {
      return fail(res, err);
    }
  },
);

libraryRouter.delete(
  "/:resourceId/grant-access/:userId",
  requireAuth,
  requireRole("LIBRARIAN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      await revokeAccess(req.user!.id, req.params.resourceId, req.params.userId);
      res.status(204).send();
    } catch (err) {
      return fail(res, err);
    }
  },
);

// LB039 — usage analytics: logs a real view event (after the restricted-access check, since this returns fileUrl for the inline viewer).
libraryRouter.get("/:id/view", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const resource = await requireOpenableResource(req.user!, req.params.id);
    await prisma.libraryUsageEvent.create({
      data: { resourceId: resource.id, userId: req.user!.id, action: "view" },
    });
    res.json(resource);
  } catch (err) {
    return fail(res, err);
  }
});

// LIB036 — usage report. ?days=30 limits it to a window; with no days it covers all time.
// /analytics/usage keeps its original array shape; /analytics/report adds totals.
libraryRouter.get(
  "/analytics/usage",
  requireAuth,
  requireRole("LIBRARIAN", "ICT_ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    res.json((await usageReport(parseWindowDays(req.query.days))).rows);
  },
);

libraryRouter.get(
  "/analytics/report",
  requireAuth,
  requireRole("LIBRARIAN", "ICT_ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    res.json(await usageReport(parseWindowDays(req.query.days)));
  },
);

// ---------------------------------------------------------------------------
// LB037 — resource recommendations: rule-based subject overlap between a student's programme/unit titles and a
// resource's subject tag — real keyword matching, explicitly not an AI or collaborative-filtering claim.
// ---------------------------------------------------------------------------
libraryRouter.get("/recommendations/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    include: {
      programme: true,
      enrollments: { where: { status: { not: "withdrawn" } }, include: { unit: true } },
    },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  const keywords = [student.programme.name, ...student.enrollments.map((e) => e.unit.title)]
    .flatMap((s) => s.split(/\s+/))
    .filter((w) => w.length > 3)
    .map((w) => w.toLowerCase());
  const uniqueKeywords = [...new Set(keywords)];

  const resources = await prisma.libraryResource.findMany({ where: { subject: { not: null } } });
  const scored = resources
    .map((r) => {
      const subjectWords = (r.subject ?? "").toLowerCase().split(/\s+/);
      const matchCount = uniqueKeywords.filter((k) =>
        subjectWords.some((w) => w.includes(k) || k.includes(w)),
      ).length;
      return { resource: r, matchCount };
    })
    .filter((x) => x.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount)
    .slice(0, 10);

  const safe = await redactForUser(
    req.user!,
    scored.map((x) => x.resource),
  );
  res.json(safe.map((r, i) => ({ ...r, matchCount: scored[i].matchCount })));
});

// LIB010/LIB011 — metadata is validated per type (ISBN checksum, DOI shape, year range, URLs); unknown keys are dropped.
const baseResource = {
  title: z.string().trim().min(1, "A resource needs a title.").max(300),
  author: z.string().max(300).nullish(),
  type: z.enum(RESOURCE_TYPES as [string, ...string[]]),
  subject: z.string().max(200).nullish(),
  fileUrl: z.string().url().nullish().or(z.literal("")),
  externalUrl: z.string().url().nullish().or(z.literal("")),
  licence: z.enum(["open", "licensed", "restricted"]),
  content: z.string().max(100_000).nullish(),
  metadata: z.record(z.string()).nullish(),
};
const resourceSchema = z.object({ ...baseResource, licence: baseResource.licence.default("open") });
const resourcePatchSchema = z.object(baseResource).partial();

const zodMessage = (e: z.ZodError) => e.issues.map((i) => i.message).join(" ");

libraryRouter.post(
  "/",
  requireAuth,
  requireRole("LIBRARIAN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = resourceSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: zodMessage(parsed.error) || "Invalid resource." });
    const { metadata, fileUrl, externalUrl, author, subject, content, ...rest } = parsed.data;
    const cleaned = cleanMetadata(rest.type, metadata);
    if (cleaned.errors.length) return res.status(400).json({ message: cleaned.errors.join(" ") });
    try {
      const md = (cleaned.metadata ?? {}) as Record<string, string>;
      await assertIdentifiersFree({ isbn: md.isbn, doi: md.doi });
    } catch (e) {
      return res
        .status((e as { status?: number }).status ?? 400)
        .json({ message: (e as Error).message });
    } // A36 LIB013
    const resource = await prisma.libraryResource.create({
      data: {
        ...rest,
        author: author?.trim() || null,
        subject: subject?.trim() || null,
        content: content?.trim() || null,
        fileUrl: fileUrl || null,
        externalUrl: externalUrl || null,
        metadata: cleaned.metadata ?? undefined,
      },
    });
    await syncMeta(resource, true);
    await announceNewInSubject(resource).catch(() => undefined); // A36 LIB012/013/029/040
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "LIBRARY_RESOURCE_CREATED",
        entityType: "LibraryResource",
        entityId: resource.id,
      },
    });
    res.status(201).json(resource);
  },
);

libraryRouter.patch(
  "/:id",
  requireAuth,
  requireRole("LIBRARIAN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = resourcePatchSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ message: zodMessage(parsed.error) || "Invalid resource." });
    try {
      res.json(
        await updateResource(
          req.user!.id,
          req.params.id,
          parsed.data as Parameters<typeof updateResource>[2],
        ),
      );
    } catch (err) {
      return fail(res, err);
    }
  },
);

libraryRouter.delete(
  "/:id",
  requireAuth,
  requireRole("LIBRARIAN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      await deleteResource(req.user!.id, req.params.id);
      res.status(204).send();
    } catch (err) {
      return fail(res, err);
    }
  },
);

// ---------------------------------------------------------------------------
// LB003 — semantic search. This catalogue is small and has no vector index,
// so "semantic" here means: send the model the real catalogue metadata
// (title/author/subject/content excerpt) plus the student's natural-language
// query, and ask it to pick genuinely relevant matches by meaning (a query
// for "workplace safety" should surface a resource titled "Occupational
// Hazard Management" even with zero shared keywords) — never inventing a
// resource that isn't in the list handed to it. Without an API key this
// falls back to real full-text search and says so, rather than silently
// pretending to be semantic.
// ---------------------------------------------------------------------------
libraryRouter.get("/semantic-search", requireAuth, async (req: AuthedRequest, res) => {
  // AI005
  if (!(await hasUserPermission(req.user!.id, req.user!.primaryRole ?? req.user!.role, "AI", "SEMANTIC_SEARCH", req))) {
    return res.status(403).json({ message: "AI semantic search is disabled for your role." });
  }
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) return res.status(400).json({ message: "Provide a query." });

  const catalogue = await prisma.libraryResource.findMany({ take: 300 });

  if (catalogue.length === 0) {
    const fallback = await searchInternalCatalogue(q, 20);
    return res.json({
      results: await redactForUser(req.user!, fallback),
      mode: "fulltext_fallback" as const,
      note: "The catalogue is empty.",
    });
  }

  const catalogueList = catalogue
    .map(
      (r) =>
        `${r.id} :: "${r.title}"${r.author ? ` by ${r.author}` : ""} (${r.type}, subject: ${r.subject ?? "unspecified"})`,
    )
    .join("\n");

  const result = await callAiModel({
    feature: "semantic-search",
    userId: req.user!.id,
    role: req.user!.role,
    maxTokens: 400,
    system:
      "You are a catalogue relevance ranker. Given a list of real library resources (id :: title, author, type, subject) and a search query, return ONLY a JSON array of the ids that are genuinely relevant to the query's meaning — including resources that match by concept or synonym, not just shared words. Never invent an id that isn't in the list. Return at most 15 ids, most relevant first. Respond with ONLY the JSON array, nothing else.",
    messages: [{ role: "user", content: `Catalogue:\n${catalogueList}\n\nQuery: ${q}` }],
    screenInput: q,
  });

  if (!result.ok) {
    const fallback = await searchInternalCatalogue(q, 20);
    return res.json({
      results: await redactForUser(req.user!, fallback),
      mode: "fulltext_fallback" as const,
      note:
        result.reason === "no_api_key"
          ? "Semantic search needs ANTHROPIC_API_KEY — showing full-text search results instead."
          : result.reason === "blocked_by_safety"
            ? result.message
            : "Semantic ranking failed — showing full-text search results instead.",
    });
  }

  try {
    const idsRaw = JSON.parse(result.text.replace(/```json|```/g, "").trim());
    const ids: string[] = Array.isArray(idsRaw)
      ? idsRaw.filter((id) => typeof id === "string")
      : [];
    const byId = new Map(catalogue.map((r) => [r.id, r]));
    const ranked = ids
      .map((id) => byId.get(id))
      .filter((r): r is (typeof catalogue)[number] => Boolean(r));
    res.json({ results: await redactForUser(req.user!, ranked), mode: "semantic" as const });
  } catch {
    const fallback = await searchInternalCatalogue(q, 20);
    res.json({
      results: await redactForUser(req.user!, fallback),
      mode: "fulltext_fallback" as const,
      note: "Semantic ranking failed — showing full-text search results instead.",
    });
  }
});

// ---------------------------------------------------------------------------
// LB011/LB012 — inline PDF viewing + real page-anchored annotations. The
// resource itself is still just served from its fileUrl (this platform
// doesn't render or manipulate PDF content), but the frontend now embeds
// it inline instead of only opening a new tab, and a reader can attach a
// genuine note to a page number here.
// ---------------------------------------------------------------------------
const annotationSchema = z.object({
  page: z.number().int().positive().optional(),
  note: z.string().min(1).max(2000),
});

libraryRouter.get("/:id/annotations/mine", requireAuth, async (req: AuthedRequest, res) => {
  const annotations = await prisma.libraryAnnotation.findMany({
    where: { resourceId: req.params.id, userId: req.user!.id },
    orderBy: [{ page: "asc" }, { createdAt: "asc" }],
  });
  res.json(annotations);
});

libraryRouter.post("/:id/annotations", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = annotationSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Provide note text (and optionally a page number)." });
  try {
    await requireOpenableResource(req.user!, req.params.id); // unknown or restricted resources cannot be annotated
    const annotation = await prisma.libraryAnnotation.create({
      data: {
        resourceId: req.params.id,
        userId: req.user!.id,
        page: parsed.data.page,
        note: parsed.data.note,
      },
    });
    res.status(201).json(annotation);
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.delete("/annotations/:id", requireAuth, async (req: AuthedRequest, res) => {
  await prisma.libraryAnnotation.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  res.status(204).send();
});

// LB013/LB015/LIB019 — bookmarks (a "personal library" of saved resources). Unknown or restricted resources are refused;
// saving a new bookmark is recorded as usage; an optional note can be added or changed by saving again.
libraryRouter.post("/bookmarks/:resourceId", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ note: z.string().max(500).optional() }).safeParse(req.body ?? {});
  if (!parsed.success)
    return res.status(400).json({ message: "A note can be at most 500 characters." });
  try {
    const { bookmark, created } = await addBookmark(
      req.user!,
      req.params.resourceId,
      parsed.data.note,
    );
    res.status(created ? 201 : 200).json(bookmark);
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.delete("/bookmarks/:resourceId", requireAuth, async (req: AuthedRequest, res) => {
  await prisma.libraryBookmark.deleteMany({
    where: { userId: req.user!.id, resourceId: req.params.resourceId },
  });
  res.status(204).send();
});

libraryRouter.get("/bookmarks/mine", requireAuth, async (req: AuthedRequest, res) => {
  const bookmarks = await prisma.libraryBookmark.findMany({
    where: { userId: req.user!.id },
    include: { resource: true },
    orderBy: { createdAt: "desc" },
  });
  const safe = await redactForUser(
    req.user!,
    bookmarks.map((b) => b.resource),
  );
  res.json(bookmarks.map((b, i) => ({ ...b, resource: safe[i] })));
});

// LB014/LIB020 — personal reading lists: create, rename, delete, add and remove resources (no duplicates).
libraryRouter.get("/reading-lists/mine", requireAuth, async (req: AuthedRequest, res) => {
  const lists = await prisma.readingList.findMany({
    where: { userId: req.user!.id },
    include: { items: { include: { resource: true }, orderBy: { addedAt: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  const flat = lists.flatMap((l) => l.items.map((i) => i.resource));
  const safe = new Map((await redactForUser(req.user!, flat)).map((r) => [r.id, r]));
  res.json(
    lists.map((l) => ({
      ...l,
      items: l.items.map((i) => ({ ...i, resource: safe.get(i.resourceId) ?? i.resource })),
    })),
  );
});

libraryRouter.post("/reading-lists", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ title: z.string() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Give the list a title." });
  try {
    res.status(201).json(await createReadingList(req.user!.id, parsed.data.title));
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.patch("/reading-lists/:id", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ title: z.string() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Give the list a title." });
  try {
    res.json(await renameReadingList(req.user!.id, req.params.id, parsed.data.title));
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.delete("/reading-lists/:id", requireAuth, async (req: AuthedRequest, res) => {
  try {
    await deleteReadingList(req.user!.id, req.params.id);
    res.status(204).send();
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.post("/reading-lists/:id/items", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ resourceId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Choose a resource." });
  try {
    res.status(201).json(await addToReadingList(req.user!, req.params.id, parsed.data.resourceId));
  } catch (err) {
    return fail(res, err);
  }
});

libraryRouter.delete(
  "/reading-lists/:id/items/:resourceId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    try {
      await removeFromReadingList(req.user!.id, req.params.id, req.params.resourceId);
      res.status(204).send();
    } catch (err) {
      return fail(res, err);
    }
  },
);
