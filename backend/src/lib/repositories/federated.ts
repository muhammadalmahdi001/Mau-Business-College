import { searchInternalCatalogue } from "./internal-fulltext.js";
import { searchOaiPmh } from "./oai-pmh.js";
import { searchDspace } from "./dspace.js";
import { searchIslandora } from "./islandora.js";
import { searchDoaj } from "./doaj.js";
import { searchCrossref } from "./crossref.js";
import { searchArxiv } from "./arxiv.js";
import { searchCore } from "./core.js";
import { searchInternetArchive } from "./internet-archive.js";
import { runConnectors, dedupeResults, type ConnectorSpec } from "./run-connectors.js";
import { canOpen, type RestrictedAccess } from "../library-access.js";

export type FederatedSource =
  | "internal"
  | "dspace"
  | "eprints"
  | "islandora"
  | "greenstone"
  | "doaj"
  | "crossref"
  | "arxiv"
  | "core"
  | "internet_archive";

export type FederatedResult = {
  source: FederatedSource;
  id?: string; // only present for internal-catalogue results (bookmarkable)
  title: string;
  author?: string;
  url?: string;
  // Real abstract/summary text as returned by the source API itself (DOAJ,
  // Crossref, arXiv, CORE, and Internet Archive all return one). Used by
  // LB020's literature summarizer, which is only ever grounded in text
  // actually retrieved here — never the resource's full body, which this
  // platform does not fetch or store.
  abstract?: string;
  // Internal-catalogue only (LB005–010): the resource's own type and any
  // type-scoped fields a librarian recorded for it.
  resourceType?: string;
  metadata?: Record<string, unknown>;
  raw?: unknown;
};

export type RepositoryStatus = {
  source: FederatedSource;
  configured: boolean;
  ok: boolean | null; // null = not checked (not configured, or a no-key source skipped on an empty status ping)
  error?: string;
  count?: number; // results returned by this source on the last search
  ms?: number; // how long it took
};

// Institution-configured repositories (DSpace/EPrints/Islandora/Greenstone)
// stay opt-in via their own env var, unchanged from Batch 53. Batch 54 adds
// five real, publicly documented digital-library/scholarly APIs that need
// no institutional deployment of their own — four are free with no key at
// all (DOAJ, Crossref, arXiv, Internet Archive); CORE is free but requires
// a personal API key from https://core.ac.uk/services/api, set as
// CORE_API_KEY. Any of the five can be turned off per-institution with its
// own LIBRARY_DISABLE_* flag if a college wants a narrower default search.
// Every source is wrapped independently, same as Batch 53: one failing or
// rate-limited connector never breaks the others or the internal catalogue.
export type FederatedOptions = {
  /** Which restricted internal resources the caller may see. Default: none, so unknown callers (e.g. the AI librarian) never receive restricted links or excerpts. */
  restrictedAccess?: RestrictedAccess;
  timeoutMs?: number;
};

type Hit = Omit<FederatedResult, "source">;

export async function federatedLibrarySearch(
  query: string,
  opts: FederatedOptions = {},
): Promise<{
  results: FederatedResult[];
  statuses: RepositoryStatus[];
}> {
  const access: RestrictedAccess = opts.restrictedAccess ?? new Set<string>();

  // Internal catalogue — always searched. LB003/LB004: real Postgres full-text search (title/author/subject/content).
  // A6b (LIB025): restricted resources stay listed but without their link or excerpt unless the caller holds access.
  const internal = await searchInternalCatalogue(query, 20);
  const internalResults: FederatedResult[] = internal.map((r) => {
    const open = canOpen(r, access);
    return {
      source: "internal" as const,
      id: r.id,
      title: r.title,
      author: r.author ?? undefined,
      url: open ? (r.externalUrl ?? undefined) : undefined,
      resourceType: r.type,
      metadata: (r.metadata as Record<string, unknown> | null) ?? undefined,
      abstract: open && r.content ? r.content.slice(0, 400) : undefined,
    };
  });

  const env = process.env;
  const specs: ConnectorSpec<Exclude<FederatedSource, "internal">, Hit>[] = [
    {
      source: "dspace",
      configured: Boolean(env.DSPACE_BASE_URL),
      run: async () =>
        (await searchDspace(env.DSPACE_BASE_URL!, query)).map((i) => ({
          title: i.title,
          url: i.url,
        })),
    },
    {
      source: "eprints",
      configured: Boolean(env.EPRINTS_OAI_URL),
      run: async () =>
        (await searchOaiPmh(env.EPRINTS_OAI_URL!, query)).map((i) => ({
          title: i.title,
          author: i.creator,
          url: i.url,
        })),
    },
    {
      source: "islandora",
      configured: Boolean(env.ISLANDORA_BASE_URL),
      run: async () =>
        (await searchIslandora(env.ISLANDORA_BASE_URL!, query)).map((i) => ({
          title: i.title,
          url: i.url,
        })),
    },
    {
      source: "greenstone",
      configured: Boolean(env.GREENSTONE_OAI_URL),
      run: async () =>
        (await searchOaiPmh(env.GREENSTONE_OAI_URL!, query)).map((i) => ({
          title: i.title,
          author: i.creator,
          url: i.url,
        })),
    },
    // Batch 54: free digital-library / scholarly-metadata connectors; each can be switched off with its own LIBRARY_DISABLE_* flag.
    {
      source: "doaj",
      configured: env.LIBRARY_DISABLE_DOAJ !== "true",
      needsQuery: true,
      run: async () =>
        (await searchDoaj(query)).map((i) => ({
          title: i.title,
          author: i.author,
          abstract: i.abstract,
          url: i.url,
        })),
    },
    {
      source: "crossref",
      configured: env.LIBRARY_DISABLE_CROSSREF !== "true",
      needsQuery: true,
      run: async () =>
        (await searchCrossref(query)).map((i) => ({
          title: i.title,
          author: i.author,
          abstract: i.abstract,
          url: i.url,
        })),
    },
    {
      source: "arxiv",
      configured: env.LIBRARY_DISABLE_ARXIV !== "true",
      needsQuery: true,
      run: async () =>
        (await searchArxiv(query)).map((i) => ({
          title: i.title,
          author: i.author,
          abstract: i.summary,
          url: i.url,
        })),
    },
    {
      source: "core",
      configured: Boolean(env.CORE_API_KEY),
      needsQuery: true,
      run: async () =>
        (await searchCore(env.CORE_API_KEY!, query)).map((i) => ({
          title: i.title,
          author: i.author,
          abstract: i.abstract,
          url: i.url,
        })),
    },
    {
      source: "internet_archive",
      configured: env.LIBRARY_DISABLE_INTERNET_ARCHIVE !== "true",
      needsQuery: true,
      run: async () =>
        (await searchInternetArchive(query)).map((i) => ({
          title: i.title,
          author: i.author,
          abstract: i.description,
          url: i.url,
        })),
    },
  ];

  // Every source is queried in parallel and independently: one failing, slow or rate-limited connector never breaks the others.
  const external = await runConnectors(specs, query, opts.timeoutMs);
  return {
    results: [...internalResults, ...dedupeResults(external.results as FederatedResult[])],
    statuses: external.statuses,
  };
}
