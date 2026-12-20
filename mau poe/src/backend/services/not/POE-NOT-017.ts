import { defineService } from "../../core/service";
export default defineService<
  {
    attempt: number;
    maxAttempts?: number;
    baseDelaySec?: number;
    maxDelaySec?: number;
    error: { transient: boolean };
    seed?: number;
  },
  { retry: boolean; delaySec?: number; deadLetter: boolean }
>(
  {
    code: "POE-NOT-017",
    name: "Retry transient delivery failures safely",
    roles: "any",
    covers: ["POE-OPS-012"],
  },
  ({ attempt, maxAttempts = 5, baseDelaySec = 30, maxDelaySec = 3600, error, seed = 0.5 }) => {
    if (!error.transient) return { retry: false, deadLetter: true };
    if (attempt >= maxAttempts) return { retry: false, deadLetter: true };
    const exp = Math.min(maxDelaySec, baseDelaySec * 2 ** (attempt - 1));
    return { retry: true, delaySec: Math.round(exp * (0.5 + seed / 2)), deadLetter: false };
  },
);
