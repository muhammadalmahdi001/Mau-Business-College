import { defineService, ensure } from "../../core/service";

export interface SessionState {
  authenticatedAt: string;
  lastActivityAt: string;
  mfaVerifiedAt?: string;
}
export interface SessionPolicy {
  idleMinutes: number;
  absoluteMinutes: number;
  sensitiveReauthMinutes: number;
  criticalMfaMinutes: number;
}
export interface SessionOutput {
  status: "active" | "expired_idle" | "expired_absolute";
  requiresReauthentication: boolean;
  requiresMfa: boolean;
  minutesUntilIdleExpiry: number;
  minutesUntilAbsoluteExpiry: number;
}

/** Evaluates a session against idle and absolute timeouts, and says whether a sensitive or critical action needs fresh authentication or MFA. */
export default defineService<
  {
    session: SessionState;
    policy: SessionPolicy;
    sensitivity: "normal" | "sensitive" | "critical";
  },
  SessionOutput
>(
  {
    code: "POE-SEC-021",
    name: "Support session-expiry and reauthentication policies",
    roles: "any",
  },
  ({ session, policy, sensitivity }, ctx) => {
    ensure(
      policy.idleMinutes > 0 && policy.absoluteMinutes >= policy.idleMinutes,
      "policy timeouts are inconsistent",
    );
    const now = ctx.now().getTime();
    const m = (iso: string) => (now - Date.parse(iso)) / 60000;
    const idle = m(session.lastActivityAt),
      age = m(session.authenticatedAt);
    const status =
      age > policy.absoluteMinutes
        ? "expired_absolute"
        : idle > policy.idleMinutes
          ? "expired_idle"
          : "active";
    const requiresReauthentication =
      status !== "active" || (sensitivity !== "normal" && age > policy.sensitiveReauthMinutes);
    const mfaAge = session.mfaVerifiedAt ? m(session.mfaVerifiedAt) : Infinity;
    return {
      status,
      requiresReauthentication,
      requiresMfa: sensitivity === "critical" && mfaAge > policy.criticalMfaMinutes,
      minutesUntilIdleExpiry: Math.max(0, Math.round(policy.idleMinutes - idle)),
      minutesUntilAbsoluteExpiry: Math.max(0, Math.round(policy.absoluteMinutes - age)),
    };
  },
);
