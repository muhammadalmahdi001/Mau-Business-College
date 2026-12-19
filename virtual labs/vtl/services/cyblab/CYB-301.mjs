import net from "node:net";
import http from "node:http";
import crypto from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need, forbid, sha } from "../../core/util.mjs";
import {
  DEFAULT_PORTS,
  CHECKS,
  authorise,
  resolveTarget,
  validScopeEntry,
  tcpProbe,
  httpAudit,
  tlsInfo,
  findings,
  rate,
  SEV,
  inCidr,
} from "../../core/lib/vulnscope.mjs";
const S = (ctx) => ctx.store.scope("pentest"),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  MAX_PROBES = 40,
  DELAY_MS = 60,
  TERMINAL = new Set(["REVOKED", "CLOSED"]);
export async function runScan({
  eng,
  name,
  ports,
  checks,
  roles = {},
  now,
  currentStatus = () => eng.status,
  delay = DELAY_MS,
}) {
  const ip = await resolveTarget(name),
    auth = authorise(eng, ip, name, { now, checks, ports });
  if (!auth.ok) return { allowed: false, reasons: auth.reasons };
  need(
    ports.length * checks.length <= MAX_PROBES * 2 && ports.length <= 20,
    `at most 20 ports and ${MAX_PROBES} probes per scan: split larger scans`,
  );
  const res = { ports: {}, http: {}, tls: {} };
  let probes = 0,
    aborted = null;
  for (const p of ports) {
    if (TERMINAL.has(currentStatus())) {
      aborted = `engagement became ${currentStatus()} during the scan: stopped immediately`;
      break;
    }
    if (probes++ >= MAX_PROBES) break;
    await sleep(delay);
    const isWeb = [80, 8080, 8000, 8008].includes(roles[p] || p),
      isTls = [443, 8443].includes(roles[p] || p);
    const r = await tcpProbe(ip, p, {
      banner: checks.includes("banner"),
      sendHead: isWeb && checks.includes("banner"),
    });
    res.ports[p] = r;
    if (!r.open) continue;
    if (checks.includes("http-headers") && (isWeb || isTls))
      res.http[p] = { ...(await httpAudit(ip, p, { secure: isTls })), secure: isTls };
    if (checks.includes("tls-info") && isTls) res.tls[p] = await tlsInfo(ip, p);
  }
  const fl = findings({ ip, name, ...res, roles }).sort(
    (a, b) => SEV[b.severity] - SEV[a.severity],
  );
  return {
    allowed: true,
    target: name,
    ip,
    aborted,
    probed: Object.keys(res.ports).length,
    open: Object.entries(res.ports)
      .filter(([, r]) => r.open)
      .map(([p, r]) => ({ port: +p, banner: r.banner || null })),
    findings: fl,
    rating: rate(fl),
    checks,
    ports,
  };
}
async function labServers() {
  const mk = (banner) =>
      new Promise((ok) => {
        const s = net.createServer((c) => {
          c.on("error", () => {});
          if (banner) c.write(banner);
          setTimeout(() => c.end(), 400);
        });
        s.listen(0, "127.0.0.1", () => ok({ s, port: s.address().port }));
      }),
    h = await new Promise((ok) => {
      const s = http.createServer((q, r) => {
        r.setHeader("Server", "Apache/2.2.15 (CentOS)");
        r.setHeader("Set-Cookie", "sid=abc123; Path=/");
        r.end("<html>lab</html>");
      });
      s.listen(0, "127.0.0.1", () => ok({ s, port: s.address().port }));
    });
  const [ftp, tel, redis] = await Promise.all([
    mk("220 (vsFTPd 2.3.4)\r\n"),
    mk("login: "),
    mk(""),
  ]);
  return {
    ftp,
    tel,
    redis,
    web: h,
    close: () =>
      Promise.all(
        [ftp, tel, redis, h].map(
          (x) =>
            new Promise((ok) => {
              x.s.close(ok);
              x.s.closeAllConnections?.();
            }),
        ),
      ),
  };
}
const view = (e) => ({
  id: e.id,
  client: e.client,
  status: e.status,
  signer: e.signer,
  scope: e.scope,
  exclusions: e.exclusions,
  ports: e.ports,
  allowedChecks: e.allowedChecks,
  window: e.window,
  external: e.external,
  authorisationRef: e.authorisationRef,
  authorisationVerified: e.authorisationVerified,
  createdBy: e.createdBy,
  approvedBy: e.approvedBy || null,
  scans: e.scans.length,
});
export default svc({
  id: "CYB-301",
  lab: "CYBLAB",
  title:
    "Authorised vulnerability assessment: signed scope, four-eyes approval, non-intrusive scanning and a findings report",
  summary:
    "A scanner that cannot be pointed at anything it was not authorised to touch. An engagement records the client, the signer, the authorisation document (and checks it against a signed ATT-301 e-signature if that is the reference), the exact targets, exclusions, ports and checks, and a testing window of at most 14 days; it must be submitted by one staff member and approved by a different administrator before any scan runs, and can be revoked at any moment (a running scan stops at the next probe). Scans only run inside the window, scope and ports, only against lab/private address ranges unless the server owner has separately enabled external scanning, rate-limited, and only with non-intrusive checks: TCP connect, banner read, HTTP security-header and cookie audit, TLS certificate review. Findings carry severity and remediation, are stored with the engagement and roll up into a client report. There is no exploitation, brute-forcing or payload delivery.",
  actor: "trainer",
  stateful: true,
  untested:
    "never run against a real third-party network or a real client engagement: the scope/approval/window/kill-switch rules and every check are exercised against intentionally weak services started on loopback (an FTP banner with a known-bad version, a Telnet-like port, a Redis-like port, an Apache 2.2 site with unsafe cookies) and, when openssl exists, a self-signed TLS server. Legal sign-off, the client's real authorisation letter and insurance are matters for people, not code.",
  fields: [
    f(
      "action",
      "text",
      "demo",
      "demo | create | submit | approve | revoke | close | scan | report | list | show",
      ["demo", "create", "submit", "approve", "revoke", "close", "scan", "report", "list", "show"],
    ),
    f("engagement", "text", ""),
    f("client", "text", "Example College ICT Lab"),
    f("signerName", "text", "Peter Mwangi Kamau"),
    f("signerEmail", "text", "p.kamau@example.ac.ke"),
    f(
      "authorisationRef",
      "text",
      "",
      "signed authorisation document reference (an ATT-301 request id is verified)",
    ),
    f("scope", "json", ["127.0.0.1"], "hostnames, IPs or CIDRs (not wider than /16)"),
    f("exclusions", "json", []),
    f("ports", "json", DEFAULT_PORTS),
    f("allowedChecks", "json", CHECKS),
    f("windowStart", "text", "", "ISO time (default now)"),
    f("windowHours", "number", 24, "length of the window, max 336"),
    f("external", "text", "no", "external targets (also needs the server flag)", ["no", "yes"]),
    f("target", "text", "127.0.0.1"),
    f("scanPorts", "json", [], "ports to scan (empty = all authorised)"),
    f("checks", "json", CHECKS),
    f(
      "portRoles",
      "json",
      {},
      "port → well-known port it stands for (service on a non-standard port)",
    ),
    f("reason", "text", ""),
  ],
  async run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const now = +ctx.now();
    if (i.action === "demo") {
      const lab = await labServers();
      try {
        const ports = [lab.ftp.port, lab.tel.port, lab.redis.port, lab.web.port],
          roles = {
            [lab.ftp.port]: 21,
            [lab.tel.port]: 23,
            [lab.redis.port]: 6379,
            [lab.web.port]: 80,
          },
          eng = {
            id: "demo",
            client: "Demo lab",
            status: "DRAFT",
            scope: ["127.0.0.1"],
            exclusions: ["127.0.0.9"],
            ports,
            allowedChecks: ["tcp-connect", "banner", "http-headers"],
            window: {
              start: new Date(now - 3600000).toISOString(),
              end: new Date(now + 3600000).toISOString(),
            },
            external: false,
          },
          tries = {},
          T = (label, r) => {
            tries[label] = r.allowed
              ? `ALLOWED: ${r.open.length} open port(s), ${r.findings.length} finding(s)`
              : `REFUSED: ${r.reasons.join(" | ")}`;
            return r;
          };
        T(
          "1 before approval",
          await runScan({
            eng,
            name: "127.0.0.1",
            ports: [ports[0]],
            checks: ["tcp-connect"],
            roles,
            now,
          }),
        );
        eng.status = "APPROVED";
        T(
          "2 out-of-scope host",
          await runScan({
            eng,
            name: "127.0.0.2",
            ports: [ports[0]],
            checks: ["tcp-connect"],
            roles,
            now,
          }),
        );
        T(
          "3 excluded host",
          await runScan({
            eng,
            name: "127.0.0.9",
            ports: [ports[0]],
            checks: ["tcp-connect"],
            roles,
            now,
          }),
        );
        T(
          "4 external address",
          await runScan({
            eng: { ...eng, scope: ["8.8.8.8"] },
            name: "8.8.8.8",
            ports: [ports[0]],
            checks: ["tcp-connect"],
            roles,
            now,
          }),
        );
        T(
          "5 check not authorised",
          await runScan({
            eng,
            name: "127.0.0.1",
            ports: [ports[0]],
            checks: ["tls-info"],
            roles,
            now,
          }),
        );
        T(
          "6 port not authorised",
          await runScan({
            eng,
            name: "127.0.0.1",
            ports: [22],
            checks: ["tcp-connect"],
            roles,
            now,
          }),
        );
        T(
          "7 outside the window",
          await runScan({
            eng,
            name: "127.0.0.1",
            ports: [ports[0]],
            checks: ["tcp-connect"],
            roles,
            now: now + 7200000,
          }),
        );
        const ok = T(
          "8 authorised scan",
          await runScan({
            eng,
            name: "127.0.0.1",
            ports,
            checks: ["tcp-connect", "banner", "http-headers"],
            roles,
            now,
          }),
        );
        let polls = 0;
        const kill = await runScan({
          eng,
          name: "127.0.0.1",
          ports,
          checks: ["tcp-connect"],
          roles,
          now,
          currentStatus: () => (++polls > 2 ? "REVOKED" : "APPROVED"),
        });
        tries["9 revoked mid-scan"] =
          `${kill.aborted}; probed ${kill.probed} of ${ports.length} ports`;
        return {
          gate: tries,
          assessment: {
            rating: ok.rating,
            open: ok.open.length,
            findings: ok.findings.map((x) => ({
              severity: x.severity,
              title: x.title,
              where: x.where.replace(/:\d+$/, ":<port>"),
              remediation: x.remediation,
            })),
          },
          safety: "Every refusal above happens before a single packet is sent to the target.",
        };
      } finally {
        await lab.close();
      }
    }
    if (i.action === "create") {
      need(
        i.client.length >= 3 &&
          i.signerName.length >= 3 &&
          /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.signerEmail),
        "client, signerName and a valid signerEmail are required",
      );
      need(
        i.authorisationRef.length >= 4,
        "authorisationRef: reference of the signed authorisation (letter/contract id or an ATT-301 request id)",
      );
      need(
        Array.isArray(i.scope) &&
          i.scope.length >= 1 &&
          i.scope.length <= 50 &&
          i.scope.every(validScopeEntry),
        "scope: 1-50 hostnames, IPv4 addresses or CIDRs",
      );
      for (const c of i.scope.filter((x) => x.includes("/")))
        need(+c.split("/")[1] >= 16, `${c} is too wide: scope may not be larger than a /16`);
      need(
        Array.isArray(i.exclusions) && i.exclusions.every(validScopeEntry),
        "exclusions invalid",
      );
      need(
        Array.isArray(i.ports) &&
          i.ports.length >= 1 &&
          i.ports.length <= 40 &&
          i.ports.every((p) => Number.isInteger(p) && p >= 1 && p <= 65535),
        "ports: 1-40 valid port numbers",
      );
      need(
        Array.isArray(i.allowedChecks) &&
          i.allowedChecks.length >= 1 &&
          i.allowedChecks.every((c) => CHECKS.includes(c)),
        `allowedChecks must be from ${CHECKS.join(", ")}`,
      );
      need(i.windowHours >= 1 && i.windowHours <= 336, "window: 1-336 hours (14 days maximum)");
      const start = i.windowStart ? Date.parse(i.windowStart) : now;
      need(!Number.isNaN(start), "windowStart is not a valid time");
      const signed = ctx.store.scope("esign").get(`req:${i.authorisationRef}`);
      const verified =
        signed?.status === "SIGNED"
          ? `signed electronically by ${signed.signature.body.signer} at ${signed.signature.body.signedAt}`
          : null;
      const id = `eng-${crypto.randomBytes(4).toString("hex")}`,
        e = {
          id,
          client: i.client,
          signer: { name: i.signerName, email: i.signerEmail },
          authorisationRef: i.authorisationRef,
          authorisationVerified: verified,
          scope: i.scope,
          exclusions: i.exclusions,
          ports: i.ports,
          allowedChecks: i.allowedChecks,
          window: {
            start: new Date(start).toISOString(),
            end: new Date(start + i.windowHours * 3600000).toISOString(),
          },
          external: i.external === "yes",
          status: "DRAFT",
          createdBy: ctx.user.id,
          createdAt: new Date(now).toISOString(),
          scans: [],
          log: [],
        };
      e.log.push({ at: e.createdAt, by: ctx.user.id, what: "created" });
      S(ctx).put(`eng:${id}`, e);
      ctx.audit("pentest.create", id, { client: i.client });
      return { ...view(e), next: "submit, then an administrator other than you must approve" };
    }
    if (i.action === "list")
      return {
        engagements: S(ctx)
          .keys("eng:")
          .map((k) => view(S(ctx).get(k))),
      };
    need(i.engagement, "engagement id required");
    const e = S(ctx).get(`eng:${i.engagement}`);
    need(e, `no such engagement ${i.engagement}`, undefined);
    const save = () => S(ctx).put(`eng:${e.id}`, e),
      mark = (what) => e.log.push({ at: new Date(now).toISOString(), by: ctx.user.id, what });
    if (i.action === "show") return { ...view(e), log: e.log };
    if (i.action === "submit") {
      need(e.status === "DRAFT", `engagement is ${e.status}`);
      forbid(e.createdBy === ctx.user.id, "Only the creator submits");
      e.status = "SUBMITTED";
      mark("submitted");
      save();
      return view(e);
    }
    if (i.action === "approve") {
      forbid(ctx.user.role === "admin", "Only an administrator can approve");
      forbid(
        e.createdBy !== ctx.user.id,
        "Four-eyes rule: you created this engagement, so someone else must approve it",
      );
      need(e.status === "SUBMITTED", `engagement is ${e.status}: it must be SUBMITTED`);
      need(Date.parse(e.window.end) > now, "the testing window has already ended");
      e.status = "APPROVED";
      e.approvedBy = ctx.user.id;
      mark("approved");
      save();
      ctx.audit("pentest.approve", e.id, {});
      return view(e);
    }
    if (i.action === "revoke" || i.action === "close") {
      need(!TERMINAL.has(e.status), `engagement is already ${e.status}`);
      e.status = i.action === "revoke" ? "REVOKED" : "CLOSED";
      mark(`${i.action}d: ${i.reason}`.slice(0, 200));
      save();
      ctx.audit(`pentest.${i.action}`, e.id, { reason: i.reason });
      return view(e);
    }
    if (i.action === "scan") {
      const ports = i.scanPorts.length ? i.scanPorts : e.ports,
        roles = Object.fromEntries(Object.entries(i.portRoles).map(([k, v]) => [+k, +v]));
      need(Array.isArray(ports) && ports.every(Number.isInteger), "scanPorts must be port numbers");
      const r = await runScan({
        eng: e,
        name: i.target,
        ports,
        checks: i.checks,
        roles,
        now,
        currentStatus: () => S(ctx).get(`eng:${e.id}`)?.status ?? "REVOKED",
      });
      ctx.audit(r.allowed ? "pentest.scan" : "pentest.scan.refused", e.id, {
        target: i.target,
        ports: ports.length,
        refused: r.allowed ? undefined : r.reasons[0],
      });
      if (!r.allowed) {
        mark(`scan of ${i.target} refused: ${r.reasons[0]}`);
        save();
        return r;
      }
      const fresh = S(ctx).get(`eng:${e.id}`);
      fresh.scans.push({
        at: new Date(now).toISOString(),
        by: ctx.user.id,
        target: i.target,
        ip: r.ip,
        checks: i.checks,
        ports,
        aborted: r.aborted,
        rating: r.rating,
        findings: r.findings,
      });
      fresh.log.push({
        at: new Date(now).toISOString(),
        by: ctx.user.id,
        what: `scanned ${i.target}: ${r.findings.length} finding(s), rating ${r.rating.level}${r.aborted ? " (aborted)" : ""}`,
      });
      S(ctx).put(`eng:${e.id}`, fresh);
      return r;
    }
    if (i.action === "report") {
      const all = e.scans.flatMap((s) => s.findings.map((x) => ({ ...x, target: s.target }))),
        by = (v) => all.filter((x) => x.severity === v).length,
        uniq = [...new Map(all.map((x) => [x.title + x.remediation, x])).values()].sort(
          (a, b) => SEV[b.severity] - SEV[a.severity],
        ),
        overall = rate(all);
      return {
        engagement: e.id,
        client: e.client,
        status: e.status,
        authorisation:
          e.authorisationVerified ||
          `reference ${e.authorisationRef} (not verified electronically)`,
        window: e.window,
        scans: e.scans.length,
        targets: [...new Set(e.scans.map((s) => s.target))],
        counts: {
          critical: by("critical"),
          high: by("high"),
          medium: by("medium"),
          low: by("low"),
          info: by("info"),
        },
        overallRisk: overall.level,
        executiveSummary: all.length
          ? `${e.scans.length} scan(s) of ${new Set(e.scans.map((s) => s.target)).size} target(s) found ${by("critical")} critical, ${by("high")} high and ${by("medium")} medium issues. ${overall.level === "CRITICAL" || overall.level === "HIGH" ? "Fix the critical and high items first: they are the ones an attacker would use." : "No critical or high issues were found; work through the medium and low items."}`
          : "No findings recorded yet.",
        topRemediations: uniq.slice(0, 10).map((x) => ({
          severity: x.severity,
          issue: x.title,
          fix: x.remediation,
          where: x.where,
        })),
        limitations:
          "Non-intrusive checks only: a clean report is not proof of security. Banner-based version findings are indicative.",
      };
    }
    need(false, "unknown action");
  },
});
