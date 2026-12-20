import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export default defineService<
  { content: string | number[]; expectedSha256?: string },
  { sha256: string; matchesExpected?: boolean; bytes: number }
>(
  {
    code: "POE-AUD-001",
    name: "Generate a cryptographic hash for each stored evidence version",
    roles: "any",
    covers: ["POE-AUD-002"],
  },
  ({ content, expectedSha256 }) => {
    const bytes =
      typeof content === "string" ? new TextEncoder().encode(content) : Uint8Array.from(content);
    ensure(bytes.length > 0, "empty content");
    const h = sha256Hex(bytes);
    return {
      sha256: h,
      matchesExpected:
        expectedSha256 === undefined ? undefined : expectedSha256.toLowerCase() === h,
      bytes: bytes.length,
    };
  },
);
