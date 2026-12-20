import { defineService, ensure, needRt } from "../../core/service";
import { C3 } from "../../runtime/collections";
import type { StandardEntry } from "../../standards/registry";
import { loadRegister } from "../../core/testreport";
import type { RegisterRow } from "../../core/pkgfiles";

export interface RegMapDoc {
  requirementKey: string;
  standardId: string;
  requirement: string;
  featureCodes: string[];
  note: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  recordedBy: string;
  recordedAt: string;
}
type In =
  | { op: "map"; standardId: string; requirement: string; featureCodes: string[]; note?: string }
  | { op: "review"; requirementKey: string }
  | { op: "trace"; standards?: StandardEntry[]; registerCsv?: string };
export const reqKey = (standardId: string, requirement: string) =>
  `${standardId}::${requirement.trim().toLowerCase().replace(/\s+/g, " ")}`;
/**
 * Regulatory traceability: requirement -> feature -> evidence of the feature. `map` records a requirement against the feature codes that
 * deliver it; `review` is a second person confirming the mapping; `trace` joins the mappings and any supplied standards-registry entries
 * with the real feature register and lists every break: requirement with no mapping, mapping to a feature that does not exist or is not
 * built or has no passing test, mapping nobody reviewed, and registry entries still unverified.
 */
export default defineService<In, Record<string, unknown>>(
  {
    code: "POE-DOC-011",
    name: "Trace regulatory requirements to features",
    roles: ["qa_officer", "programme_coordinator", "institution_admin", "system_admin", "auditor"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (i.op === "map") {
      ensure(
        ctx.actor.roles.some((r) =>
          ["qa_officer", "programme_coordinator", "institution_admin", "system_admin"].includes(r),
        ),
        "only a QA officer, coordinator or administrator may map a requirement",
      );
      ensure(
        i.standardId?.trim() && i.requirement?.trim(),
        "standardId and requirement are required",
      );
      ensure(
        Array.isArray(i.featureCodes) &&
          i.featureCodes.length > 0 &&
          i.featureCodes.every((c) => /^POE-[A-Z]+-\d{3}$/.test(c)),
        "featureCodes must be POE-XXX-000 codes",
      );
      const key = reqKey(i.standardId, i.requirement);
      const prev = rt.store.get<RegMapDoc>(C3.regMap, key);
      const same =
        prev &&
        JSON.stringify([...prev.featureCodes].sort()) ===
          JSON.stringify([...new Set(i.featureCodes)].sort());
      const doc: RegMapDoc = {
        requirementKey: key,
        standardId: i.standardId.trim(),
        requirement: i.requirement.trim(),
        featureCodes: [...new Set(i.featureCodes)].sort(),
        note: i.note ?? "",
        reviewedBy: same ? prev!.reviewedBy : null,
        reviewedAt: same ? prev!.reviewedAt : null,
        recordedBy: ctx.actor.id,
        recordedAt: ctx.now().toISOString(),
      };
      rt.store.put(C3.regMap, key, doc);
      rt.audit({
        actor: ctx.actor.id,
        action: "regmap.mapped",
        entity: "requirement",
        entityId: key,
        detail: { features: doc.featureCodes },
      } as never);
      return { mapped: doc };
    }
    if (i.op === "review") {
      const d = rt.store.get<RegMapDoc>(C3.regMap, i.requirementKey);
      ensure(!!d, "no such mapping");
      ensure(
        d!.recordedBy !== ctx.actor.id,
        "a mapping must be reviewed by someone other than the person who recorded it",
      );
      ensure(
        ctx.actor.roles.some((r) =>
          ["qa_officer", "institution_admin", "system_admin"].includes(r),
        ),
        "only a QA officer or administrator may review a mapping",
      );
      rt.store.put(C3.regMap, i.requirementKey, {
        ...d!,
        reviewedBy: ctx.actor.id,
        reviewedAt: ctx.now().toISOString(),
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "regmap.reviewed",
        entity: "requirement",
        entityId: i.requirementKey,
      } as never);
      return { reviewed: i.requirementKey };
    }
    const rows = new Map<string, RegisterRow>(loadRegister(i.registerCsv).map((r) => [r.code, r]));
    const maps = rt.store.list<RegMapDoc>(C3.regMap).map((v) => v.doc);
    const problems: Array<{ ref: string; problem: string }> = [];
    for (const m of maps) {
      for (const c of m.featureCodes) {
        const r = rows.get(c);
        if (!r)
          problems.push({ ref: m.requirementKey, problem: `${c} is not in the feature register` });
        else if (r.status !== "BUILT" && r.status !== "BLACK")
          problems.push({ ref: m.requirementKey, problem: `${c} is ${r.status}` });
        else if (!(r.tests > 0))
          problems.push({ ref: m.requirementKey, problem: `${c} has no passing test` });
      }
      if (!m.reviewedBy)
        problems.push({
          ref: m.requirementKey,
          problem: "mapping not reviewed by a second person",
        });
    }
    for (const s of i.standards ?? []) {
      if (s.verificationStatus !== "verified")
        problems.push({ ref: `${s.id}`, problem: `standards entry is ${s.verificationStatus}` });
      const mapped = maps.some(
        (m) =>
          m.standardId === s.id &&
          m.requirement.trim().toLowerCase() === s.requirementId.trim().toLowerCase(),
      );
      const viaEntry = s.implementationMapping.length > 0;
      if (!mapped && !viaEntry)
        problems.push({
          ref: s.id,
          problem: `requirement ${s.requirementId} has no mapped feature`,
        });
      for (const c of s.implementationMapping) {
        const r = rows.get(c);
        if (!r) problems.push({ ref: s.id, problem: `${c} is not in the feature register` });
        else if (r.status !== "BUILT" && r.status !== "BLACK")
          problems.push({ ref: s.id, problem: `${c} is ${r.status}` });
      }
    }
    return {
      mappings: maps.length,
      standards: (i.standards ?? []).length,
      ok: maps.length > 0 && problems.length === 0,
      problems: maps.length
        ? problems
        : [{ ref: "-", problem: "no requirement has been mapped yet" }],
      matrix: maps.map((m) => ({
        requirement: m.requirement,
        standard: m.standardId,
        features: m.featureCodes.map((c) => ({
          code: c,
          status: rows.get(c)?.status ?? "MISSING",
          tests: rows.get(c)?.tests ?? 0,
        })),
        reviewed: !!m.reviewedBy,
      })),
    };
  },
);
