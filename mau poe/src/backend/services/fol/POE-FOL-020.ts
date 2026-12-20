import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
export default defineService<
  {
    portfolioId: string;
    assemblyVersion: number;
    items: Array<{ evidenceId: string; sha256: string; versionNo: number; folioRef: string }>;
  },
  {
    manifest: {
      schema: string;
      portfolioId: string;
      assemblyVersion: number;
      generatedAt: string;
      items: Array<{ evidenceId: string; sha256: string; versionNo: number; folioRef: string }>;
    };
    manifestSha256: string;
  }
>(
  {
    code: "POE-FOL-020",
    name: "Generate a manifest of all included evidence",
    roles: "any",
    covers: ["POE-FOL-021", "POE-STO-009", "POE-STO-012"],
  },
  (i, ctx) => {
    const items = [...i.items].sort((a, b) => a.folioRef.localeCompare(b.folioRef));
    const manifest = {
      schema: "poe.manifest.v1",
      portfolioId: i.portfolioId,
      assemblyVersion: i.assemblyVersion,
      generatedAt: ctx.now().toISOString(),
      items,
    };
    return {
      manifest,
      manifestSha256: sha256Hex(canonicalJson({ ...manifest, generatedAt: undefined })),
    };
  },
);
