import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex, safeEqualHex } from "../../core/hash";
/** Seals an approved export (hash of ordered content) and detects any later silent change. */
type In = { op: "seal"; content: unknown } | { op: "verify"; content: unknown; sealSha256: string };
export default defineService<In, { sealSha256?: string; intact?: boolean }>(
  {
    code: "POE-FOL-025",
    name: "Prevent an exported portfolio from silently changing after approval",
    roles: "any",
    covers: ["POE-FOL-022", "POE-SUB-008"],
  },
  (i) => {
    const h = sha256Hex(canonicalJson(i.content));
    return i.op === "seal" ? { sealSha256: h } : { intact: safeEqualHex(h, i.sealSha256) };
  },
);
