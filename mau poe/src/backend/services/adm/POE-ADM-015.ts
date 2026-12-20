import { defineService, ensure } from "../../core/service";
import { MANDATORY_FIELDS, type StandardEntry } from "../../standards/registry";
/** Registers a standards-registry entry with supersession checks. New entries are ALWAYS 'unverified' until a named human reviewer verifies them (POE-TST-029). */
export default defineService<
  {
    entry: Omit<StandardEntry, "verificationStatus" | "lastReviewedOn" | "reviewer"> &
      Partial<Pick<StandardEntry, "verificationStatus" | "lastReviewedOn" | "reviewer">>;
    existing: StandardEntry[];
  },
  { entry: StandardEntry; supersedes: string | null; warnings: string[] }
>(
  {
    code: "POE-ADM-015",
    name: "Configure standards versions",
    roles: ["qa_officer", "programme_coordinator", "institution_admin"],
    covers: ["POE-DOC-011", "POE-DOC-012", "POE-INT-021"],
  },
  ({ entry, existing }) => {
    for (const f of MANDATORY_FIELDS)
      ensure(
        String((entry as Record<string, unknown>)[f] ?? "").trim() !== "",
        `registry field '${f}' is required`,
      );
    ensure(
      !existing.some(
        (e) =>
          e.authority === entry.authority &&
          e.requirementId === entry.requirementId &&
          e.version === entry.version,
      ),
      "this authority/requirement/version already exists",
    );
    const prev = existing
      .filter(
        (e) =>
          e.authority === entry.authority &&
          e.requirementId === entry.requirementId &&
          !e.supersededBy,
      )
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
    const warnings: string[] = [];
    if (prev && entry.effectiveDate <= prev.effectiveDate)
      warnings.push("new version is not effective later than the current one; check edition");
    if (!entry.sourceReference.trim()) warnings.push("no official source reference");
    return {
      entry: { ...entry, verificationStatus: "unverified", lastReviewedOn: null, reviewer: null },
      supersedes: prev ? prev.id : null,
      warnings,
    };
  },
);
