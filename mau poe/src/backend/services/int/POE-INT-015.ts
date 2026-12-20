import { defineService } from "../../core/service";
export interface Rec {
  sourceId: string;
  fields: Record<string, string | null | undefined>;
}
export interface Existing {
  localId: string;
  source: string | null;
  sourceId: string | null;
  fields: Record<string, string | null | undefined>;
}
const norm = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** Duplicate-safe synchronisation planner (pure). For each incoming record decides: `link` to an existing local record (same source id), `merge_candidate` (different source id but identical natural key such as registration number, or the same normalised name + date of birth), `create`, or `conflict` (two incoming records claim the same natural key). It never merges on its own; ambiguous matches are returned for a person. */
export default defineService<
  { source: string; naturalKeys: string[][]; incoming: Rec[]; existing: Existing[] },
  {
    plan: Array<{
      sourceId: string;
      action: "link" | "create" | "merge_candidate" | "conflict";
      localId?: string;
      matchedOn?: string[];
      note?: string;
    }>;
    counts: Record<string, number>;
  }
>(
  {
    code: "POE-INT-015",
    name: "Prevent duplicate records during synchronization",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  ({ source, naturalKeys, incoming, existing }) => {
    const bySource = new Map(
      existing.filter((e) => e.source === source && e.sourceId).map((e) => [e.sourceId!, e]),
    );
    const keyOf = (f: Record<string, string | null | undefined>, ks: string[]) =>
      ks.every((k) => norm(f[k])) ? ks.map((k) => norm(f[k])).join("|") : null;
    const claims = new Map<string, string[]>();
    for (const r of incoming)
      for (const ks of naturalKeys) {
        const k = keyOf(r.fields, ks);
        if (k) {
          const id = `${ks.join("+")}=${k}`;
          (claims.get(id) ?? claims.set(id, []).get(id)!).push(r.sourceId);
        }
      }
    const plan = incoming.map((r) => {
      const hit = bySource.get(r.sourceId);
      if (hit) return { sourceId: r.sourceId, action: "link" as const, localId: hit.localId };
      for (const ks of naturalKeys) {
        const k = keyOf(r.fields, ks);
        if (!k) continue;
        const id = `${ks.join("+")}=${k}`;
        const rivals = (claims.get(id) ?? []).filter((x) => x !== r.sourceId);
        if (rivals.length)
          return {
            sourceId: r.sourceId,
            action: "conflict" as const,
            matchedOn: ks,
            note: `also claimed by incoming ${rivals.join(", ")}`,
          };
        const ex = existing.filter(
          (e) => keyOf(e.fields, ks) === k && !(e.source === source && e.sourceId === r.sourceId),
        );
        if (ex.length === 1)
          return {
            sourceId: r.sourceId,
            action: "merge_candidate" as const,
            localId: ex[0].localId,
            matchedOn: ks,
            note:
              ex[0].source && ex[0].source !== source
                ? `already linked to source ${ex[0].source}`
                : undefined,
          };
        if (ex.length > 1)
          return {
            sourceId: r.sourceId,
            action: "conflict" as const,
            matchedOn: ks,
            note: `matches ${ex.length} existing records: ${ex.map((e) => e.localId).join(", ")}`,
          };
      }
      return { sourceId: r.sourceId, action: "create" as const };
    });
    const counts: Record<string, number> = {};
    for (const p of plan) counts[p.action] = (counts[p.action] ?? 0) + 1;
    return { plan, counts };
  },
);
