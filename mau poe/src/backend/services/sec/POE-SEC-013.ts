import { defineService, ensure, forbidden } from "../../core/service";
import { hmacHex, safeEqualHex } from "../../core/hash";
/** Short-lived, actor-bound, HMAC-signed download tokens. Secret must come from the host's secret store. */
type In =
  | { op: "sign"; secret: string; evidenceId: string; versionNo: number; ttlSec?: number }
  | { op: "verify"; secret: string; token: string; evidenceId: string };
export default defineService<
  In,
  { token?: string; expiresAt?: string; valid?: boolean; versionNo?: number }
>(
  {
    code: "POE-SEC-013",
    name: "Use short-lived, permission-checked download links where appropriate",
    roles: "any",
    covers: ["POE-SEC-018"],
  },
  (i, ctx) => {
    ensure(i.secret.length >= 32, "signing secret must be at least 32 characters");
    if (i.op === "sign") {
      const ttl = Math.min(i.ttlSec ?? 120, 900);
      const exp = Math.floor(ctx.now().getTime() / 1000) + ttl;
      const body = `${i.evidenceId}.${i.versionNo}.${ctx.actor.id}.${exp}`;
      return {
        token: `${Buffer.from(body).toString("hex")}.${hmacHex(i.secret, body)}`,
        expiresAt: new Date(exp * 1000).toISOString(),
      };
    }
    const [hex, sig] = i.token.split(".");
    if (!hex || !sig) return { valid: false };
    const body = String.fromCharCode(...(hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
    const [eid, ver, actor, exp] = body.split(".");
    if (!safeEqualHex(hmacHex(i.secret, body), sig)) return { valid: false };
    if (eid !== i.evidenceId) return { valid: false };
    if (actor !== ctx.actor.id) throw forbidden("link was issued to a different user");
    if (Number(exp) < Math.floor(ctx.now().getTime() / 1000)) return { valid: false };
    return { valid: true, versionNo: Number(ver) };
  },
);
