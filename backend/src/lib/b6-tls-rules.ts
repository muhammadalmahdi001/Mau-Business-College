// B6 ICT-012 TLS and domain configuration status. Pure evaluation of what a TLS probe saw. No network here.
import { DAY } from "./b6-util.js";

export type Seen = {
  ok: boolean;
  protocol: string | null;
  issuer: string | null;
  subject: string | null;
  validFrom: Date | null;
  validTo: Date | null;
  altNames: string[];
  selfSigned: boolean;
  authorized: boolean;
  error: string | null;
};
export const WEAK_PROTOCOLS = ["SSLv2", "SSLv3", "TLSv1", "TLSv1.1"];
export const HOST_RE =
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$|^localhost$/i;
export const hostProblem = (h: string, port: number): string | null =>
  !HOST_RE.test(h.trim())
    ? "Enter a host name such as portal.example.ac.ke, without https:// or a path."
    : !Number.isInteger(port) || port < 1 || port > 65535
      ? "Port must be between 1 and 65535."
      : null;

/** Does the certificate cover this host name (exact or one-label wildcard)? */
export function hostMatches(host: string, names: string[]): boolean {
  const h = host.toLowerCase();
  return names.some((n) => {
    const x = n.toLowerCase();
    if (x === h) return true;
    if (x.startsWith("*.")) {
      const rest = x.slice(1);
      return (
        h.endsWith(rest) &&
        h.slice(0, h.length - rest.length).split(".").length === 1 &&
        h.length > rest.length
      );
    }
    return false;
  });
}
export const daysLeft = (to: Date | null, now: Date) =>
  to ? Math.floor((to.getTime() - now.getTime()) / DAY) : null;
export type Finding = { id: string; level: "fail" | "warn" | "ok"; text: string };
export function evaluate(
  host: string,
  s: Seen,
  warnDays: number,
  now: Date,
): {
  level: "fail" | "warn" | "ok";
  findings: Finding[];
  daysLeft: number | null;
  hostMatches: boolean | null;
} {
  const f: Finding[] = [];
  if (!s.ok)
    return {
      level: "fail",
      findings: [
        {
          id: "unreachable",
          level: "fail",
          text: s.error ?? "Could not complete a TLS handshake.",
        },
      ],
      daysLeft: null,
      hostMatches: null,
    };
  const dl = daysLeft(s.validTo, now);
  const match = hostMatches(host, s.altNames.length ? s.altNames : s.subject ? [s.subject] : []);
  if (dl === null)
    f.push({ id: "no_expiry", level: "fail", text: "The certificate has no end date." });
  else if (dl < 0)
    f.push({ id: "expired", level: "fail", text: `The certificate expired ${-dl} day(s) ago.` });
  else if (dl <= 7)
    f.push({ id: "expiring_now", level: "fail", text: `The certificate expires in ${dl} day(s).` });
  else if (dl <= warnDays)
    f.push({
      id: "expiring",
      level: "warn",
      text: `The certificate expires in ${dl} days. Renew it.`,
    });
  if (s.validFrom && s.validFrom.getTime() > now.getTime())
    f.push({ id: "not_yet", level: "fail", text: "The certificate is not valid yet." });
  if (!match)
    f.push({ id: "host", level: "fail", text: `The certificate does not cover ${host}.` });
  if (s.selfSigned)
    f.push({
      id: "self_signed",
      level: "fail",
      text: "The certificate is self-signed. Browsers will warn visitors.",
    });
  else if (!s.authorized)
    f.push({ id: "untrusted", level: "fail", text: "The certificate chain is not trusted." });
  if (s.protocol && WEAK_PROTOCOLS.includes(s.protocol))
    f.push({ id: "protocol", level: "fail", text: `${s.protocol} is outdated and insecure.` });
  else if (s.protocol === "TLSv1.2")
    f.push({
      id: "tls12",
      level: "warn",
      text: "TLS 1.2 is acceptable. Prefer TLS 1.3 where the host supports it.",
    });
  const level = f.some((x) => x.level === "fail")
    ? "fail"
    : f.some((x) => x.level === "warn")
      ? "warn"
      : "ok";
  if (!f.length)
    f.push({
      id: "good",
      level: "ok",
      text: `Valid for ${dl} more days on ${s.protocol ?? "TLS"}.`,
    });
  return { level, findings: f, daysLeft: dl, hostMatches: match };
}
/** A domain whose latest check is older than this is called stale. */
export const STALE_HOURS = 36;
export const stale = (at: Date | null, now: Date) =>
  !at || now.getTime() - at.getTime() > STALE_HOURS * 3_600_000;
