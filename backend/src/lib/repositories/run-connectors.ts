// A6b (LIB004, LIB006, LIB007, LIB009, LIB041, LIB043) — runs the federated-search connectors in parallel, each with its
// own timeout, and reports each one's outcome. Pure orchestration: connectors are passed in, so it is unit-testable.
//
// Gaps closed: the nine connectors ran one after another with no timeout on the public APIs (DOAJ, Crossref, arXiv, CORE,
// Internet Archive), so one slow service stalled the whole search for every user; each connector's result block was
// copy-pasted; and the same work could appear several times (DOAJ and Crossref both return the same DOI).

import { recordOutcome } from "../dependency-health.js"; // A20 (PERF030)

export type ConnectorStatus<S extends string = string> = {
  source: S;
  configured: boolean;
  ok: boolean | null;
  error?: string;
  count?: number;
  ms?: number;
};

export type ConnectorSpec<S extends string, R> = {
  source: S;
  /** false = turned off or not configured: reported, never called. */
  configured: boolean;
  /** true when the connector needs a query (public APIs); with an empty query it is reported as "not checked". */
  needsQuery?: boolean;
  run: () => Promise<R[]>;
};

export class ConnectorTimeout extends Error {}

export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new ConnectorTimeout(`${label} did not answer within ${Math.round(ms / 1000)}s.`)),
      ms,
    );
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function runConnectors<S extends string, R>(
  specs: ConnectorSpec<S, R>[],
  query: string,
  timeoutMs = 8000,
  now: () => number = Date.now,
): Promise<{ results: (R & { source: S })[]; statuses: ConnectorStatus<S>[] }> {
  const settled = await Promise.all(
    specs.map(async (spec) => {
      const status: ConnectorStatus<S> = {
        source: spec.source,
        configured: spec.configured,
        ok: null,
      };
      if (!spec.configured || (spec.needsQuery && !query)) return { status, items: [] as R[] };
      const t0 = now();
      try {
        const items = await withTimeout(spec.run(), timeoutMs, spec.source);
        status.ok = true;
        status.count = items.length;
        status.ms = now() - t0;
        recordOutcome(`library:${spec.source}`, true, status.ms);
        return { status, items };
      } catch (err) {
        status.ok = false;
        status.ms = now() - t0;
        status.error = err instanceof Error ? err.message : "Unknown error";
        recordOutcome(`library:${spec.source}`, false, status.ms, err);
        return { status, items: [] as R[] };
      }
    }),
  );
  return {
    results: settled.flatMap((s, i) => s.items.map((it) => ({ ...it, source: specs[i].source }))),
    statuses: settled.map((s) => s.status),
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const doiOf = (url?: string) => url?.match(/doi\.org\/(10\.\S+)$/i)?.[1]?.toLowerCase();

/** Removes repeats of the same work (same DOI, else same normalised title + author); the first source wins, internal stays first. */
export function dedupeResults<
  T extends { title: string; author?: string; url?: string; id?: string },
>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    if (it.id) return true; // internal catalogue rows are distinct records
    const keys = [
      doiOf(it.url) ? `doi:${doiOf(it.url)}` : "",
      `t:${norm(it.title)}|${norm((it.author ?? "").split(",")[0] ?? "")}`,
    ].filter(Boolean);
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}
