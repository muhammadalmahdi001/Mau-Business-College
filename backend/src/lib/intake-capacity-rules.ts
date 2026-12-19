// B2 ADS-015 — programme intake capacity. Pure.
export type Verdict = {
  level: "ok" | "warn" | "full";
  remaining: number;
  utilisation: number;
  message: string;
};

export function utilisation(capacity: number, committed: number): number {
  return capacity > 0 ? Math.round((committed / capacity) * 100) : 0;
}

/** `committed` = live offers (issued + accepted). `adding` = places about to be committed. */
export function capacityVerdict(capacity: number, committed: number, adding = 0): Verdict {
  const after = committed + adding;
  const remaining = capacity - after;
  const pct = utilisation(capacity, after);
  if (remaining < 0)
    return {
      level: "full",
      remaining,
      utilisation: pct,
      message: `This intake is full: ${after} places committed against ${capacity}.`,
    };
  if (pct >= 90)
    return {
      level: "warn",
      remaining,
      utilisation: pct,
      message: `Almost full: ${remaining} place${remaining === 1 ? "" : "s"} left.`,
    };
  return {
    level: "ok",
    remaining,
    utilisation: pct,
    message: `${remaining} place${remaining === 1 ? "" : "s"} left.`,
  };
}

export function capacityProblem(capacity: number): string | null {
  if (!Number.isInteger(capacity) || capacity < 0)
    return "Capacity must be a whole number of zero or more.";
  if (capacity > 5000) return "That capacity looks too large. Check the number.";
  return null;
}

/** An over-capacity offer needs a written override reason from a role allowed to override. */
export function overrideProblem(
  verdict: Verdict,
  reason: string | undefined,
  role: string,
  allowedRoles: readonly string[],
): string | null {
  if (verdict.level !== "full") return null;
  if (!allowedRoles.includes(role))
    return "This intake is full. Only the Registrar or Principal can offer a place beyond capacity.";
  if ((reason ?? "").trim().length < 10)
    return "This intake is full. Explain why a place is still being offered (at least 10 characters).";
  return null;
}

/** Waitlisted applicants in the order they should be considered: oldest application first. */
export function rankWaitlist<T extends { createdAt: Date }>(rows: T[]): (T & { rank: number })[] {
  return [...rows]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
