import { defineService } from "../../core/service";
import { canonicalJson } from "../../core/hash";
export interface Change {
  field: string;
  from: unknown;
  to: unknown;
}
export interface In {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  ignore?: string[];
}
export default defineService<
  In,
  { changes: Change[]; entry: { at: string; by: string; changes: Change[] } | null }
>(
  {
    code: "POE-CORE-013",
    name: "Record portfolio creation and modification history",
    roles: "any",
  },
  ({ before, after, ignore = ["updatedAt"] }, ctx) => {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changes: Change[] = [];
    for (const k of [...keys].sort())
      if (!ignore.includes(k) && canonicalJson(before[k]) !== canonicalJson(after[k]))
        changes.push({ field: k, from: before[k], to: after[k] });
    return {
      changes,
      entry: changes.length ? { at: ctx.now().toISOString(), by: ctx.actor.id, changes } : null,
    };
  },
);
