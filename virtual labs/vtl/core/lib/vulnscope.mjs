// Authorised, NON-INTRUSIVE security assessment: engagement/scope rules + TCP connect, banner, HTTP header and TLS certificate checks.
// No exploitation, no credential guessing, no payloads, no denial-of-service. Targets must be inside the signed scope and (by default) in lab address ranges.
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import dns from "node:dns/promises";
import { VErr } from "../util.mjs";
export const DEFAULT_PORTS = [21, 22, 23, 25, 80, 443, 3306, 5432, 6379, 8080, 8443, 27017];
export const CHECKS = ["tcp-connect", "banner", "http-headers", "tls-info"];
const ip2n = (ip) => ip.split(".").reduce((a, b) => a * 256 + +b, 0),
  isV4 = (s) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split(".").every((x) => +x <= 255);
export const inCidr = (ip, cidr) => {
  const [base, bits = "32"] = cidr.split("/");
  if (!isV4(base) || !isV4(ip) || +bits < 0 || +bits > 32) return false;
  const m = +bits === 0 ? 0 : (0xffffffff << (32 - +bits)) >>> 0;
  return (ip2n(ip) & m) >>> 0 === (ip2n(base) & m) >>> 0;
};
export const isLabIp = (ip) =>
  ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"].some((c) =>
    inCidr(ip, c),
  );
export const validScopeEntry = (t) =>
  /^[A-Za-z0-9.-]{1,100}$/.test(t) ||
  (/^\d+\.\d+\.\d+\.\d+\/\d{1,2}$/.test(t) && inCidr(t.split("/")[0], t));
export async function resolveTarget(t) {
  if (isV4(t)) return t;
  const r = await dns.lookup(t, { family: 4 }).catch(() => null);
  if (!r)
    throw new VErr(`cannot resolve ${t} to an IPv4 address (IPv6-only targets are not supported)`);
  return r.address;
}
export function matchesScope(ip, name, list) {
  return list.some((e) =>
    e.includes("/") ? inCidr(ip, e) : e === ip || e.toLowerCase() === String(name).toLowerCase(),
  );
}
// Decide whether a scan of `target` may proceed right now. Returns {ok, reasons[]}; the engagement must be APPROVED, inside its window, not revoked.
export function authorise(eng, ip, name, { now, checks, ports, env = process.env }) {
  const why = [];
  if (!eng) return { ok: false, reasons: ["no such engagement"] };
  if (eng.status === "REVOKED" || eng.status === "CLOSED") why.push(`engagement is ${eng.status}`);
  else if (eng.status !== "APPROVED")
    why.push(
      `engagement is ${eng.status}: it must be APPROVED by an administrator who did not create it`,
    );
  if (now < Date.parse(eng.window.start)) why.push(`the testing window opens ${eng.window.start}`);
  if (now > Date.parse(eng.window.end)) why.push(`the testing window closed ${eng.window.end}`);
  if (!matchesScope(ip, name, eng.scope)) why.push(`${name} (${ip}) is not in the signed scope`);
  if (matchesScope(ip, name, eng.exclusions)) why.push(`${name} (${ip}) is explicitly excluded`);
  if (!isLabIp(ip) && !(eng.external === true && env.VTL_ALLOW_EXTERNAL_SCANS === "1"))
    why.push(
      "only lab/private address ranges can be scanned from this server (external targets need the engagement flagged external AND VTL_ALLOW_EXTERNAL_SCANS=1 set by the server owner)",
    );
  for (const c of checks)
    if (!eng.allowedChecks.includes(c))
      why.push(`check "${c}" is not authorised for this engagement`);
  for (const p of ports)
    if (!eng.ports.includes(p)) why.push(`port ${p} is not authorised for this engagement`);
  return { ok: !why.length, reasons: why };
}
export function tcpProbe(host, port, { timeoutMs = 1500, banner = false, sendHead = false } = {}) {
  return new Promise((ok) => {
    const s = net.connect({ host, port });
    let done = false,
      buf = "";
    const fin = (r) => {
        if (!done) {
          done = true;
          s.destroy();
          ok(r);
        }
      },
      t = setTimeout(
        () =>
          fin({
            open: true,
            banner: buf.trim().slice(0, 200) || null,
            note: "connected, no banner",
          }),
        timeoutMs,
      );
    s.once("connect", () => {
      if (!banner) {
        clearTimeout(t);
        return fin({ open: true });
      }
      if (sendHead)
        s.write(`HEAD / HTTP/1.0\r\nHost: ${host}\r\nUser-Agent: VTL-assessment\r\n\r\n`);
    });
    s.on("data", (d) => {
      buf += d.toString("latin1");
      if (buf.length > 200 || /\n/.test(buf)) {
        clearTimeout(t);
        fin({ open: true, banner: buf.split(/\r?\n/)[0].slice(0, 200) });
      }
    });
    s.once("error", (e) => {
      clearTimeout(t);
      fin({ open: false, reason: e.code });
    });
    s.setTimeout(timeoutMs, () => {
      clearTimeout(t);
      fin({ open: false, reason: "timeout" });
    });
  });
}
export function httpAudit(host, port, { secure = false, timeoutMs = 3000 } = {}) {
  return new Promise((ok) => {
    const lib = secure ? tls : null;
    const req = http.request(
      {
        host,
        port,
        method: "GET",
        path: "/",
        timeout: timeoutMs,
        headers: { "user-agent": "VTL-assessment", connection: "close" },
        ...(secure
          ? {
              createConnection: (o) =>
                tls.connect({ ...o, servername: host, rejectUnauthorized: false }),
            }
          : {}),
      },
      (r) => {
        r.resume();
        ok({
          status: r.statusCode,
          headers: r.headers,
          setCookie: [].concat(r.headers["set-cookie"] || []),
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      ok({ error: "timeout" });
    });
    req.on("error", (e) => ok({ error: e.code || e.message }));
    req.end();
    void lib;
  });
}
export function tlsInfo(host, port, { timeoutMs = 3000 } = {}) {
  return new Promise((ok) => {
    const s = tls.connect(
      {
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      },
      () => {
        const c = s.getPeerCertificate(),
          proto = s.getProtocol(),
          cipher = s.getCipher();
        s.destroy();
        if (!c || !c.valid_to) return ok({ error: "no certificate presented" });
        const exp = Date.parse(c.valid_to),
          selfSigned =
            c.issuer && c.subject && JSON.stringify(c.issuer) === JSON.stringify(c.subject);
        ok({
          protocol: proto,
          cipher: cipher?.name,
          subject: c.subject?.CN || null,
          issuer: c.issuer?.CN || null,
          validTo: new Date(exp).toISOString(),
          daysLeft: Math.floor((exp - Date.now()) / 86400000),
          selfSigned: !!selfSigned,
          bits: c.bits || null,
        });
      },
    );
    s.on("error", (e) => ok({ error: e.code || e.message }));
    s.on("timeout", () => {
      s.destroy();
      ok({ error: "timeout" });
    });
  });
}
const BAD = [
  [
    /vsFTPd 2\.3\.4/i,
    "critical",
    "vsFTPd 2.3.4 contains a known backdoor (CVE-2011-2523)",
    "Upgrade vsftpd and verify the package source",
  ],
  [
    /OpenSSH[_ ]([1-6])\./i,
    "high",
    "OpenSSH older than 7.0: known vulnerabilities and weak defaults",
    "Upgrade OpenSSH to a supported release",
  ],
  [
    /Apache\/2\.2/i,
    "high",
    "Apache 2.2 reached end of life in 2018 and receives no security fixes",
    "Upgrade to Apache 2.4",
  ],
  [/nginx\/1\.(0|2|4|6|8|10|12)\./i, "medium", "Old nginx release", "Upgrade to a supported nginx"],
  [
    /Microsoft-IIS\/([1-7])\./i,
    "high",
    "IIS 7 or older is end of life",
    "Upgrade the Windows Server / IIS version",
  ],
  [/PHP\/[1-5]\./i, "high", "PHP 5 or older is end of life", "Upgrade to a supported PHP"],
  [
    /ProFTPD 1\.3\.[0-4]/i,
    "high",
    "Old ProFTPD with known remote vulnerabilities",
    "Upgrade ProFTPD",
  ],
];
const PORT_RULES = {
  21: [
    "medium",
    "FTP is open: credentials and data travel in clear text",
    "Use SFTP/FTPS or close the port",
  ],
  23: ["high", "Telnet is open: remote login in clear text", "Disable telnet, use SSH"],
  3389: ["medium", "RDP is reachable", "Restrict to a VPN or jump host"],
  445: ["medium", "SMB is reachable", "Restrict to the file-server VLAN"],
  3306: [
    "high",
    "MySQL/MariaDB is reachable from the scanning host",
    "Bind to localhost or restrict by firewall to the application servers",
  ],
  5432: [
    "high",
    "PostgreSQL is reachable from the scanning host",
    "Restrict listen_addresses and pg_hba.conf",
  ],
  6379: [
    "high",
    "Redis is reachable (often unauthenticated)",
    "Bind to localhost, require a password, firewall the port",
  ],
  27017: [
    "high",
    "MongoDB is reachable from the scanning host",
    "Enable authentication and restrict network access",
  ],
  1433: ["high", "SQL Server is reachable", "Restrict by firewall"],
};
export function findings({ ip, name, ports, http: h, tls: t, roles = {} }) {
  const f = [],
    add = (severity, title, detail, fix, where) =>
      f.push({ severity, title, detail, remediation: fix, where });
  for (const [p, r] of Object.entries(ports)) {
    if (!r.open) continue;
    const w = `${name}:${p}`;
    const role = roles[p] || p;
    if (PORT_RULES[role])
      add(
        PORT_RULES[role][0],
        PORT_RULES[role][1],
        `TCP ${p}${role !== p ? ` (treated as port ${role})` : ""} accepted a connection`,
        PORT_RULES[role][2],
        w,
      );
    if (r.banner) {
      for (const [re, sev, msg, fix] of BAD)
        if (re.test(r.banner))
          add(
            sev,
            msg,
            `service banner: "${r.banner}" (indicative: banners can be edited and distributions backport fixes)`,
            fix,
            w,
          );
    }
  }
  for (const [p, r] of Object.entries(h || {})) {
    if (r.error) continue;
    const w = `${name}:${p}`,
      H = r.headers,
      has = (k) => H[k] !== undefined;
    if (!has("x-content-type-options"))
      add(
        "low",
        "Missing X-Content-Type-Options",
        "browsers may MIME-sniff responses",
        "Send X-Content-Type-Options: nosniff",
        w,
      );
    if (!has("x-frame-options") && !/frame-ancestors/i.test(H["content-security-policy"] || ""))
      add(
        "medium",
        "Page can be framed (clickjacking)",
        "no X-Frame-Options or CSP frame-ancestors",
        "Send X-Frame-Options: DENY or CSP frame-ancestors",
        w,
      );
    if (!has("content-security-policy"))
      add(
        "low",
        "No Content-Security-Policy",
        "nothing limits where scripts load from",
        "Add a restrictive CSP",
        w,
      );
    if (r.secure && !has("strict-transport-security"))
      add(
        "medium",
        "HTTPS without HSTS",
        "browsers are not forced to keep using HTTPS",
        "Send Strict-Transport-Security",
        w,
      );
    if (!has("referrer-policy"))
      add(
        "low",
        "No Referrer-Policy",
        "URLs may leak in the Referer header",
        "Send Referrer-Policy: strict-origin-when-cross-origin",
        w,
      );
    const sv = `${H.server || ""} ${H["x-powered-by"] || ""}`.trim();
    if (sv) {
      for (const [re, sev, msg, fix] of BAD)
        if (re.test(sv)) add(sev, msg, `HTTP header discloses: "${sv}"`, fix, w);
      if (/\d+\.\d+/.test(sv))
        add(
          "info",
          "Software version disclosed in HTTP headers",
          `"${sv}"`,
          "Hide version numbers (ServerTokens Prod / server_tokens off)",
          w,
        );
    }
    if (!r.secure && p !== undefined && r.status === 200)
      add(
        "info",
        "Site served over plain HTTP",
        `port ${p} answers without TLS`,
        "Redirect to HTTPS",
        w,
      );
    for (const c of r.setCookie) {
      const miss = [
        !/;\s*secure/i.test(c) && r.secure ? "Secure" : null,
        !/;\s*httponly/i.test(c) ? "HttpOnly" : null,
        !/;\s*samesite/i.test(c) ? "SameSite" : null,
      ].filter(Boolean);
      if (miss.length)
        add(
          "medium",
          `Cookie "${c.split("=")[0]}" lacks ${miss.join(", ")}`,
          "weakens session protection",
          "Set Secure; HttpOnly; SameSite=Lax (or Strict)",
          w,
        );
    }
  }
  for (const [p, r] of Object.entries(t || {})) {
    if (r.error) continue;
    const w = `${name}:${p}`;
    if (r.daysLeft < 0)
      add(
        "high",
        "TLS certificate has expired",
        `expired ${-r.daysLeft} days ago (${r.validTo})`,
        "Renew the certificate",
        w,
      );
    else if (r.daysLeft < 30)
      add(
        "medium",
        "TLS certificate expires soon",
        `${r.daysLeft} days left`,
        "Renew before expiry; automate renewal",
        w,
      );
    if (r.selfSigned)
      add(
        "low",
        "Self-signed certificate",
        "browsers will warn and clients cannot verify the server",
        "Use a certificate from a trusted CA (Let's Encrypt)",
        w,
      );
    if (r.bits && r.bits < 2048)
      add(
        "high",
        `Weak certificate key (${r.bits} bits)`,
        "RSA below 2048 bits is breakable",
        "Reissue with a 2048+ bit RSA or ECDSA key",
        w,
      );
    if (/TLSv1(\.[01])?$/.test(r.protocol || ""))
      add(
        "high",
        `Obsolete protocol negotiated (${r.protocol})`,
        "TLS 1.0/1.1 are deprecated",
        "Allow TLS 1.2+ only",
        w,
      );
  }
  return f;
}
export const SEV = { critical: 10, high: 5, medium: 2, low: 1, info: 0 };
export const rate = (f) => {
  const s = f.reduce((a, x) => a + SEV[x.severity], 0),
    has = (v) => f.some((x) => x.severity === v);
  return {
    score: s,
    level: has("critical")
      ? "CRITICAL"
      : has("high")
        ? "HIGH"
        : s >= 6
          ? "MEDIUM"
          : s > 0
            ? "LOW"
            : "CLEAN",
  };
};
