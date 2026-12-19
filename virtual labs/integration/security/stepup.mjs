// @ts-check
// INT-162 (PRD-SEC-10): step-up for the dangerous administrative actions. With MAU_STEPUP=1 an administrator must have proved the
// password again (and the MFA code if the account has one) in the last MAU_STEPUP_TTL_SEC seconds before they can change an
// identity override, register a webhook secret, change a subscription, repair a cursor, revoke sessions or erase a person.
// The grant is stateless: base64url(json{u,exp,s}).HMAC, bound to one identity, so any gateway replica can verify it.
import { hmacHex, safeEq } from "../../shared/utilities/sig.mjs";
import { HttpError } from "../sso/sso.mjs";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export class StepUp {
  constructor(cfg, now = () => Date.now()) {
    this.cfg = cfg;
    this.now = now;
  }
  get enabled() {
    return this.cfg.stepup.enabled;
  }
  issue(unifiedId, scope = "admin") {
    const exp = Math.floor(this.now() / 1000) + this.cfg.stepup.ttlSec,
      body = b64({ u: unifiedId, exp, s: scope });
    return {
      grant: `${body}.${hmacHex(this.cfg.secrets.stepup, body)}`,
      expires_at: new Date(exp * 1000).toISOString(),
      ttl_sec: this.cfg.stepup.ttlSec,
    };
  }
  verify(grant, unifiedId, scope = "admin") {
    const [body, mac] = String(grant || "").split(".");
    if (!body || !mac || !safeEq(hmacHex(this.cfg.secrets.stepup, body), mac)) return false;
    let c;
    try {
      c = JSON.parse(Buffer.from(body, "base64url").toString());
    } catch {
      return false;
    }
    return (
      c.u === unifiedId &&
      c.s === scope &&
      Number.isFinite(c.exp) &&
      c.exp > Math.floor(this.now() / 1000)
    );
  }
  /** Throws 403 step_up_required unless step-up is off or the request carries a valid, fresh grant for this identity. */
  require(req, principal, scope = "admin") {
    if (!this.enabled) return;
    if (!this.verify(req.headers["x-mau-stepup"], principal.unified_id, scope))
      throw new HttpError(403, "recent re-authentication required for this action", {
        code: "step_up_required",
        how: "POST /api/v1/integration/auth/step-up",
      });
  }
}
