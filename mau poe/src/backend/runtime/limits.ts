import { PoeError } from "../core/service";
import { C } from "./collections";
import type { PortfolioDoc } from "./domain";
import type { Runtime } from "./types";

/**
 * Storage limits that are enforced where bytes enter the system (Batch 6). Before this, quotas could be configured (POE-STO-005) and
 * checked on request but nothing refused an upload that broke them, and parallel uploads could never have been held to a limit.
 * The check and the reservation happen in one synchronous step, so two uploads racing each other cannot both pass on the same free space.
 */
export interface Quotas {
  perPortfolioBytes: number;
  perLearnerBytes: number;
  perProgrammeBytes?: number;
  institutionBytes: number;
  maxFileBytes: number;
  warnAtPct: number;
}
export const DEFAULT_QUOTAS: Quotas = {
  perPortfolioBytes: 2 * 1024 ** 3,
  perLearnerBytes: 5 * 1024 ** 3,
  institutionBytes: 500 * 1024 ** 3,
  maxFileBytes: 512 * 1024 ** 2,
  warnAtPct: 80,
};
export const RESERVATIONS = "file.reservations";
export interface Level {
  level: string;
  used: number;
  limit: number;
  after: number;
  exceeded: boolean;
  warn: boolean;
}

export const loadQuotas = (rt: Runtime): Quotas => ({
  ...DEFAULT_QUOTAS,
  ...(rt.store.get<Partial<Quotas>>(C.config, "quotas") ?? {}),
});

/** Usage per level from file records plus bytes reserved by uploads that have not finished yet. */
export function evaluateLimits(
  rt: Runtime,
  p: Pick<PortfolioDoc, "id" | "learnerId" | "programmeId">,
  incoming: number,
): { levels: Level[]; hit: Level | null; quotas: Quotas } {
  const q = loadQuotas(rt);
  const files = rt.store
    .list<{ portfolioId: string; sizeBytes: number }>(C.fileMeta)
    .map((x) => x.doc);
  const held = rt.store
    .list<{ portfolioId: string; sizeBytes: number }>(RESERVATIONS)
    .map((x) => x.doc);
  const all = [...files, ...held];
  const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((x) => [x.id, x.doc]));
  const sum = (f: (pid: string) => boolean) =>
    all.filter((x) => f(x.portfolioId)).reduce((n, x) => n + x.sizeBytes, 0);
  const raw = [
    { level: "file", used: 0, limit: q.maxFileBytes },
    { level: "portfolio", used: sum((id) => id === p.id), limit: q.perPortfolioBytes },
    {
      level: "learner",
      used: sum((id) => ports.get(id)?.learnerId === p.learnerId),
      limit: q.perLearnerBytes,
    },
    ...(q.perProgrammeBytes
      ? [
          {
            level: "programme",
            used: sum((id) => ports.get(id)?.programmeId === p.programmeId),
            limit: q.perProgrammeBytes,
          },
        ]
      : []),
    { level: "institution", used: sum(() => true), limit: q.institutionBytes },
  ];
  const levels = raw.map((l) => ({
    ...l,
    after: l.used + incoming,
    exceeded: l.used + incoming > l.limit,
    warn: ((l.used + incoming) / l.limit) * 100 >= q.warnAtPct,
  }));
  return { levels, hit: levels.find((l) => l.exceeded) ?? null, quotas: q };
}

/** Refuses the upload when a limit would be broken; otherwise holds the bytes until `release` so a concurrent upload sees them as used. Call `release` in a `finally`. */
export function reserveStorage(
  rt: Runtime,
  p: Pick<PortfolioDoc, "id" | "learnerId" | "programmeId">,
  incoming: number,
): { release: () => void } {
  const { hit, quotas } = evaluateLimits(rt, p, incoming);
  if (hit) {
    if (hit.level === "file")
      throw new PoeError(
        "TOO_LARGE",
        `this file is larger than the ${Math.max(1, Math.round(quotas.maxFileBytes / 1048576))} MB limit`,
        413,
      );
    throw new PoeError(
      "QUOTA_EXCEEDED",
      `the ${hit.level} storage limit would be exceeded; remove files you no longer need or ask your trainer`,
      413,
    );
  }
  const id = `R-${rt.store.nextSeq("file.reservation")}`;
  rt.store.put(RESERVATIONS, id, {
    id,
    portfolioId: p.id,
    sizeBytes: incoming,
    at: rt.clock().toISOString(),
  });
  return {
    release: () => {
      rt.store.delete(RESERVATIONS, id);
    },
  };
}
