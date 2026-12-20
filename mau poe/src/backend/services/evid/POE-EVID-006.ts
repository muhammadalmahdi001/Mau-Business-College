import { defineService } from "../../core/service";
const EXEC = /\.(exe|dll|bat|cmd|ps1|sh|js|vbs|msi|jar|scr|com)$/i;
export default defineService<
  {
    entries: Array<{ path: string; sizeBytes: number; compressedBytes?: number }>;
    limits: { maxFiles: number; maxTotalBytes: number; maxRatio: number };
  },
  { safe: boolean; problems: string[]; totalBytes: number; fileCount: number }
>(
  {
    code: "POE-EVID-006",
    name: "Upload source files and digital work products",
    roles: ["student", "trainer"],
  },
  ({ entries, limits }) => {
    const p: string[] = [];
    let total = 0;
    for (const e of entries) {
      total += e.sizeBytes;
      if (/^\/|^[A-Za-z]:|\.\.[\\/]|\\/.test(e.path)) p.push(`${e.path}: unsafe path`);
      if (EXEC.test(e.path)) p.push(`${e.path}: executable content is not accepted`);
      if (
        e.compressedBytes &&
        e.compressedBytes > 0 &&
        e.sizeBytes / e.compressedBytes > limits.maxRatio
      )
        p.push(`${e.path}: suspicious compression ratio`);
    }
    if (entries.length > limits.maxFiles) p.push(`more than ${limits.maxFiles} files`);
    if (total > limits.maxTotalBytes) p.push("total uncompressed size too large");
    const names = entries.map((e) => e.path.toLowerCase());
    if (new Set(names).size !== names.length) p.push("duplicate file names (case-insensitive)");
    return { safe: !p.length, problems: p, totalBytes: total, fileCount: entries.length };
  },
);
