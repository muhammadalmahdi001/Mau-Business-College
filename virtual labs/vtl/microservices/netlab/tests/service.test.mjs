// End-to-end: boots the real NETLAB service on an ephemeral port and drives it over HTTP, WebSocket and through the core
// proxy. Nothing is mocked: every assertion is about what the simulated network actually did.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createNetlabApp } from "../app.mjs";
import { issueToken } from "../../_common/auth.mjs";
import { wsConnect } from "../../_common/ws.mjs";
import { attachNetlabProxy } from "../../../core/lib/svcproxy.mjs";
import { readPcap } from "../pcap.mjs";

const SECRET = "netlab-test-secret";
let app;
let base;
let tmp;
const users = {
  ana: { id: "ana", name: "Ana", role: "student" },
  ben: { id: "ben", name: "Ben", role: "student" },
  tom: { id: "tom", name: "Trainer Tom", role: "trainer" },
};
const tok = (u) => issueToken(SECRET, u, 3600);

async function call(user, method, p, body, { raw = false } = {}) {
  const res = await fetch(`${base}/api/v1/netlab${p}`, {
    method,
    headers: {
      ...(user ? { Authorization: `Bearer ${tok(user)}` } : {}),
      ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try {
    json = buf.length ? JSON.parse(buf.toString("utf8")) : null;
  } catch {
    json = null;
  }
  return { status: res.status, body: json, buf, headers: res.headers };
}
const ok = async (user, method, p, body) => {
  const r = await call(user, method, p, body);
  assert.ok(
    r.status >= 200 && r.status < 300,
    `${method} ${p} -> ${r.status} ${r.buf.toString().slice(0, 400)}`,
  );
  return r.body;
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "netlab-"));
  app = await createNetlabApp({
    dataDir: tmp,
    secret: SECRET,
    host: "127.0.0.1",
    port: 0,
    log: { info() {}, warn() {}, error() {} },
    apiBurst: 100000,
    apiRatePerSec: 100000,
    heavyBurst: 1000,
    heavyRatePerSec: 1000,
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("health is public; everything else needs a token", async () => {
  const h = await call(null, "GET", "/health");
  assert.equal(h.status, 200);
  assert.equal(h.body.service, "vtl-netlab");
  assert.equal((await call(null, "GET", "/projects")).status, 401);
  const junk = await fetch(`${base}/api/v1/netlab/projects`, {
    headers: { Authorization: "Bearer not.a.token" },
  });
  assert.equal(junk.status, 401);
});

test("catalogue lists templates, scenarios, faults and check types", async () => {
  const c = await ok(users.ana, "GET", "/catalogue");
  assert.ok(c.templates.length >= 12);
  assert.ok(c.scenarios.length >= 16);
  assert.ok(c.faults.some((f) => f.id === "wrong-gateway"));
  assert.ok(c.checkTypes.includes("reachable"));
  assert.ok(c.deviceKinds.includes("l3switch"));
});

test("learner builds a topology by hand, configures it through the CLI and pings across a router", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "Hand built" });
  const id = p.id;
  for (const [kind, name] of [
    ["router", "R1"],
    ["pc", "A"],
    ["pc", "B"],
  ])
    await ok(users.ana, "POST", `/projects/${id}/devices`, { kind, name, x: 50, y: 60 });
  await ok(users.ana, "POST", `/projects/${id}/links`, {
    a: "R1",
    aIfc: "Gi0/0",
    b: "A",
    bIfc: "Ethernet0",
  });
  await ok(users.ana, "POST", `/projects/${id}/links`, {
    a: "R1",
    aIfc: "Gi0/1",
    b: "B",
    bIfc: "Ethernet0",
  });
  const cli1 = await ok(users.ana, "POST", `/projects/${id}/devices/R1/cli`, {
    lines: [
      "enable",
      "configure terminal",
      "interface Gi0/0",
      "ip address 10.0.1.1 255.255.255.0",
      "no shutdown",
      "exit",
      "interface Gi0/1",
      "ip address 10.0.2.1 255.255.255.0",
      "no shutdown",
      "end",
      "show ip interface brief",
    ],
  });
  assert.match(cli1.output, /GigabitEthernet0\/0\s+10\.0\.1\.1\s+YES\s+manual\s+up\s+up/);
  assert.equal(cli1.mode, "priv");
  await ok(users.ana, "PUT", `/projects/${id}/devices/A/host`, {
    ip: "10.0.1.10",
    len: 24,
    gateway: "10.0.1.1",
  });
  await ok(users.ana, "PUT", `/projects/${id}/devices/B/host`, {
    ip: "10.0.2.10",
    len: 24,
    gateway: "10.0.2.1",
  });
  const ping = await ok(users.ana, "POST", `/projects/${id}/ops/ping`, {
    from: "A",
    to: "10.0.2.10",
    count: 3,
  });
  assert.equal(ping.result.stats.received, 3);
  assert.match(ping.text, /3 packets transmitted, 3 received, 0% packet loss/);
  // TTL decremented by exactly one router
  assert.equal(ping.result.results[0].ttl, 63);
  assert.ok(ping.trace.some((e) => e.kind === "arp"));
  assert.ok(ping.trace.some((e) => e.kind === "forward" && /route C 10\.0\.2\.0\/24/.test(e.msg)));
  // the CLI session is persisted: still privileged mode in a later request
  const again = await ok(users.ana, "POST", `/projects/${id}/devices/R1/cli`, { line: "show arp" });
  assert.equal(again.mode, "priv");
  assert.match(again.output, /10\.0\.1\.10/);
  // an invalid command gets the IOS error, not an HTTP error
  const typo = await ok(users.ana, "POST", `/projects/${id}/devices/R1/cli`, {
    line: "shwo ip route",
  });
  assert.match(typo.output, /Invalid input/);
});

test("scenario flow: start, grade (fail), hint (penalty), fix through the CLI, grade (pass), progress and leaderboard", async () => {
  const p = await ok(users.ana, "POST", "/scenarios/N01-first-contact/start", {});
  const id = p.id;
  assert.ok(p.scenario.faults.length === 1);
  assert.equal(p.scenario.lastGrade, null);
  const g1 = await ok(users.ana, "POST", `/projects/${id}/grade`);
  assert.equal(g1.passedAll, false);
  assert.ok(g1.results.find((r) => r.id === "o1").passed === false);
  const h = await ok(users.ana, "POST", `/projects/${id}/hint`);
  assert.equal(h.number, 1);
  assert.equal(h.penaltyPct, 5);
  // students cannot read the solution
  assert.equal((await call(users.ana, "GET", `/projects/${id}/solution`)).status, 403);
  const sol = await ok(users.tom, "GET", `/projects/${id}/solution?owner=ana`);
  assert.ok(sol.solution.length >= 1 && sol.causes.length === 1);
  // PC1 shows the wrong gateway; fix it
  const before = await ok(users.ana, "POST", `/projects/${id}/devices/PC1/cli`, {
    line: "ping -c 1 192.168.20.50",
  });
  assert.match(before.output, /100% packet loss|Unreachable|unreachable/i);
  await ok(users.ana, "POST", `/projects/${id}/devices/PC1/cli`, {
    line: "ip gateway 192.168.10.1",
  });
  const g2 = await ok(users.ana, "POST", `/projects/${id}/grade`);
  assert.equal(g2.passedAll, true);
  assert.equal(g2.penaltyPct, 5);
  assert.ok(g2.finalScore < g2.max && g2.finalScore > 0, "one hint costs 5% of the score");
  const prog = await ok(users.ana, "GET", "/progress");
  assert.equal(prog.completed, 1);
  const stats = await ok(users.tom, "GET", "/admin/scenarios/N01-first-contact/stats");
  assert.equal(stats.solved, 1);
  assert.equal(stats.leaderboard[0].learner, "ana");
});

test("privacy: learners cannot see or change each other's projects, staff can see all", async () => {
  const list = await ok(users.ben, "GET", "/projects");
  assert.equal(list.projects.length, 0);
  const anas = await ok(users.ana, "GET", "/projects");
  const pid = anas.projects[0].id;
  assert.equal((await call(users.ben, "GET", `/projects/${pid}`)).status, 404);
  assert.equal((await call(users.ben, "GET", `/projects/${pid}?owner=ana`)).status, 403);
  assert.equal((await call(users.ben, "DELETE", `/projects/${pid}?owner=ana`)).status, 403);
  const seen = await ok(users.tom, "GET", `/projects/${pid}?owner=ana`);
  assert.equal(seen.owner, "ana");
  const staffList = await ok(users.tom, "GET", "/projects?owner=ana");
  assert.ok(staffList.projects.length >= 2);
});

test("capture: a ping leaves a pcap that Wireshark could read, with the right frames, and the analyser agrees", async () => {
  const p = await ok(users.ben, "POST", "/projects", {
    name: "Capture me",
    template: "two-lan-router",
  });
  const r = await ok(users.ben, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "192.168.20.11",
    count: 2,
    capture: true,
  });
  assert.ok(r.capture && r.capture.packets > 4);
  const caps = await ok(users.ben, "GET", `/projects/${p.id}/captures`);
  assert.equal(caps.captures.length, 1);
  const pcap = await call(users.ben, "GET", `/projects/${p.id}/captures/${r.capture.id}/pcap`);
  assert.equal(pcap.status, 200);
  assert.equal(pcap.headers.get("content-type"), "application/vnd.tcpdump.pcap");
  assert.equal(pcap.buf.readUInt32LE(0), 0xa1b2c3d4);
  const parsed = readPcap(pcap.buf);
  assert.equal(parsed.packets.length, r.capture.packets);
  assert.ok(parsed.packets.some((x) => x.frame.payload.kind === "arp"));
  assert.ok(
    parsed.packets.some(
      (x) => x.frame.payload.kind === "ip" && x.frame.payload.payload.kind === "icmp",
    ),
  );
  assert.ok(
    parsed.packets.every(
      (x) => x.frame.payload.kind !== "ip" || x.frame.payload.headerChecksumOk === true,
    ),
    "every IPv4 header checksum on the wire is valid",
  );
  const icmp = await ok(
    users.ben,
    "GET",
    `/projects/${p.id}/captures/${r.capture.id}/packets?filter=icmp`,
  );
  assert.ok(icmp.total >= 4);
  assert.ok(icmp.packets.every((x) => x.protocol === "ICMP"));
  const notArp = await ok(
    users.ben,
    "GET",
    `/projects/${p.id}/captures/${r.capture.id}/packets?filter=${encodeURIComponent("!arp && ip.addr==192.168.20.11")}`,
  );
  assert.ok(notArp.packets.every((x) => x.protocol !== "ARP"));
  const an = await ok(users.ben, "GET", `/projects/${p.id}/captures/${r.capture.id}/analysis`);
  assert.ok(an.hierarchy.find((h) => h.protocol === "ICMP"));
  assert.equal(an.anomalies.filter((a) => a.type === "bad-ip-checksum").length, 0);
  // the stateless upload analyser reads the same file
  const up = await call(users.ben, "POST", "/pcap/analyse", pcap.buf, { raw: true });
  assert.equal(up.status, 200);
  assert.equal(up.body.packets, r.capture.packets);
  assert.equal(
    (
      await call(users.ben, "POST", "/pcap/analyse", Buffer.from("not a pcap file at all, sorry"), {
        raw: true,
      })
    ).status,
    422,
  );
  assert.equal(
    (await call(users.ana, "GET", `/projects/${p.id}/captures/${r.capture.id}/pcap?owner=ben`))
      .status,
    403,
  );
});

test("tables, control plane and path views reflect the converged network", async () => {
  const p = await ok(users.ana, "POST", "/projects", {
    name: "OSPF view",
    template: "ospf-triangle",
  });
  const routes = await ok(users.ana, "GET", `/projects/${p.id}/devices/R1/tables/routes`);
  const r3 = routes.routes.find((r) => r.prefix === "192.168.3.0/24");
  assert.equal(r3.code, "O");
  assert.equal(r3.metric, 2);
  const ospf = await ok(users.ana, "GET", `/projects/${p.id}/devices/R1/tables/ospf`);
  assert.equal(ospf.neighbors.length, 2);
  assert.ok(ospf.neighbors.every((n) => n.state.startsWith("FULL")));
  assert.equal(ospf.routerId, "1.1.1.1");
  const ctl = await ok(users.ana, "GET", `/projects/${p.id}/control`);
  assert.ok(ctl.ospf.lsdb["0"].routers.length === 3);
  const path = await ok(users.ana, "GET", `/projects/${p.id}/path?from=PC1&to=192.168.3.10`);
  assert.deepEqual(path.path.slice(0, 2), ["PC1", "R1"]);
  assert.ok(path.reached);
  // device GET never mutates the project
  const before = await ok(users.ana, "GET", `/projects/${p.id}`);
  await ok(users.ana, "GET", `/projects/${p.id}/devices/R1`);
  const after = await ok(users.ana, "GET", `/projects/${p.id}`);
  assert.equal(after.updatedAt, before.updatedAt);
  assert.equal(
    (await call(users.ana, "GET", `/projects/${p.id}/devices/R1/tables/bogus`)).status,
    404,
  );
});

test("breaking a link reroutes OSPF; failure-impact reports it; snapshots restore the old world", async () => {
  const p = await ok(users.ana, "POST", "/projects", {
    name: "Failover",
    template: "ospf-triangle",
  });
  const snap = await ok(users.ana, "POST", `/projects/${p.id}/snapshots`, { label: "before" });
  const impact = await ok(users.ana, "POST", `/projects/${p.id}/analysis/failure-impact`, {
    link: "L1",
  });
  assert.equal(impact.lost.length, 0, "triangle survives one link failure");
  assert.ok(impact.routeChanges.length > 0);
  const t = await ok(users.ana, "GET", `/projects/${p.id}`);
  const linkId = t.topology.links.find((l) => l.a.dev === "R1" && l.b.dev === "R3").id;
  await ok(users.ana, "PATCH", `/projects/${p.id}/links/${linkId}`, { up: false });
  const routes = await ok(users.ana, "GET", `/projects/${p.id}/devices/R1/tables/routes`);
  const via = routes.routes.find((r) => r.prefix === "192.168.3.0/24");
  assert.equal(via.metric, 3, "cost rises from 2 to 3 when the direct link is gone");
  assert.equal(via.nextHops[0].ip, "10.1.12.2");
  const ping = await ok(users.ana, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "192.168.3.10",
    count: 1,
  });
  assert.equal(ping.result.stats.received, 1);
  const diff = await ok(users.ana, "GET", `/projects/${p.id}/diff?from=${snap.id}`);
  assert.equal(diff.linksRemoved.length, 1);
  await ok(users.ana, "POST", `/projects/${p.id}/snapshots/${snap.id}/restore`);
  const back = await ok(users.ana, "GET", `/projects/${p.id}/devices/R1/tables/routes`);
  assert.equal(back.routes.find((r) => r.prefix === "192.168.3.0/24").metric, 2);
});

test("config push: preview shows the diff and dangerous commands; apply rejects bad lines with details", async () => {
  const p = await ok(users.ana, "POST", "/projects", {
    name: "Config",
    template: "two-lan-router",
  });
  const prev = await ok(users.ana, "POST", `/projects/${p.id}/devices/R1/config`, {
    preview: true,
    text: "hostname EDGE1\nreload\ninterface GigabitEthernet0/0\n description uplink\n",
  });
  assert.ok(prev.commands.includes("hostname EDGE1"));
  assert.ok(prev.warnings.some((w) => /reboots/.test(w.why)));
  const bad = await call(users.ana, "POST", `/projects/${p.id}/devices/R1/config`, {
    text: "interface Gi0/0\n ip address 10.0.0.1 255.0.255.0\n ip address 192.168.10.1 255.255.255.0\n",
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.details.errors.length, 1);
  assert.match(bad.body.details.errors[0].error, /contiguous/);
  const good = await ok(users.ana, "POST", `/projects/${p.id}/devices/R1/config`, {
    text: "hostname EDGE1\ninterface GigabitEthernet0/0\n description uplink\n",
  });
  assert.equal(good.applied, 3);
  const rc = await ok(users.ana, "GET", `/projects/${p.id}/devices/R1/running-config`);
  assert.match(rc.text, /hostname EDGE1/);
  assert.match(rc.text, / description uplink/);
});

test("structured interface editing goes through the same validation as the CLI", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "Iface", template: "two-lan-router" });
  const good = await ok(
    users.ana,
    "PUT",
    `/projects/${p.id}/devices/R1/interfaces/${encodeURIComponent("Gi0/2")}`,
    { ip: "172.16.0.1", len: 30, shutdown: false, description: "spare" },
  );
  assert.equal(good.interface.len, 30);
  const clash = await call(
    users.ana,
    "PUT",
    `/projects/${p.id}/devices/R1/interfaces/${encodeURIComponent("Gi0/3")}`,
    { ip: "172.16.0.2", len: 30, shutdown: false },
  );
  assert.equal(clash.status, 422);
  assert.match(clash.body.details.errors[0].error, /overlaps/);
  assert.equal(
    (
      await call(
        users.ana,
        "PUT",
        `/projects/${p.id}/devices/R1/interfaces/${encodeURIComponent("Gi0/3")}`,
        { bogus: 1 },
      )
    ).status,
    422,
  );
});

test("operations: tcp/http, dns, dhcp, traceroute with their own validation", async () => {
  const web = await ok(users.ana, "POST", "/projects", {
    name: "Services",
    template: "dns-services",
  });
  const dns = await ok(users.ana, "POST", `/projects/${web.id}/ops/dns`, {
    from: "CLIENT1",
    name: "intranet.mau.test",
  });
  assert.deepEqual(dns.result.addresses, ["192.168.20.80"]);
  assert.equal(dns.result.answers[0].type, 5, "CNAME first, then the A record");
  const nx = await ok(users.ana, "POST", `/projects/${web.id}/ops/dns`, {
    from: "CLIENT1",
    name: "nope.mau.test",
  });
  assert.equal(nx.result.status, "nxdomain");
  const http1 = await ok(users.ana, "POST", `/projects/${web.id}/ops/tcp`, {
    from: "CLIENT1",
    to: "www.mau.test",
    port: 80,
    http: true,
  });
  assert.equal(http1.result.http.status, 200);
  const refused = await ok(users.ana, "POST", `/projects/${web.id}/ops/tcp`, {
    from: "CLIENT1",
    to: "192.168.20.80",
    port: 8080,
  });
  assert.equal(refused.result.state, "refused");
  const tr = await ok(users.ana, "POST", `/projects/${web.id}/ops/traceroute`, {
    from: "CLIENT1",
    to: "192.168.20.80",
  });
  assert.equal(tr.result.hops.length, 2);
  assert.equal(tr.result.hops[0].address, "192.168.10.1");
  assert.equal(
    (
      await call(users.ana, "POST", `/projects/${web.id}/ops/ping`, {
        from: "CLIENT1",
        to: "192.168.20.80",
        count: 500,
      })
    ).status,
    400,
  );
  assert.equal((await call(users.ana, "POST", `/projects/${web.id}/ops/bogus`, {})).status, 404);
  assert.equal(
    (
      await call(users.ana, "POST", `/projects/${web.id}/ops/ping`, {
        from: "NOPE",
        to: "192.168.20.80",
      })
    ).status,
    404,
  );
  const nat = await ok(users.ana, "POST", "/projects", { name: "NAT", template: "nat-edge" });
  const lease = await ok(users.ana, "POST", `/projects/${nat.id}/ops/dhcp`, { host: "PC1" });
  assert.equal(lease.result.status, "bound");
  assert.match(lease.result.lease.ip, /^192\.168\.1\.2\d$/);
  const web2 = await ok(users.ana, "POST", `/projects/${nat.id}/ops/tcp`, {
    from: "PC1",
    to: "203.0.113.80",
    port: 80,
    http: true,
  });
  assert.equal(web2.result.http.status, 200);
  const trans = await ok(users.ana, "GET", `/projects/${nat.id}/devices/EDGE/tables/nat`);
  assert.equal(trans.translations.length, 1);
  assert.match(trans.translations[0].insideGlobal, /^198\.51\.100\.2:/);
});

test("layer 2 security exercises: ARP spoofing succeeds until DAI is on; MAC flooding is stopped by port security", async () => {
  const p = await ok(users.ana, "POST", "/projects", {
    name: "L2 attack lab",
    template: "two-lan-router",
  });
  // PC2 pretends to be the gateway
  await ok(users.ana, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "192.168.10.1",
    count: 1,
  });
  const spoof = await ok(users.ana, "POST", `/projects/${p.id}/ops/arp-announce`, {
    host: "PC2",
    claim: "192.168.10.1",
  });
  assert.ok(spoof.result.poisonedCaches.some((c) => c.device === "PC1"));
  await ok(users.ana, "POST", `/projects/${p.id}/devices/SW1/cli`, {
    lines: [
      "enable",
      "configure terminal",
      "ip dhcp snooping vlan 1",
      "ip arp inspection vlan 1",
      "interface Gi0/1",
      "ip arp inspection trust",
    ],
  });
  const spoof2 = await ok(users.ana, "POST", `/projects/${p.id}/ops/arp-announce`, {
    host: "PC2",
    claim: "192.168.10.1",
  });
  assert.equal(spoof2.result.poisonedCaches.length, 0);
  assert.ok(spoof2.result.blockedBy.length >= 1);
  // MAC flooding
  const flood1 = await ok(users.ana, "POST", `/projects/${p.id}/ops/mac-flood`, {
    host: "PC1",
    count: 40,
    dryRun: true,
  });
  assert.ok(flood1.result.macAddressesLearned >= 40);
  await ok(users.ana, "POST", `/projects/${p.id}/devices/SW1/cli`, {
    lines: ["interface Fa0/1", "switchport port-security", "switchport port-security maximum 2"],
  });
  const flood2 = await ok(users.ana, "POST", `/projects/${p.id}/ops/mac-flood`, {
    host: "PC1",
    count: 40,
  });
  assert.equal(flood2.result.portErrDisabled, true);
  assert.ok(flood2.result.macAddressesLearned < 10);
  const status = await ok(users.ana, "POST", `/projects/${p.id}/devices/SW1/cli`, {
    lines: ["end", "show interfaces status"],
  });
  assert.match(status.output, /Fa0\/1.*err-disabled/);
});

test("a forwarding loop with STP disabled is detected as a storm; re-enabling STP fixes it", async () => {
  const sc = await ok(users.ana, "POST", "/scenarios/N13-storm/start", {});
  const r = await ok(users.ana, "POST", `/projects/${sc.id}/ops/ping`, {
    from: "PC1",
    to: "192.168.0.3",
    count: 1,
    dryRun: true,
  });
  assert.ok(r.summary.aborted, "the event budget stops the storm");
  assert.ok(r.summary.loops.length >= 1);
  const health = await ok(users.ana, "GET", `/projects/${sc.id}/analysis/health`);
  assert.ok(health.issues.some((i) => i.source === "stp" && i.severity === "error"));
  await ok(users.tom, "POST", `/projects/${sc.id}/solve?owner=ana`);
  const g = await ok(users.ana, "POST", `/projects/${sc.id}/grade`);
  assert.equal(g.passedAll, true);
});

test("analysis: IPAM finds overlaps, VLSM plans, redundancy finds the single points of failure, lint finds the weak spots", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "Review", template: "campus-l3" });
  const lint = await ok(users.ana, "GET", `/projects/${p.id}/analysis/lint`);
  assert.ok(lint.findings.some((f) => f.code === "no-enable-secret"));
  assert.ok(lint.findings.some((f) => f.code === "native-vlan-1"));
  const red = await ok(users.ana, "GET", `/projects/${p.id}/analysis/redundancy`);
  assert.ok(
    red.singlePointsOfFailure.some((s) => s.device === "ACC1"),
    "ACC1 has one uplink and hosts behind it",
  );
  const ipam = await ok(users.ana, "GET", `/projects/${p.id}/analysis/ipam`);
  assert.ok(ipam.subnets.length >= 4);
  const reach = await ok(users.ana, "POST", `/projects/${p.id}/analysis/reachability`, {});
  assert.equal(reach.percent, 100);
  const vlsm = await ok(users.ana, "POST", "/vlsm", {
    base: "192.168.0.0/24",
    requirements: [
      { name: "Sales", hosts: 100 },
      { name: "Eng", hosts: 50 },
      { name: "Mgmt", hosts: 10 },
      { name: "WAN", hosts: 2 },
    ],
  });
  assert.deepEqual(
    vlsm.allocations.map((a) => a.prefix),
    ["192.168.0.0/25", "192.168.0.128/26", "192.168.0.192/28", "192.168.0.208/30"],
  );
  assert.equal(
    (
      await call(users.ana, "POST", "/vlsm", {
        base: "192.168.0.0/28",
        requirements: [{ name: "Big", hosts: 100 }],
      })
    ).status,
    422,
  );
});

test("stateless tools: subnet calculator, aggregation, ACL tester with shadow analysis, frame decoder", async () => {
  const s = await ok(users.ana, "POST", "/tools/subnet", { cidr: "172.16.5.77/20" });
  assert.equal(s.network, "172.16.0.0");
  assert.equal(s.broadcast, "172.16.15.255");
  assert.equal(s.usableHosts, 4094);
  assert.equal(s.wildcard, "0.0.15.255");
  const a = await ok(users.ana, "POST", "/tools/aggregate", {
    prefixes: ["10.0.0.0/24", "10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"],
  });
  assert.deepEqual(a.aggregated, ["10.0.0.0/22"]);
  const acl = await ok(users.ana, "POST", "/tools/acl-test", {
    rules:
      "permit tcp any any eq 80\ndeny ip 10.0.0.0 0.0.0.255 any\npermit tcp 10.0.0.0 0.0.0.255 any eq 443\npermit ip any any",
    packets: [
      { src: "10.0.0.5", dst: "8.8.8.8", proto: "tcp", dport: 80 },
      { src: "10.0.0.5", dst: "8.8.8.8", proto: "tcp", dport: 443 },
      { src: "10.9.9.9", dst: "8.8.8.8", proto: "udp", dport: 53 },
    ],
  });
  assert.deepEqual(
    acl.results.map((r) => r.action),
    ["permit", "deny", "permit"],
  );
  assert.ok(
    acl.analysis.findings.some((f) => /shadow/i.test(JSON.stringify(f))),
    "rule 3 is shadowed by rule 2",
  );
  const frame = await ok(users.ana, "POST", "/tools/frame-decode", {
    hex: "ffffffffffff 0200 0000 0001 0806 0001 0800 06 04 0001 020000000001 0a000001 000000000000 0a000002".replace(
      /\s/g,
      "",
    ),
  });
  assert.equal(frame.protocol, "ARP");
  assert.match(frame.summary, /who-has 10\.0\.0\.2 tell 10\.0\.0\.1/);
});

test("trainer views: overview, learners, audit chain; students are refused", async () => {
  const o = await ok(users.tom, "GET", "/admin/overview");
  assert.ok(o.users >= 2 && o.projects >= 5 && o.scenarioAttempts >= 1);
  const l = await ok(users.tom, "GET", "/admin/learners");
  assert.ok(l.learners.some((x) => x.id === "ana" && x.completed >= 1));
  const au = await ok(users.tom, "GET", "/admin/audit?limit=20");
  assert.equal(au.chainValid.ok ?? au.chainValid, true);
  assert.equal((await call(users.ana, "GET", "/admin/overview")).status, 403);
});

test("realtime: a trainer watching a project socket sees the learner's operations live; others cannot subscribe", async () => {
  const p = await ok(users.ben, "POST", "/projects", { name: "Live", template: "two-lan-router" });
  const url = `ws://127.0.0.1:${app.server.address().port}/ws/netlab?token=${encodeURIComponent(tok(users.tom))}`;
  const ws = await wsConnect(url);
  const got = [];
  ws.on("message", (m) => {
    try {
      got.push(JSON.parse(m));
    } catch {
      /* ignore */
    }
  });
  ws.sendJson({ t: "sub", topic: `project:ben.${p.id}` });
  await new Promise((r) => setTimeout(r, 150));
  await ok(users.ben, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "192.168.20.11",
    count: 1,
  });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(
    got.some((m) => m.t === "event" && m.type === "op:ping"),
    JSON.stringify(got).slice(0, 300),
  );
  ws.close();
  const ws2 = await wsConnect(
    `ws://127.0.0.1:${app.server.address().port}/ws/netlab?token=${encodeURIComponent(tok(users.ana))}`,
  );
  const got2 = [];
  ws2.on("message", (m) => {
    try {
      got2.push(JSON.parse(m));
    } catch {
      /* ignore */
    }
  });
  ws2.sendJson({ t: "sub", topic: `project:ben.${p.id}` });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(
    got2.some((m) => m.t === "error" && /Not allowed/.test(m.message)),
    JSON.stringify(got2),
  );
  ws2.close();
});

test("the core proxy forwards API, UI and WebSocket traffic to NETLAB", async () => {
  const front = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("core");
  });
  attachNetlabProxy(front, { target: base });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const fp = front.address().port;
  const h = await fetch(`http://127.0.0.1:${fp}/api/v1/netlab/health`);
  assert.equal((await h.json()).service, "vtl-netlab");
  const ui = await fetch(`http://127.0.0.1:${fp}/netlab/ui`);
  assert.equal(ui.status, 200);
  assert.match(ui.headers.get("content-type"), /text\/html/);
  assert.match(await ui.text(), /NETLAB/);
  const other = await fetch(`http://127.0.0.1:${fp}/something-else`);
  assert.equal(await other.text(), "core");
  const ws = await wsConnect(
    `ws://127.0.0.1:${fp}/ws/netlab?token=${encodeURIComponent(tok(users.tom))}`,
  );
  ws.close();
  await new Promise((r) => front.close(r));
});

test("limits: too many projects, oversize names, bad templates and imports are refused cleanly", async () => {
  assert.equal((await call(users.ben, "POST", "/projects", { name: "<script>" })).status, 422);
  assert.equal(
    (await call(users.ben, "POST", "/projects", { name: "x", template: "nope" })).status,
    422,
  );
  assert.equal(
    (
      await call(users.ben, "POST", "/projects", {
        name: "x",
        topology: {
          devices: { R: { kind: "router", id: "R", interfaces: {} } },
          links: [{ id: "L", a: { dev: "R", ifc: "x" }, b: { dev: "Q", ifc: "y" } }],
        },
      })
    ).status,
    422,
  );
  const exp = await ok(
    users.ben,
    "GET",
    `/projects/${(await ok(users.ben, "GET", "/projects")).projects[0].id}/export`,
  );
  assert.equal(exp.format, "netlab-project");
  const re = await ok(users.ben, "POST", "/projects", { name: "Imported", topology: exp.topology });
  assert.equal(Object.keys(re.topology.devices).length, Object.keys(exp.topology.devices).length);
  const small = await createNetlabApp({
    dataDir: path.join(tmp, "small"),
    secret: SECRET,
    maxProjects: 2,
    log: { info() {}, warn() {}, error() {} },
  });
  await new Promise((r) => small.server.listen(0, "127.0.0.1", r));
  const b2 = `http://127.0.0.1:${small.server.address().port}/api/v1/netlab`;
  const mk = () =>
    fetch(`${b2}/projects`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tok(users.ana)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "p" }),
    });
  assert.equal((await mk()).status, 201);
  assert.equal((await mk()).status, 201);
  assert.equal((await mk()).status, 422);
  await small.close();
});

test("trainer authoring: only staff can author; a verified scenario joins the catalogue and learners can play and solve it", async () => {
  const def = {
    title: "Gateway typo on PC2",
    level: "beginner",
    minutes: 10,
    template: "two-lan-router",
    topics: ["gateway"],
    briefing:
      "PC2 cannot reach the server although the server answers everyone else. Find the problem.",
    faults: [{ type: "wrong-gateway", host: "PC2", gw: "192.168.10.9" }],
    objectives: [
      {
        id: "o1",
        title: "PC2 reaches the server",
        type: "reachable",
        from: "PC2",
        to: "SRV1",
        points: 3,
      },
    ],
    hints: ["Compare the gateway with the router address.", "ip gateway 192.168.10.1"],
    solution: [{ device: "PC2", shell: ["ip gateway 192.168.10.1"] }],
  };
  assert.equal((await call(users.ana, "POST", "/authoring/scenarios", { def })).status, 403);
  assert.equal((await call(users.ana, "POST", "/authoring/verify", { def })).status, 403);
  const rejected = await call(users.tom, "POST", "/authoring/scenarios", {
    def: { ...def, faults: [] },
  });
  assert.equal(rejected.status, 422);
  assert.match(rejected.body.error, /already pass/);
  const dry = await ok(users.tom, "POST", "/authoring/verify", { def });
  assert.equal(dry.ok, true);
  const made = await ok(users.tom, "POST", "/authoring/scenarios", { def });
  assert.match(made.id, /^C-gateway-typo-on-pc2-/);
  const cat = await ok(users.ana, "GET", "/scenarios");
  const entry = cat.scenarios.find((s) => s.id === made.id);
  assert.ok(
    entry && entry.custom === true && entry.points === 3,
    JSON.stringify(entry ?? cat.scenarios.slice(-2)),
  );
  const pub = await ok(users.ana, "GET", `/scenarios/${made.id}`);
  assert.equal(pub.author, "tom");
  assert.equal(pub.solution, undefined, "learners never see the solution");
  const play = await ok(users.ana, "POST", `/scenarios/${made.id}/start`, {});
  const before = await ok(users.ana, "POST", `/projects/${play.id}/grade`);
  assert.equal(before.passedAll, false);
  await ok(users.ana, "POST", `/projects/${play.id}/devices/PC2/cli`, {
    line: "ip gateway 192.168.10.1",
  });
  const after = await ok(users.ana, "POST", `/projects/${play.id}/grade`);
  assert.equal(after.passedAll, true);
  assert.equal(after.max, 3);
  const mine = await ok(users.tom, "GET", "/authoring/scenarios");
  assert.ok(mine.scenarios.some((s) => s.id === made.id));
  const full = await ok(users.tom, "GET", `/authoring/scenarios/${made.id}`);
  assert.equal(full.def.solution[0].device, "PC2");
  const stats = await ok(users.tom, "GET", `/admin/scenarios/${made.id}/stats`);
  assert.equal(stats.solved, 1);
  const overview = await ok(users.tom, "GET", "/admin/overview");
  const learners = await ok(users.tom, "GET", "/admin/learners");
  assert.ok(
    !learners.learners.some((l) => l.id === "_shared"),
    "the shared store is not a learner",
  );
  assert.ok(overview.users >= 1);
  const other = { id: "tina", name: "Tina", role: "trainer" };
  assert.equal(
    (await call(other, "DELETE", `/authoring/scenarios/${made.id}`)).status,
    403,
    "only the author or an admin deletes",
  );
  await ok(users.tom, "DELETE", `/authoring/scenarios/${made.id}`);
  assert.equal((await call(users.ana, "GET", `/scenarios/${made.id}`)).status, 422);
});

test("compliance over the API: report, dry-run plan, applied remediation with audit, and custom rules", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "Audit me", template: "campus-l3" });
  const base = await ok(users.ana, "GET", "/compliance/baseline");
  assert.ok(base.rules.length >= 14);
  const rep = await ok(users.ana, "POST", `/projects/${p.id}/analysis/compliance`, {});
  assert.ok(rep.score < 100);
  assert.ok(rep.findings.some((f) => f.rule === "L2-002"));
  const plan = await ok(users.ana, "POST", `/projects/${p.id}/compliance/remediate`, {
    dryRun: true,
  });
  assert.equal(plan.dryRun, true);
  assert.ok(plan.plan.length > 0);
  const stillBroken = await ok(users.ana, "POST", `/projects/${p.id}/analysis/compliance`, {});
  assert.equal(stillBroken.score, rep.score, "a dry run changes nothing");
  const applied = await ok(users.ana, "POST", `/projects/${p.id}/compliance/remediate`, {
    dryRun: false,
  });
  assert.ok(applied.scoreAfter > applied.scoreBefore);
  assert.ok(applied.applied.every((a) => a.errors.length === 0));
  const ping = await ok(users.ana, "POST", `/projects/${p.id}/ops/ping`, {
    from: "STAFF1",
    to: "10.20.0.12",
    count: 1,
  });
  assert.equal(ping.result.stats.received, 1, "hardening did not break the network");
  const custom = await ok(users.ana, "POST", `/projects/${p.id}/analysis/compliance`, {
    baseline: false,
    rules: [
      {
        id: "C1",
        title: "Routers have a banner",
        type: "config-has",
        regex: "^banner motd",
        kinds: ["router"],
      },
    ],
  });
  assert.deepEqual(
    custom.rules.map((r) => r.id),
    ["C1"],
  );
  assert.ok(custom.findings.every((f) => f.rule === "C1"));
  assert.equal(
    (
      await call(users.ana, "POST", `/projects/${p.id}/analysis/compliance`, {
        rules: [{ id: "bad", title: "Catastrophic", type: "config-has", regex: "(a+)+$" }],
      })
    ).status,
    422,
  );
  assert.equal(
    (await call(users.ben, "POST", `/projects/${p.id}/compliance/remediate?owner=ana`, {})).status,
    403,
  );
  const audit = await ok(users.tom, "GET", "/admin/audit?action=compliance.remediate");
  assert.ok(audit.entries.length >= 1);
});

test("traffic analysis and syslog over the API", async () => {
  const p = await ok(users.ana, "POST", "/projects", {
    name: "Capacity",
    template: "two-lan-router",
  });
  const r = await ok(users.ana, "POST", `/projects/${p.id}/analysis/traffic`, {
    flows: [
      { name: "backup", from: "PC1", to: "SRV1", mbps: 80 },
      { name: "video", from: "PC3", to: "SRV1", mbps: 80 },
    ],
  });
  assert.equal(r.flows.find((f) => f.flow === "backup").achievedMbps, 50);
  assert.match(r.advice.join(" "), /oversubscribed/);
  assert.equal(
    (await call(users.ana, "POST", `/projects/${p.id}/analysis/traffic`, { flows: "nope" })).status,
    422,
  );
  // edits and CLI changes write syslog; the CLI and the API show the same messages
  const t = (await ok(users.ana, "GET", `/projects/${p.id}`)).topology;
  const link = t.links.find((l) => l.a.dev === "R1" && l.b.dev === "SW2");
  await ok(users.ana, "PATCH", `/projects/${p.id}/links/${link.id}`, { up: false });
  await ok(users.ana, "POST", `/projects/${p.id}/devices/R1/cli`, {
    lines: ["enable", "configure terminal", "interface Gi0/0", "shutdown"],
  });
  const logs = await ok(users.ana, "GET", `/projects/${p.id}/logs?device=R1`);
  assert.ok(
    logs.logs.some((l) =>
      /%LINK-3-UPDOWN: Interface GigabitEthernet0\/1, changed state to down/.test(l.line),
    ),
  );
  assert.ok(logs.logs.some((l) => /administratively down/.test(l.line)));
  const errorsOnly = await ok(users.ana, "GET", `/projects/${p.id}/logs?severity=3`);
  assert.ok(
    errorsOnly.logs.length > 0 &&
      errorsOnly.logs.every((l) =>
        ["error", "critical", "alert", "emergency"].includes(l.severity),
      ),
  );
  const shown = await ok(users.ana, "POST", `/projects/${p.id}/devices/R1/cli`, {
    lines: ["end", "show logging"],
  });
  assert.match(shown.output, /%LINK-3-UPDOWN/);
  assert.equal((await call(users.ana, "GET", `/projects/${p.id}/logs?severity=9`)).status, 400);
});

test("first-hop redundancy over the API: show standby, then failure of the active router", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "HSRP", template: "fhrp-gateway" });
  const st = await ok(users.ana, "POST", `/projects/${p.id}/devices/R1/cli`, {
    lines: ["enable", "show standby"],
  });
  assert.match(st.output, /active\s+active R1/);
  await ok(users.ana, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "10.60.0.10",
    count: 1,
  });
  await ok(
    users.ana,
    "PUT",
    `/projects/${p.id}/devices/R1/interfaces/${encodeURIComponent("Gi0/0")}`,
    { shutdown: true },
  );
  const after = await ok(users.ana, "POST", `/projects/${p.id}/ops/ping`, {
    from: "PC1",
    to: "10.60.0.10",
    count: 2,
  });
  assert.equal(after.result.stats.received, 2);
  assert.ok(after.trace.some((e) => e.kind === "fhrp"));
  const logs = await ok(users.ana, "GET", `/projects/${p.id}/logs`);
  assert.ok(
    logs.logs.some((l) => /%HSRP-5-STATECHANGE/.test(l.line)),
    "the takeover is in the syslog",
  );
});

test("documentation exports over the API download with the right type and name", async () => {
  const p = await ok(users.ana, "POST", "/projects", { name: "Export me", template: "campus-l3" });
  const csv = await call(users.ana, "GET", `/projects/${p.id}/export/inventory`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /Export_me-inventory\.csv/);
  assert.match(csv.buf.toString(), /^Device,Hostname,Kind/);
  const svg = await call(users.ana, "GET", `/projects/${p.id}/export/svg`);
  assert.match(svg.headers.get("content-type"), /image\/svg\+xml/);
  assert.match(svg.buf.toString(), /<svg /);
  const doc = await call(users.ana, "GET", `/projects/${p.id}/export/documentation`);
  assert.match(doc.buf.toString(), /## 8\. Device configurations/);
  assert.equal((await call(users.ana, "GET", `/projects/${p.id}/export/bogus`)).status, 404);
  assert.equal(
    (await call(users.ben, "GET", `/projects/${p.id}/export/svg?owner=ana`)).status,
    403,
  );
});

test("exam mode: trainer builds it, learner starts once, hints and late work are refused, submission marks and locks, gradebook exports CSV", async () => {
  const exam = {
    title: "Switching and addressing practical",
    scenarios: ["N01-first-contact", "N02-vlan-trunk"],
    minutes: 30,
    passMarkPct: 50,
    instructions: "No hints.",
  };
  assert.equal((await call(users.ana, "POST", "/authoring/exams", exam)).status, 403);
  assert.equal(
    (await call(users.tom, "POST", "/authoring/exams", { ...exam, scenarios: ["nope"] })).status,
    422,
  );
  const made = await ok(users.tom, "POST", "/authoring/exams", exam);
  const lst = await ok(users.ben, "GET", "/exams");
  assert.equal(lst.exams.find((e) => e.id === made.id).status, "not-started");
  assert.equal((await call(users.ben, "GET", `/exams/${made.id}/attempt`)).status, 422);
  const att = await ok(users.ben, "POST", `/exams/${made.id}/start`, {});
  assert.equal(Object.keys(att.projects).length, 2);
  assert.ok(att.secondsLeft > 1700 && att.secondsLeft <= 1800);
  assert.equal(
    (await call(users.ben, "POST", `/exams/${made.id}/start`, {})).status,
    422,
    "one attempt per learner",
  );
  const pid = att.projects["N01-first-contact"];
  assert.equal(
    (await call(users.ben, "POST", `/projects/${pid}/hint`, {})).status,
    403,
    "no hints in an exam",
  );
  await ok(users.ben, "POST", `/projects/${pid}/devices/PC1/cli`, {
    line: "ip gateway 192.168.10.1",
  });
  const sub = await ok(users.ben, "POST", `/exams/${made.id}/submit`, {});
  assert.equal(sub.status, "submitted");
  assert.equal(sub.result.scenarios.find((s) => s.scenario === "N01-first-contact").solved, true);
  assert.equal(sub.result.scenarios.find((s) => s.scenario === "N02-vlan-trunk").solved, false);
  assert.ok(sub.result.percent > 0 && sub.result.percent < 100);
  const locked = await call(users.ben, "POST", `/projects/${pid}/devices/PC1/cli`, {
    line: "ip gateway 192.168.10.9",
  });
  assert.equal(locked.status, 423, "the lab is locked after submission");
  assert.equal(
    (
      await call(users.ben, "POST", `/projects/${pid}/ops/ping`, {
        from: "PC1",
        to: "192.168.20.50",
        count: 1,
      })
    ).status,
    423,
  );
  assert.equal((await call(users.ben, "GET", `/exams/${made.id}/results`)).status, 403);
  const gb = await ok(users.tom, "GET", `/exams/${made.id}/results`);
  assert.equal(gb.rows.length, 1);
  assert.equal(gb.rows[0].learner, "ben");
  const csv = await call(users.tom, "GET", `/exams/${made.id}/results?format=csv`);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.buf.toString(), /^Learner,Status,Score,Max,Percent,Result/);
  assert.match(csv.buf.toString(), /\nben,submitted,/);
  // a trainer can still look inside and reset the attempt so the learner can retry
  await ok(users.tom, "DELETE", `/exams/${made.id}/attempts/ben`);
  assert.equal(
    (await ok(users.ben, "GET", "/exams")).exams.find((e) => e.id === made.id).status,
    "not-started",
  );
});

test("exam deadline: expired attempts are submitted automatically the next time anyone looks", async () => {
  const made = await ok(users.tom, "POST", "/authoring/exams", {
    title: "Short quiz on gateways",
    scenarios: ["N01-first-contact"],
    minutes: 5,
  });
  const att = await ok(users.ana, "POST", `/exams/${made.id}/start`, {});
  // pretend the five minutes have passed: move the stored deadline (attempt and lab) into the past through the service's own store
  const stored = app.projects.attemptsOf("ana").get(made.id);
  stored.deadline = Date.now() - 1000;
  app.projects.attemptsOf("ana").put(made.id, stored);
  for (const pid2 of Object.values(stored.projects)) {
    const doc = app.projects.coll("ana").get(pid2);
    doc.exam.deadline = Date.now() - 1000;
    app.projects.coll("ana").put(pid2, doc);
  }
  const pid = att.projects["N01-first-contact"];
  const late = await call(users.ana, "POST", `/projects/${pid}/devices/PC1/cli`, {
    line: "ip gateway 192.168.10.1",
  });
  assert.equal(late.status, 423);
  assert.match(late.body.error, /time is over/);
  const after = await ok(users.ana, "GET", `/exams/${made.id}/attempt`);
  assert.equal(after.status, "submitted");
  assert.equal(after.result.passed, false, "the lab was never fixed in time");
});

test("practice over the API: generate, answer, mark, and statistics accumulate per learner", async () => {
  const gen = await ok(users.ben, "POST", "/practice/new", {
    type: "subnet",
    count: 2,
    seed: 4242,
  });
  assert.equal(gen.questions.length, 2);
  assert.ok(gen.questions.every((q) => q.answers === undefined && q.explanation === undefined));
  const again = await ok(users.ben, "POST", "/practice/new", {
    type: "subnet",
    count: 2,
    seed: 4242,
  });
  assert.deepEqual(again.questions, gen.questions, "the seed reproduces the exercise");
  const wrong = await ok(users.ben, "POST", "/practice/check", {
    type: "subnet",
    count: 2,
    seed: 4242,
    answers: { q1: { network: "1.1.1.1" } },
  });
  assert.ok(wrong.percent < 100 && wrong.results[0].explanation);
  const { generate } = await import("../practice.mjs");
  const right = Object.fromEntries(
    generate({ type: "subnet", count: 2, seed: 4242 }).map((q) => [q.id, q.answers]),
  );
  const good = await ok(users.ben, "POST", "/practice/check", {
    type: "subnet",
    count: 2,
    seed: 4242,
    answers: right,
  });
  assert.equal(good.percent, 100);
  const stats = await ok(users.ben, "GET", "/practice/stats");
  assert.equal(stats.sessions, 2);
  assert.equal(stats.byType.subnet.total, 4);
  assert.equal(
    (await call(users.ben, "POST", "/practice/check", { type: "subnet", count: 2, answers: {} }))
      .status,
    422,
  );
  assert.equal((await call(users.ben, "POST", "/practice/new", { type: "nonsense" })).status, 422);
});
