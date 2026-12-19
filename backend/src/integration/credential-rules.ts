// A21 (INTG050) — credential rotation with a grace period. Pure: no prisma, no express.
export const DEFAULT_GRACE_HOURS = 24;
export const MAX_GRACE_HOURS = 168; // a week; longer than that is "never rotated"

/** Grace hours from a request: missing -> the default; otherwise a whole number between 1 and MAX. Returns null when invalid. */
export function normaliseGraceHours(input: unknown): number | null {
  if (input === undefined || input === null || input === "") return DEFAULT_GRACE_HOURS;
  const n = Number(input);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > MAX_GRACE_HOURS) return null;
  return n;
}

/** A credential verifies/signs only while ACTIVE and not past its retirement time. */
export function isCredentialUsable(
  c: { status: string; expiresAt?: Date | null },
  now: Date = new Date(),
): boolean {
  if (c.status !== "ACTIVE") return false;
  return !c.expiresAt || c.expiresAt.getTime() > now.getTime();
}

/** When an older active credential should stop working after a rotation. An earlier expiry already set is never extended. */
export function retirementTime(now: Date, graceHours: number, existing?: Date | null): Date {
  const proposed = new Date(now.getTime() + graceHours * 3_600_000);
  return existing && existing.getTime() < proposed.getTime() ? existing : proposed;
}

export type CredentialState = "active" | "retiring" | "expired" | "revoked";
export function credentialState(
  c: { status: string; expiresAt?: Date | null },
  now: Date = new Date(),
): CredentialState {
  if (c.status === "REVOKED") return "revoked";
  if (c.expiresAt && c.expiresAt.getTime() <= now.getTime()) return "expired";
  return c.expiresAt ? "retiring" : "active";
}
