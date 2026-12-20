import { defineService, ensure } from "../../core/service";
export interface V {
  id: string;
  supersedes?: string;
  versionNo: number;
  sha256: string;
  uploadedBy: string;
  uploadedAt: string;
}
export default defineService<
  { versions: V[] },
  { head: string; chain: string[]; problems: string[] }
>(
  {
    code: "POE-AUD-003",
    name: "Record evidence-version relationships",
    roles: "any",
    covers: ["POE-AUD-004", "POE-AUD-005"],
  },
  ({ versions }) => {
    ensure(versions.length > 0, "no versions");
    const byId = new Map(versions.map((v) => [v.id, v]));
    const problems: string[] = [];
    const roots = versions.filter((v) => !v.supersedes);
    if (roots.length !== 1)
      problems.push(`expected exactly one root version, found ${roots.length}`);
    const heads = versions.filter((v) => !versions.some((o) => o.supersedes === v.id));
    if (heads.length !== 1)
      problems.push(`expected exactly one head version, found ${heads.length}`);
    for (const v of versions) {
      if (v.supersedes && !byId.has(v.supersedes))
        problems.push(`${v.id} supersedes unknown ${v.supersedes}`);
      else if (v.supersedes && (byId.get(v.supersedes) as V).versionNo !== v.versionNo - 1)
        problems.push(`${v.id} has non-sequential version number`);
    }
    const chain: string[] = [];
    let cur = heads[0];
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      chain.unshift(cur.id);
      cur = cur.supersedes ? (byId.get(cur.supersedes) as V) : (undefined as unknown as V);
    }
    return { head: heads[0]?.id ?? "", chain, problems };
  },
);
