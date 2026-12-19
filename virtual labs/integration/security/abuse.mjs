// @ts-check
// INT-163 (PRD-SEC-11): abuse protection that sits in front of the integration API.
//   * size classes   - a login body has no business being megabytes; each route class gets its own cap
//   * slow requests  - a body that does not arrive within bodyTimeoutMs is cut off (408) instead of holding a socket
//   * source allow-lists - the event sources (vbl, vtl, portal) can be restricted to IP ranges (IPv4 CIDR or exact address)
//   * institution quotas - one institution flooding the ingest cannot starve the others (see gateway: per-institution limiter)
// Nothing here is on by default except the (generous) size classes, so a deployment that was valid before behaves the same.
import { HttpError } from "../sso/sso.mjs";

const v4 = (s) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.some((x) => x > 255)
    ? null
    : (((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]) >>> 0;
};
export const normaliseIp = (ip) => {
  let s = String(ip || "").trim();
  if (s.startsWith("::ffff:")) s = s.slice(7);
  return s;
};

/** True when `ip` is inside `rule` (an IPv4 CIDR such as 10.0.0.0/8, an exact IPv4, or an exact IPv6 text). Malformed rules never match. */
export function cidrMatch(ip, rule) {
  const addr = normaliseIp(ip),
    r = String(rule).trim();
  if (!r.includes("/")) return normaliseIp(r) === addr;
  const [base, bitsText] = r.split("/"),
    bits = +bitsText,
    a = v4(addr),
    b = v4(base);
  if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (a & mask) >>> 0 === (b & mask) >>> 0;
}

export class AbuseGuard {
  constructor(cfg) {
    this.cfg = cfg;
  }
  /** Which size class a request to /api/v1/integration/<path> belongs to. */
  classify(path, method) {
    const seg = path.split("/").filter(Boolean);
    if (seg[0] === "auth") return "auth";
    if (
      (seg[0] === "events" && method === "POST" && !seg[1]) ||
      (seg[0] === "ingest" && seg[1] === "vbl")
    )
      return "event";
    return "admin";
  }
  maxBytes(path, method) {
    const a = this.cfg.abuse,
      c = this.classify(path, method);
    return { auth: a.sizeAuth, event: a.sizeEvent, admin: a.sizeAdmin }[c];
  }
  /** Refuses a source whose address is outside its configured allow-list. A source without a list is unrestricted. */
  assertSourceAllowed(source, ip) {
    const rules = this.cfg.abuse.sourceAllow[source];
    if (!rules || !rules.length) return;
    if (!rules.some((r) => cidrMatch(ip, r)))
      throw new HttpError(403, `source "${source}" may not publish from this address`, {
        code: "source_address_refused",
      });
  }
}
