import { defineService, ensure } from "../../core/service";
/** Deterministic, traversal-safe layout of an export package (paths only; the host writes the bytes). */
export default defineService<
  {
    portfolioRef: string;
    evidence: Array<{ evidenceId: string; unitCode: string; fileName: string; folioRef: string }>;
    include: { manifest: boolean; mappings: boolean; decisions: boolean; verification: boolean };
  },
  {
    files: Array<{
      path: string;
      kind: "evidence" | "manifest" | "mappings" | "decisions" | "verification";
    }>;
    collisions: string[];
  }
>(
  {
    code: "POE-STO-008",
    name: "Generate downloadable portfolio packages",
    roles: ["registrar", "programme_coordinator", "institution_admin", "student"],
  },
  ({ portfolioRef, evidence, include }) => {
    const safe = (s: string) =>
      s
        .normalize("NFKD")
        .replace(/[^\w.\- ]+/g, "_")
        .replace(/\.{2,}/g, ".")
        .replace(/^[.\s]+|[.\s]+$/g, "")
        .slice(0, 80) || "file";
    ensure(/^[\w-]{3,64}$/.test(portfolioRef), "portfolio reference has unsafe characters");
    const used = new Map<string, number>();
    const collisions: string[] = [];
    const files: Array<{
      path: string;
      kind: "evidence" | "manifest" | "mappings" | "decisions" | "verification";
    }> = [];
    for (const e of [...evidence].sort((a, b) => a.folioRef.localeCompare(b.folioRef))) {
      let p = `evidence/${safe(e.unitCode)}/${safe(e.folioRef)}_${safe(e.fileName)}`;
      const n = used.get(p.toLowerCase()) ?? 0;
      used.set(p.toLowerCase(), n + 1);
      if (n) {
        collisions.push(p);
        p = p.replace(/(\.[^.]*)?$/, `_${n + 1}$1`);
      }
      files.push({ path: p, kind: "evidence" });
    }
    if (include.manifest) files.push({ path: "MANIFEST.json", kind: "manifest" });
    if (include.mappings) files.push({ path: "records/mappings.csv", kind: "mappings" });
    if (include.decisions) files.push({ path: "records/decisions.csv", kind: "decisions" });
    if (include.verification)
      files.push({ path: "records/verification.csv", kind: "verification" });
    return { files, collisions };
  },
);
