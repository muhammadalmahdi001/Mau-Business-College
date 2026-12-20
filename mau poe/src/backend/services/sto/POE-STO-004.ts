import { defineService } from "../../core/service";
export default defineService<
  {
    usedBytes: number;
    incomingBytes: number;
    quotaBytes: number;
    scope: string;
    warnAtPct?: number;
  },
  { allowed: boolean; remainingBytes: number; usedPct: number; warn: boolean; reason?: string }
>(
  {
    code: "POE-STO-004",
    name: "Support configurable file-size limits",
    roles: "any",
    covers: ["POE-STO-005", "POE-STO-006"],
  },
  ({ usedBytes, incomingBytes, quotaBytes, scope, warnAtPct = 80 }) => {
    const after = usedBytes + incomingBytes;
    const ok = after <= quotaBytes;
    return {
      allowed: ok,
      remainingBytes: Math.max(0, quotaBytes - usedBytes),
      usedPct: Math.round((Math.min(after, quotaBytes) / quotaBytes) * 1000) / 10,
      warn: (after / quotaBytes) * 100 >= warnAtPct,
      reason: ok ? undefined : `${scope} storage quota exceeded`,
    };
  },
);
