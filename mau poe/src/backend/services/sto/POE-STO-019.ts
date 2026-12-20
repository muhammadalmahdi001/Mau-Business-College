import { defineService } from "../../core/service";
/** Restore verification: compares pre-backup inventory with post-restore inventory (counts, hashes, references). */
export default defineService<
  {
    before: Array<{ evidenceId: string; versionNo: number; sha256: string }>;
    after: Array<{ evidenceId: string; versionNo: number; sha256: string | null }>;
    referencedIds: string[];
  },
  {
    ok: boolean;
    missing: string[];
    corrupted: string[];
    brokenReferences: string[];
    restoredPct: number;
  }
>(
  {
    code: "POE-STO-019",
    name: "Test restoration of representative portfolios",
    roles: ["system_admin", "qa_officer"],
    covers: ["POE-STO-020", "POE-STO-021", "POE-TST-020"],
  },
  ({ before, after, referencedIds }) => {
    const a = new Map(after.map((x) => [`${x.evidenceId}#${x.versionNo}`, x]));
    const missing: string[] = [];
    const bad: string[] = [];
    for (const b of before) {
      const r = a.get(`${b.evidenceId}#${b.versionNo}`);
      if (!r || r.sha256 === null) missing.push(`${b.evidenceId}#${b.versionNo}`);
      else if (r.sha256 !== b.sha256) bad.push(`${b.evidenceId}#${b.versionNo}`);
    }
    const have = new Set(after.filter((x) => x.sha256 !== null).map((x) => x.evidenceId));
    const broken = referencedIds.filter((x) => !have.has(x));
    return {
      ok: !missing.length && !bad.length && !broken.length,
      missing,
      corrupted: bad,
      brokenReferences: broken,
      restoredPct: before.length
        ? Math.round(((before.length - missing.length - bad.length) / before.length) * 1000) / 10
        : 100,
    };
  },
);
