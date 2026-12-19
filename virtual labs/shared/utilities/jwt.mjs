// HS256 JWT minting/verification. Only HS256 is ever accepted (alg=none and algorithm confusion refused).
import { createHmac } from "node:crypto";
import { safeEq } from "./sig.mjs";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const fail = (m) => Object.assign(new Error(m), { status: 401 });
export const signJwt = (claims, secret) => {
  const h = b64({ alg: "HS256", typ: "JWT" }),
    p = b64(claims);
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
};
export function verifyJwt(
  token,
  secret,
  { issuer, audience, now = Date.now(), skewSec = 30 } = {},
) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw fail("malformed token");
  let head, pay;
  try {
    head = JSON.parse(Buffer.from(parts[0], "base64url"));
    pay = JSON.parse(Buffer.from(parts[1], "base64url"));
  } catch {
    throw fail("token is not valid base64url JSON");
  }
  if (head.alg !== "HS256") throw fail(`algorithm ${head.alg} refused`);
  if (
    !safeEq(
      createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`).digest("base64url"),
      parts[2],
    )
  )
    throw fail("signature invalid");
  const n = now / 1000;
  if (pay.exp === undefined || pay.exp + skewSec < n) throw fail("token expired");
  if (pay.nbf !== undefined && pay.nbf - skewSec > n) throw fail("token not yet valid");
  if (issuer && pay.iss !== issuer) throw fail("unexpected issuer");
  if (audience && ![].concat(pay.aud ?? []).includes(audience)) throw fail("audience mismatch");
  return pay;
}
