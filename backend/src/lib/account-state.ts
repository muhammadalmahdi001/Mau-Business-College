// A1 — IAM-012 / IAM-031 / SG-003: decide whether a token's claims still match the live account.
// A4 — also honours User.sessionsValidFrom (logout-all, password change/reset): a token whose `iat`
// (seconds) is earlier than that instant is revoked. Pure so it can be unit-tested without a database.
export type AccountSnapshot = {
  isActive: boolean;
  role: string;
  sessionsValidFrom?: Date | null;
} | null;
export type AccountVerdict = "OK" | "MISSING" | "INACTIVE" | "ROLE_CHANGED" | "REVOKED";

export function evaluateAccountState(
  tokenRole: string,
  account: AccountSnapshot,
  tokenIssuedAt?: number,
): AccountVerdict {
  if (!account) return "MISSING";
  if (!account.isActive) return "INACTIVE";
  if (account.role !== tokenRole) return "ROLE_CHANGED";
  if (account.sessionsValidFrom) {
    // A token with no iat cannot be proven newer than the revocation point.
    if (
      typeof tokenIssuedAt !== "number" ||
      tokenIssuedAt < Math.floor(account.sessionsValidFrom.getTime() / 1000)
    )
      return "REVOKED";
  }
  return "OK";
}

export function revalidationConfig(env: NodeJS.ProcessEnv = process.env): {
  enabled: boolean;
  ttlMs: number;
  failClosed: boolean;
} {
  const ttl = Number(env.AUTH_REVALIDATE_TTL_SECONDS);
  return {
    enabled: env.AUTH_REVALIDATE_ACCOUNT !== "false",
    ttlMs: (Number.isFinite(ttl) && ttl >= 0 ? ttl : 30) * 1000,
    failClosed: env.NODE_ENV === "production",
  };
}
