import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const RISK = {
  21: ["ftp", "cleartext credentials: use SFTP/FTPS", 6],
  23: ["telnet", "cleartext remote shell: replace with SSH", 9],
  25: ["smtp", "open relay risk: restrict and require auth", 4],
  69: ["tftp", "unauthenticated file transfer", 7],
  111: ["rpcbind", "RPC exposed: block at the perimeter", 6],
  135: ["msrpc", "Windows RPC: never expose", 8],
  139: ["netbios", "legacy SMB/NetBIOS", 8],
  445: ["smb", "SMB on a reachable network: lateral movement and ransomware path", 9],
  512: ["rexec", "r-services: no encryption", 9],
  513: ["rlogin", "r-services: no encryption", 9],
  514: ["rsh", "r-services: no encryption", 9],
  1433: ["mssql", "database exposed: restrict to app servers", 8],
  3306: ["mysql", "database exposed: restrict to app servers", 8],
  3389: ["rdp", "RDP exposed: top ransomware entry; use VPN + MFA", 9],
  5432: ["postgresql", "database exposed: restrict to app servers", 8],
  5900: ["vnc", "remote desktop often weakly authenticated", 8],
  6379: ["redis", "often unauthenticated: bind to localhost", 9],
  9200: ["elasticsearch", "often unauthenticated: bind to localhost", 8],
  27017: ["mongodb", "often unauthenticated: bind to localhost", 9],
};
export default svc({
  id: "CYB-204",
  lab: "CYBLAB",
  title: "Port-scan result analyser: nmap-format parsing, exposure scoring & default-deny rule set",
  summary:
    'Parses nmap-style "PORT STATE SERVICE VERSION" output you already hold (it never scans anything), scores each open service by exposure risk, matches versions against an advisory list you supply, flags stale or unexpected services against an allow-list and emits the minimal default-deny firewall rule set.',
  fields: [
    f(
      "scanOutput",
      "area",
      "Nmap scan report for 10.0.0.15\nPORT      STATE    SERVICE      VERSION\n22/tcp    open     ssh          OpenSSH 7.4\n23/tcp    open     telnet\n80/tcp    open     http         Apache httpd 2.4.62\n445/tcp   open     microsoft-ds\n3306/tcp  open     mysql        MySQL 8.0.36\n8080/tcp  filtered http-proxy\n\nNmap scan report for 10.0.0.20\nPORT     STATE SERVICE VERSION\n21/tcp   open  ftp     vsftpd 2.3.4\n443/tcp  open  https   nginx 1.24.0",
    ),
    f("allowPorts", "json", { "10.0.0.15": [22, 80], "10.0.0.20": [443] }),
    f("advisories", "json", {
      "vsftpd 2.3.4": "this exact release shipped with a backdoor: remove it",
      "OpenSSH 7.4": "old release: upgrade to a supported version",
    }),
  ],
  run(i) {
    const hosts = {};
    let cur = null;
    for (const line of String(i.scanOutput).split("\n")) {
      const h = /^Nmap scan report for (\S+)/.exec(line.trim());
      if (h) {
        cur = h[1];
        hosts[cur] = [];
        continue;
      }
      const m = /^(\d+)\/(tcp|udp)\s+(open|closed|filtered|open\|filtered)\s+(\S+)\s*(.*)$/.exec(
        line.trim(),
      );
      if (m) {
        need(cur, 'port line before any "Nmap scan report for <host>" line');
        hosts[cur].push({
          port: +m[1],
          proto: m[2],
          state: m[3],
          service: m[4],
          version: m[5].trim(),
        });
      }
    }
    need(Object.keys(hosts).length, "no hosts parsed: paste nmap output");
    const out = Object.entries(hosts)
      .map(([host, ports]) => {
        const open = ports.filter((p) => p.state === "open"),
          allow = (i.allowPorts[host] || []).map(Number),
          findings = open
            .map((p) => {
              const r = RISK[p.port],
                adv = Object.entries(i.advisories).find(([k]) => p.version.includes(k)),
                unexpected = !allow.includes(p.port);
              const base = r ? r[2] : unexpected ? 3 : 1;
              const score = Math.min(10, base + (adv ? 3 : 0) + (unexpected && r ? 1 : 0));
              return {
                port: `${p.port}/${p.proto}`,
                service: p.service,
                version: p.version || "unknown (run version detection)",
                score,
                ...(r ? { why: r[1] } : {}),
                ...(adv ? { advisory: adv[1] } : {}),
                unexpected,
              };
            })
            .sort((a, b) => b.score - a.score);
        const score = Math.min(100, findings.reduce((s, x) => s + x.score ** 1.5, 0) | 0);
        return {
          host,
          openPorts: open.length,
          filteredPorts: ports.filter((p) => p.state === "filtered").length,
          exposureScore: score,
          rating: score >= 60 ? "CRITICAL" : score >= 30 ? "HIGH" : score >= 10 ? "MEDIUM" : "LOW",
          findings,
          firewallRules: [
            ...allow.map((p) => `permit tcp any host ${host} eq ${p}`),
            `deny ip any host ${host} log`,
          ],
        };
      })
      .sort((a, b) => b.exposureScore - a.exposureScore);
    return {
      hostsAnalysed: out.length,
      worstHost: out[0].host,
      hosts: out,
      scope: "Analysis of supplied scan output only. Scan only systems you are authorised to test.",
    };
  },
});
