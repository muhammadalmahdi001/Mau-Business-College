import { defineService } from "../../core/service";
import { canonicalJson } from "../../core/hash";
const SENSITIVE = ["altText", "description", "contributionStatement"];
export default defineService<
  {
    evidenceId: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    ignore?: string[];
  },
  {
    entries: Array<{
      at: string;
      by: string;
      evidenceId: string;
      field: string;
      from: unknown;
      to: unknown;
    }>;
    changedFields: string[];
  }
>(
  { code: "POE-AUD-006", name: "Record changes to evidence metadata", roles: "any" },
  ({ evidenceId, before, after, ignore = ["updatedAt"] }, ctx) => {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((k) => !ignore.includes(k) && canonicalJson(before[k]) !== canonicalJson(after[k]));
    const trim = (k: string, v: unknown) =>
      SENSITIVE.includes(k) && typeof v === "string" && v.length > 40 ? v.slice(0, 40) + "…" : v;
    return {
      entries: keys.map((k) => ({
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        evidenceId,
        field: k,
        from: trim(k, before[k]),
        to: trim(k, after[k]),
      })),
      changedFields: keys,
    };
  },
);
