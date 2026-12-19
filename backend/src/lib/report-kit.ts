// A40 RPT — shared steps for the five new reports: resolve the period, check the role may view, build, version the output and log the access. Each report keeps its own service for the data it reads and the rules it applies.
import { resolve } from "./report-period-service.js";
import { require as requirePerm } from "./report-distribution-permission-service.js";
import { logAccess } from "./report-access-log-service.js";
import { snapshot } from "./report-version-history-service.js";
import { attempt } from "./report-generation-failure-service.js";
import {
  applyFilters,
  filterProblem,
  type Filter,
  type ReportTable,
  type Range,
} from "./a40-rpt-rules.js";
import { fail } from "./a35-kit.js";
export type Actor = { id: string; role: string };
export type Opts = {
  period?: string;
  filters?: Filter[];
  now?: Date;
  prior?: { runId: string; attempt: number };
};
export async function produce(
  actor: Actor,
  key: string,
  opts: Opts,
  load: (range: Range, now: Date) => Promise<ReportTable>,
) {
  const now = opts.now ?? new Date(),
    ok = await requirePerm(actor, key, "view");
  if (ok !== true) return ok;
  const range = await resolve(opts.period, now);
  const res = await attempt(actor, key, () => load(range, now), opts.prior, now);
  if (!res.ok) return fail(res.willRetry ? 503 : 500, res.message);
  const bad = opts.filters?.length ? filterProblem(res.result, opts.filters) : null;
  if (bad) return fail(400, bad);
  const table = opts.filters?.length ? applyFilters(res.result, opts.filters) : res.result;
  const v = await snapshot(
    actor,
    table,
    {
      period: opts.period ?? "last_30_days",
      from: range.from,
      to: range.to,
      filters: opts.filters ?? [],
    },
    now,
  );
  await logAccess(actor, key, "view", `${table.rows.length} rows, v${v.version}`, now);
  return { table, period: range, version: v.version, runId: res.runId };
}
