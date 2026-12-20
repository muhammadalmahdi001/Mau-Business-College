import { defineService, ensure, forbidden } from "../../core/service";
export const PROTECTED = ["candidateNo", "registrationNo", "learnerId"];
export interface In {
  record: Record<string, string>;
  patch: Record<string, string>;
  reason: string;
  history: Array<{
    at: string;
    by: string;
    field: string;
    from: string;
    to: string;
    reason: string;
  }>;
}
/** Authorised correction of identity data (POE-ID-011) with append-only history (POE-ID-012). Protected identifiers are refused here (POE-ID-013). */
export default defineService<In, { record: Record<string, string>; history: In["history"] }>(
  {
    code: "POE-ID-012",
    name: "Preserve the history of identity corrections",
    roles: ["registrar", "programme_coordinator", "institution_admin"],
    covers: ["POE-ID-011"],
  },
  ({ record, patch, reason, history }, ctx) => {
    ensure(reason?.trim().length >= 10, "correction reason required (min 10 chars)");
    const keys = Object.keys(patch);
    ensure(keys.length > 0, "empty patch");
    for (const k of keys)
      if (PROTECTED.includes(k))
        throw forbidden(`${k} is a protected identifier; use the approved change workflow`);
    const entries = keys
      .filter((k) => record[k] !== patch[k])
      .map((k) => ({
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        field: k,
        from: record[k] ?? "",
        to: patch[k],
        reason,
      }));
    return { record: { ...record, ...patch }, history: [...history, ...entries] };
  },
);
