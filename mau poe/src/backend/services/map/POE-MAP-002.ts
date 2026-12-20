import { defineService } from "../../core/service";
export default defineService<
  {
    versions: Array<{
      qualificationId: string;
      version: string;
      effectiveFrom: string;
      effectiveTo?: string;
      status: string;
    }>;
  },
  {
    valid: boolean;
    overlaps: Array<{ qualificationId: string; a: string; b: string }>;
    gaps: Array<{ qualificationId: string; from: string; to: string }>;
    duplicateVersions: string[];
  }
>(
  {
    code: "POE-MAP-002",
    name: "Maintain a programme and curriculum registry",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ versions }) => {
    const overlaps: Array<{ qualificationId: string; a: string; b: string }> = [];
    const gaps: Array<{ qualificationId: string; from: string; to: string }> = [];
    const dup: string[] = [];
    const seen = new Set<string>();
    const by = new Map<string, typeof versions>();
    for (const v of versions) {
      const k = `${v.qualificationId}@${v.version}`;
      if (seen.has(k)) dup.push(k);
      seen.add(k);
      if (v.status === "approved")
        by.set(v.qualificationId, [...(by.get(v.qualificationId) ?? []), v]);
    }
    for (const [q, vs] of by) {
      const s = [...vs].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      for (let i = 1; i < s.length; i++) {
        const prevEnd = s[i - 1].effectiveTo;
        if (!prevEnd || prevEnd >= s[i].effectiveFrom)
          overlaps.push({ qualificationId: q, a: s[i - 1].version, b: s[i].version });
        else if (
          prevEnd < s[i].effectiveFrom &&
          Date.parse(s[i].effectiveFrom) - Date.parse(prevEnd) > 86400000 * 1
        )
          gaps.push({ qualificationId: q, from: prevEnd, to: s[i].effectiveFrom });
      }
    }
    return { valid: !overlaps.length && !dup.length, overlaps, gaps, duplicateVersions: dup };
  },
);
