import { createHash } from "node:crypto";
import { PoeError } from "../../core/service";
import type { Runtime } from "../../runtime/types";
import {
  callIntegration,
  findLink,
  loadIntegration,
  putLink,
  type CallResult,
} from "../../runtime/integration";
export type FieldMap = Record<string, string>; // local field -> dotted path in the remote record
export const pick = (o: unknown, path: string): unknown =>
  path.split(".").reduce<any>((v, k) => (v == null ? undefined : v[k]), o);
export const mapRecord = (remote: unknown, map: FieldMap): Record<string, unknown> =>
  Object.fromEntries(Object.entries(map).map(([local, path]) => [local, pick(remote, path)]));
export const hashOf = (o: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(o, Object.keys(o as object).sort()))
    .digest("hex");
export interface SyncState {
  name: string;
  cursor: string | null;
  lastRunAt?: string;
  lastOkAt?: string;
  lastError?: string;
  totals: { created: number; updated: number; unchanged: number; skipped: number; failed: number };
}
export const syncState = (rt: Runtime, name: string): SyncState =>
  rt.store.get<SyncState>("integration.sync", name) ?? {
    name,
    cursor: null,
    totals: { created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 },
  };
export interface PullSpec<T> {
  integration: string;
  entity: string;
  pathKey: string;
  defaultPath: string;
  idPath: string;
  versionPath?: string;
  map: FieldMap;
  required: string[];
  cursorParam?: string;
  pageSize?: number;
  maxPages?: number;
  validate?: (rec: Record<string, unknown>) => string | null;
  naturalKey?: (rec: Record<string, unknown>) => string | null;
  upsert: (
    rec: Record<string, unknown>,
    existingLocalId: string | null,
  ) => { localId: string; changed: boolean };
  findByNaturalKey?: (key: string) => string | null;
  _t?: T;
}
export interface PullResult {
  created: number;
  updated: number;
  unchanged: number;
  skipped: Array<{ sourceId: string; reason: string }>;
  failed: number;
  pages: number;
  cursor: string | null;
  error?: string;
  duplicatesPrevented: number;
}
/**
 * Generic pull-synchronisation loop used by the registry integrations. For each remote record: validates required fields, finds the local record by the stored (source, id) link (INT-023) — and, if there is no link, by a
 * natural key (INT-015) so a record that already exists locally is LINKED, not duplicated — then upserts only when the content hash changed. Pagination follows `nextCursor`/`next` fields; the cursor is saved only after a page
 * is fully applied, so a crash resumes at the same page. Failures on one record never stop the run.
 */
export async function pull<T>(
  rt: Runtime,
  spec: PullSpec<T>,
  fetchImpl?: typeof fetch,
): Promise<PullResult> {
  const cfg = loadIntegration(rt, spec.integration);
  const path = cfg.paths?.[spec.pathKey] ?? spec.defaultPath;
  const st = syncState(rt, spec.integration + ":" + spec.entity);
  const res: PullResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    skipped: [],
    failed: 0,
    pages: 0,
    cursor: st.cursor,
    duplicatesPrevented: 0,
  };
  let cursor = st.cursor;
  const now = rt.clock().toISOString();
  for (let page = 0; page < (spec.maxPages ?? 50); page++) {
    const r: CallResult<any> = await callIntegration(
      rt,
      spec.integration,
      {
        path,
        query: { [spec.cursorParam ?? "cursor"]: cursor ?? undefined, limit: spec.pageSize ?? 200 },
      },
      fetchImpl,
    );
    if (!r.ok) {
      res.error = r.error ?? `HTTP ${r.status}`;
      break;
    }
    const items: unknown[] = Array.isArray(r.body)
      ? r.body
      : Array.isArray(r.body?.items)
        ? r.body.items
        : Array.isArray(r.body?.data)
          ? r.body.data
          : [];
    res.pages++;
    for (const raw of items) {
      const sourceId = String(pick(raw, spec.idPath) ?? "");
      if (!sourceId) {
        res.skipped.push({ sourceId: "(none)", reason: "record has no id" });
        continue;
      }
      const rec = mapRecord(raw, spec.map);
      const missing = spec.required.filter(
        (f) => rec[f] === undefined || rec[f] === null || rec[f] === "",
      );
      if (missing.length) {
        res.skipped.push({ sourceId, reason: `missing ${missing.join(", ")}` });
        continue;
      }
      const bad = spec.validate?.(rec);
      if (bad) {
        res.skipped.push({ sourceId, reason: bad });
        continue;
      }
      try {
        const h = hashOf(rec);
        let link = findLink(rt, spec.integration, spec.entity, sourceId);
        if (link && link.sourceHash === h) {
          putLink(rt, { ...link, lastSeenAt: now });
          res.unchanged++;
          continue;
        }
        let localId = link?.localId ?? null;
        if (!localId && spec.naturalKey && spec.findByNaturalKey) {
          const nk = spec.naturalKey(rec);
          const hit = nk ? spec.findByNaturalKey(nk) : null;
          if (hit) {
            localId = hit;
            res.duplicatesPrevented++;
          }
        }
        const out = spec.upsert(rec, localId);
        putLink(rt, {
          source: spec.integration,
          entity: spec.entity,
          sourceId,
          localId: out.localId,
          firstSeenAt: link?.firstSeenAt ?? now,
          lastSeenAt: now,
          sourceVersion: spec.versionPath ? String(pick(raw, spec.versionPath) ?? "") : undefined,
          sourceHash: h,
        });
        if (localId) res.updated++;
        else res.created++;
      } catch (e: any) {
        res.failed++;
        res.skipped.push({ sourceId, reason: String(e?.message ?? e).slice(0, 120) });
      }
    }
    const next = r.body?.nextCursor ?? r.body?.next ?? null;
    cursor = next ? String(next) : cursor;
    res.cursor = cursor;
    if (!next) break;
    rt.store.put("integration.sync", spec.integration + ":" + spec.entity, {
      ...st,
      cursor,
      lastRunAt: now,
    });
  }
  const ok = !res.error;
  rt.store.put("integration.sync", spec.integration + ":" + spec.entity, {
    name: spec.integration + ":" + spec.entity,
    cursor: ok ? (res.pages && !res.error ? res.cursor : st.cursor) : st.cursor,
    lastRunAt: now,
    lastOkAt: ok ? now : st.lastOkAt,
    lastError: res.error,
    totals: {
      created: st.totals.created + res.created,
      updated: st.totals.updated + res.updated,
      unchanged: st.totals.unchanged + res.unchanged,
      skipped: st.totals.skipped + res.skipped.length,
      failed: st.totals.failed + res.failed,
    },
  } satisfies SyncState);
  if (res.error) {
    rt.bus.publish("integration.sync_failed", {
      integration: spec.integration,
      entity: spec.entity,
      error: res.error,
    });
    throw new PoeError("SYNC_FAILED", `${spec.integration} ${spec.entity}: ${res.error}`, 502);
  }
  rt.bus.publish("integration.synced", {
    integration: spec.integration,
    entity: spec.entity,
    created: res.created,
    updated: res.updated,
  });
  return res;
}
