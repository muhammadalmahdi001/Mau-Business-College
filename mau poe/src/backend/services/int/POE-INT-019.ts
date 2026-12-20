import { defineService } from "../../core/service";
export default defineService<
  {
    checks: Array<{
      name: string;
      critical: boolean;
      ok: boolean;
      latencyMs?: number;
      error?: string;
    }>;
    slowMs?: number;
  },
  { status: "healthy" | "degraded" | "unhealthy"; failing: string[]; slow: string[] }
>(
  {
    code: "POE-INT-019",
    name: "Provide integration health checks",
    roles: "any",
    covers: ["POE-OPS-016", "POE-ADM-022"],
  },
  ({ checks, slowMs = 2000 }) => {
    const failing = checks.filter((c) => !c.ok);
    const slow = checks.filter((c) => c.ok && (c.latencyMs ?? 0) > slowMs).map((c) => c.name);
    return {
      status: failing.some((c) => c.critical)
        ? "unhealthy"
        : failing.length || slow.length
          ? "degraded"
          : "healthy",
      failing: failing.map((c) => c.name),
      slow,
    };
  },
);
