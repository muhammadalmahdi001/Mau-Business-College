import { defineService } from "../../core/service";
export default defineService<
  {
    imports: Array<{
      importId: string;
      standardCode: string;
      version: string;
      sha256: string;
      source: string;
      importedAt: string;
      importedBy: string;
    }>;
  },
  {
    latest: Record<string, { importId: string; version: string }>;
    problems: Array<{ importId: string; issue: string }>;
  }
>(
  {
    code: "POE-CDACC-005",
    name: "Track the source and version of imported standards",
    roles: ["qa_officer", "programme_coordinator", "auditor"],
  },
  ({ imports }) => {
    const s = [...imports].sort((a, b) => a.importedAt.localeCompare(b.importedAt));
    const latest: Record<string, { importId: string; version: string }> = {};
    const hashes = new Map<string, string>();
    const problems: Array<{ importId: string; issue: string }> = [];
    const vcmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
    for (const i of s) {
      if (!i.source.trim()) problems.push({ importId: i.importId, issue: "no source recorded" });
      const dup = hashes.get(i.sha256);
      if (dup)
        problems.push({
          importId: i.importId,
          issue: `identical content already imported as ${dup}`,
        });
      else hashes.set(i.sha256, i.importId);
      const l = latest[i.standardCode];
      if (l && vcmp(i.version, l.version) < 0)
        problems.push({
          importId: i.importId,
          issue: `version ${i.version} is older than imported ${l.version}`,
        });
      if (!l || vcmp(i.version, l.version) >= 0)
        latest[i.standardCode] = { importId: i.importId, version: i.version };
    }
    return { latest, problems };
  },
);
