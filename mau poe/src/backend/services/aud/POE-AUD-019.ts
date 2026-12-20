import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
/** Verifies an exported package: every manifest entry must match supplied file hashes and no unlisted files may exist. */
export default defineService<
  {
    manifest: { items: Array<{ path: string; sha256: string }> };
    files: Array<{ path: string; sha256: string }>;
    manifestSha256?: string;
    manifestRaw?: string;
  },
  {
    valid: boolean;
    mismatched: string[];
    missing: string[];
    unexpected: string[];
    manifestHashOk?: boolean;
  }
>(
  {
    code: "POE-AUD-019",
    name: "Support integrity verification of exported packages",
    roles: "any",
    covers: ["POE-STO-012"],
  },
  ({ manifest, files, manifestSha256, manifestRaw }) => {
    const f = new Map(files.map((x) => [x.path, x.sha256]));
    const mm = manifest.items
      .filter((m) => f.has(m.path) && f.get(m.path) !== m.sha256)
      .map((m) => m.path);
    const miss = manifest.items.filter((m) => !f.has(m.path)).map((m) => m.path);
    const listed = new Set(manifest.items.map((m) => m.path));
    const un = files.filter((x) => !listed.has(x.path)).map((x) => x.path);
    const mh =
      manifestSha256 && manifestRaw ? sha256Hex(manifestRaw) === manifestSha256 : undefined;
    return {
      valid: !mm.length && !miss.length && !un.length && mh !== false,
      mismatched: mm,
      missing: miss,
      unexpected: un,
      manifestHashOk: mh,
    };
  },
);
