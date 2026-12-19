// A20 (ADM013) — pure rules for the Integration Centre: one overall health level from the separate integrations.

export type IntegrationLevel = "ok" | "attention" | "down" | "not_configured";

export type VblCounts = {
  configured: boolean;
  pending: number;
  failed: number;
  deadLetter: number;
};

export function vblLevel(v: VblCounts): IntegrationLevel {
  if (!v.configured) return "not_configured";
  if (v.deadLetter > 0) return "down";
  if (v.failed > 0 || v.pending > 100) return "attention";
  return "ok";
}

export function overallLevel(
  levels: IntegrationLevel[],
  degradedSources: string[] = [],
): IntegrationLevel {
  if (levels.includes("down") || degradedSources.length >= 3) return "down";
  if (levels.includes("attention") || degradedSources.length > 0) return "attention";
  if (levels.length && levels.every((l) => l === "not_configured")) return "not_configured";
  return "ok";
}

export function levelMessage(level: IntegrationLevel, degradedSources: string[] = []): string {
  const degraded = degradedSources.length ? ` Could not read: ${degradedSources.join(", ")}.` : "";
  if (level === "down")
    return (
      "At least one integration needs action now (dead-lettered events or several sources unreadable)." +
      degraded
    );
  if (level === "attention")
    return (
      "Something needs a look: failed or backed-up events, or a source that could not be read." +
      degraded
    );
  if (level === "not_configured") return "No integration is configured yet.";
  return "Every configured integration looks healthy.";
}
