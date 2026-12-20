import { defineService } from "../../core/service";
export interface StdVersion {
  standardCode: string;
  version: string;
  effectiveFrom: string;
  effectiveTo?: string;
  supersedes?: string;
  transitionUntil?: string;
}
/**
 * Tracks versions of an occupational standard: which version applies to a candidate registered on a given date, whether
 * the candidate is still inside a transition period, and whether the version history itself is sound (no overlaps, no gaps,
 * every `supersedes` points at a real earlier version, no cycles).
 */
export default defineService<
  { versions: StdVersion[]; standardCode: string; registeredOn: string; asOf: string },
  {
    applicable: StdVersion | null;
    currentVersion: StdVersion | null;
    onSuperseded: boolean;
    transition: { allowedUntil: string; daysLeft: number } | null;
    historyProblems: string[];
  }
>(
  {
    code: "POE-NITA-004",
    name: "Support occupational-standard version tracking",
    roles: ["programme_coordinator", "qa_officer", "registrar", "institution_admin"],
  },
  ({ versions, standardCode, registeredOn, asOf }) => {
    const v = versions
      .filter((x) => x.standardCode === standardCode)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    const problems: string[] = [];
    for (let i = 0; i < v.length; i++) {
      const cur = v[i];
      if (cur.effectiveTo && cur.effectiveTo < cur.effectiveFrom)
        problems.push(`${cur.version}: ends before it starts`);
      if (
        cur.supersedes &&
        !v.some((x) => x.version === cur.supersedes && x.effectiveFrom < cur.effectiveFrom)
      )
        problems.push(
          `${cur.version}: supersedes '${cur.supersedes}', which is not an earlier version`,
        );
      const prev = v[i - 1];
      if (prev) {
        const end = prev.effectiveTo ?? "9999-12-31";
        if (end >= cur.effectiveFrom) problems.push(`${prev.version} and ${cur.version} overlap`);
        else if (Date.parse(cur.effectiveFrom) - Date.parse(end) > 86400000 * 2)
          problems.push(`gap between ${prev.version} and ${cur.version}`);
      }
    }
    const inForce = (x: StdVersion, d: string) =>
      x.effectiveFrom <= d && (!x.effectiveTo || x.effectiveTo >= d);
    const applicable = [...v].reverse().find((x) => inForce(x, registeredOn)) ?? null;
    const current = [...v].reverse().find((x) => inForce(x, asOf)) ?? null;
    const onSuperseded = !!applicable && !!current && applicable.version !== current.version;
    const until = applicable?.transitionUntil;
    const transition =
      onSuperseded && until
        ? {
            allowedUntil: until,
            daysLeft: Math.floor((Date.parse(until) - Date.parse(asOf)) / 86400000),
          }
        : null;
    return {
      applicable,
      currentVersion: current,
      onSuperseded,
      transition,
      historyProblems: problems,
    };
  },
);
