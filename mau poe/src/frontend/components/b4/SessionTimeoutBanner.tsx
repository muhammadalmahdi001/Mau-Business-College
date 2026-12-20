import { useEffect, useState } from "react";
import { poe } from "../../api/poeClient";
/** POE-SEC-021 - warns before an idle or absolute session timeout and asks for reauthentication or MFA when the action needs it. */
export function SessionBannerView({
  result,
  warnWithinMin = 5,
  onReauthenticate,
}: {
  result: {
    status: string;
    requiresReauthentication: boolean;
    requiresMfa: boolean;
    minutesUntilIdleExpiry: number;
    minutesUntilAbsoluteExpiry: number;
  };
  warnWithinMin?: number;
  onReauthenticate?: () => void;
}) {
  const left = Math.min(result.minutesUntilIdleExpiry, result.minutesUntilAbsoluteExpiry);
  if (result.status !== "active")
    return (
      <div role="alert">
        Your session has expired.{" "}
        <button type="button" onClick={onReauthenticate}>
          Sign in again
        </button>
      </div>
    );
  if (result.requiresMfa)
    return (
      <div role="alert">
        This action needs a fresh multi-factor check.{" "}
        <button type="button" onClick={onReauthenticate}>
          Verify
        </button>
      </div>
    );
  if (result.requiresReauthentication)
    return (
      <div role="alert">
        Please confirm your password to continue.{" "}
        <button type="button" onClick={onReauthenticate}>
          Confirm
        </button>
      </div>
    );
  if (left <= warnWithinMin)
    return (
      <div role="status">
        Your session will end in about {left} minute(s) unless you keep working.
      </div>
    );
  return null;
}
export function SessionTimeoutBanner({
  session,
  policy,
  sensitivity = "normal",
  onReauthenticate,
}: {
  session: any;
  policy: any;
  sensitivity?: "normal" | "sensitive" | "critical";
  onReauthenticate?: () => void;
}) {
  const [result, setResult] = useState(null as any);
  useEffect(() => {
    let alive = true;
    const check = () =>
      poe
        .call("POE-SEC-021", { session, policy, sensitivity })
        .then((r: any) => alive && setResult(r))
        .catch(() => undefined);
    check();
    const t = setInterval(check, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [JSON.stringify(session), JSON.stringify(policy), sensitivity]);
  return result ? <SessionBannerView result={result} onReauthenticate={onReauthenticate} /> : null;
}
