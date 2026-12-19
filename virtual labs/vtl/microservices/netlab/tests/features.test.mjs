// Tests for first-hop redundancy, capacity analysis, syslog, compliance and scenario authoring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate } from "../templates.mjs";
import { Network, newRuntime } from "../sim.mjs";
import { ping } from "../ops.mjs";
import { Cli, applyConfigText } from "../cli.mjs";
import { computeFhrp, virtualMac } from "../fhrp.mjs";
import { computeStp } from "../l2.mjs";
import { maxMinFair, jain, trafficAnalysis, flowPath } from "../capacity.mjs";
import {
  digestOf,
  diffDigest,
  eventsFromTrace,
  appendLogs,
  readLogs,
  format,
  showLogging,
} from "../events.mjs";
import {
  buildPack,
  evaluate,
  remediationPlan,
  validateCustomRule,
  BASELINE,
} from "../compliance.mjs";
import { verifyDefinition, validateDefinition, sanitiseTopology } from "../authoring.mjs";
import { instantiate, gradeScenario, SCENARIOS } from "../scenarios.mjs";
import { applySolution } from "../scenarios.mjs";
import { ip2n, parseCidrStr, aggregate, supernet } from "../addr.mjs";
import { validateTopology } from "../topology.mjs";

const net = (t, rt = newRuntime()) => new Network(t, rt, {});
const cfg = (n, id, text) => {
  const r = applyConfigText(n, id, text);
  assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
};
const R1G0 = "GigabitEthernet0/0";

// ---------------------------------------------------------------- HSRP

test("HSRP: highest priority is active, the virtual IP answers ping, and hosts learn the virtual MAC", () => {
  const t = buildTemplate("fhrp-gateway", "p");
  const n = net(t);
  const g = n.fhrp.groups[0];
  assert.equal(g.vip, "10.50.0.1");
  assert.match(g.active, /^R1 /);
  assert.match(g.standby, /^R2 /);
  assert.equal(g.vmac, virtualMac(1));
  assert.equal(g.vmac, "00:00:0c:07:ac:01");
  const r = ping(n, "PC1", "10.60.0.10", { count: 1 });
  assert.equal(r.stats.received, 1);
  assert.equal(
    n.rt.arp.PC1[ip2n("10.50.0.1")].mac,
    g.vmac,
    "the host resolved the virtual IP to the virtual MAC, not to a router MAC",
  );
  assert.equal(
    ping(net(t, n.rt), "PC2", "10.50.0.1", { count: 1 }).stats.received,
    1,
    "the active router answers ping to the virtual IP",
  );
  const cli = new Cli(net(t, n.rt), "R2");
  cli.exec("enable");
  assert.match(
    cli.exec("show standby").output,
    /standby\s+active R1\s+standby R2\s+virtual IP 10\.50\.0\.1/,
  );
});

test("HSRP: failure of the active router makes the standby take over with a gratuitous ARP, and traffic keeps flowing", () => {
  const t = buildTemplate("fhrp-gateway", "p");
  let n = net(t);
  assert.equal(ping(n, "PC1", "10.60.0.10", { count: 1 }).stats.received, 1);
  const macOfPc = n.rt.arp.PC1[ip2n("10.50.0.1")].mac;
  t.devices.R1.interfaces[R1G0].shutdown = true;
  n = net(t, n.rt);
  const r = ping(n, "PC1", "10.60.0.10", { count: 2 });
  assert.equal(r.stats.received, 2, "users never changed their gateway setting");
  assert.ok(n.trace.some((e) => e.kind === "fhrp" && /R2 is now active/.test(e.msg)));
  assert.equal(n.rt.arp.PC1[ip2n("10.50.0.1")].mac, macOfPc, "the virtual MAC did not change");
  const sw = n.rt.mac.SW1["1"][macOfPc];
  assert.equal(
    sw.ifc,
    "GigabitEthernet0/2",
    "the switch relearned the virtual MAC on the standby router's port",
  );
});

test("HSRP: tracking lowers the priority; preempt decides who is active when priorities change", () => {
  const t = buildTemplate("fhrp-gateway", "p");
  let n = net(t);
  assert.match(n.fhrp.groups[0].active, /^R1/);
  t.links.find((l) => l.id === "L5").up = false; // R1 loses its uplink
  n = net(t, n.rt);
  const g = n.fhrp.groups[0];
  assert.match(g.active, /^R2/, "R1 tracks Gi0/1: 110 - 30 = 80 < 100");
  assert.equal(g.members.find((m) => m.device === "R1").effective, 80);
  // without preempt on the challenger, the incumbent keeps the role even though it has a lower priority
  const t2 = buildTemplate("fhrp-gateway", "p");
  const n1 = net(t2);
  void n1.fhrp;
  cfg(n1, "R2", "interface Gi0/0\n standby 1 priority 200\n no standby 1 preempt\n");
  const n2 = net(t2, n1.rt);
  assert.match(
    n2.fhrp.groups[0].active,
    /^R1/,
    "R2 has a higher priority but no preempt: R1 stays active",
  );
  cfg(n2, "R2", "interface Gi0/0\n standby 1 preempt\n");
  assert.match(
    net(t2, n2.rt).fhrp.groups[0].active,
    /^R2/,
    "with preempt the higher priority takes over",
  );
});

test("HSRP configuration is validated and round-trips through running-config", () => {
  const t = buildTemplate("fhrp-gateway", "p");
  const n = net(t);
  const cli = new Cli(n, "R1");
  cli.exec("enable");
  cli.exec("configure terminal");
  cli.exec("interface Gi0/0");
  assert.match(cli.exec("standby 1 ip 192.168.9.1").output, /not in the subnet/);
  assert.match(cli.exec("standby 1 ip 10.50.0.2").output, /must differ/);
  assert.match(cli.exec("standby 1 priority").output, /Incomplete/);
  assert.match(cli.exec("standby 2 ip 10.50.0.9").output, /one standby group/);
  cli.exec("end");
  const text = cli.exec("show running-config").output;
  assert.match(text, /standby 1 ip 10\.50\.0\.1/);
  assert.match(text, /standby 1 track GigabitEthernet0\/1 30/);
  const bad = buildTemplate("fhrp-gateway", "p");
  bad.devices.R1.interfaces[R1G0].fhrp.vip = ip2n("10.99.0.1");
  assert.ok(validateTopology(bad).errors.some((e) => e.code === "fhrp-vip-off-subnet"));
});

test("scenario N17: the uplink is down, R1 keeps the gateway until it tracks its uplink", () => {
  const sc = instantiate("N17-hsrp-tracking", "p");
  const before = gradeScenario(sc.scenario, sc.topology, sc.runtime);
  assert.equal(
    before.results.find((r) => r.id === "o1").passed,
    false,
    "users are blackholed by the stuck active router",
  );
  const solved = applySolution(sc.topology, sc.runtime, sc.scenario);
  assert.equal(gradeScenario(sc.scenario, sc.topology, solved.rt).passedAll, true);
  assert.ok(SCENARIOS.length >= 17);
});

// ---------------------------------------------------------------- capacity

test("max-min fairness: hand-worked water-filling answers", () => {
  // two flows through a 100 Mb/s link, each wanting 70: 50 each
  let r = maxMinFair(
    [
      { id: "a", demand: 70, links: ["L"] },
      { id: "b", demand: 70, links: ["L"] },
    ],
    new Map([["L", 100]]),
  );
  assert.equal(r.rate.get("a"), 50);
  assert.equal(r.rate.get("b"), 50);
  // a small flow is fully satisfied and the big one gets the rest: 30 and 70
  r = maxMinFair(
    [
      { id: "a", demand: 30, links: ["L"] },
      { id: "b", demand: 90, links: ["L"] },
    ],
    new Map([["L", 100]]),
  );
  assert.equal(r.rate.get("a"), 30);
  assert.equal(r.rate.get("b"), 70);
  // f1 crosses A(10) and B(4), f2 only A: f1 is limited to 4 by B, f2 takes the 6 that is left on A
  r = maxMinFair(
    [
      { id: "f1", demand: 100, links: ["A", "B"] },
      { id: "f2", demand: 100, links: ["A"] },
    ],
    new Map([
      ["A", 10],
      ["B", 4],
    ]),
  );
  assert.equal(r.rate.get("f1"), 4);
  assert.equal(r.rate.get("f2"), 6);
  // classic three-flow chain: everyone gets 5
  r = maxMinFair(
    [
      { id: "f1", demand: 99, links: ["A", "B"] },
      { id: "f2", demand: 99, links: ["B", "C"] },
      { id: "f3", demand: 99, links: ["C"] },
    ],
    new Map([
      ["A", 10],
      ["B", 10],
      ["C", 10],
    ]),
  );
  assert.deepEqual([r.rate.get("f1"), r.rate.get("f2"), r.rate.get("f3")], [5, 5, 5]);
  assert.equal(jain([1, 1]), 1);
  assert.equal(jain([1, 0]), 0.5);
});

test("traffic analysis follows the real forwarding path and names the bottleneck", () => {
  const t = buildTemplate("two-lan-router", "p");
  const p = flowPath(t, newRuntime(), "PC1", "SRV1");
  assert.ok(p.ok);
  assert.deepEqual(
    p.hops.map((h) => `${h.from}>${h.to}`),
    ["PC1>SW1", "SW1>R1", "R1>SW2", "SW2>SRV1"],
  );
  const r = trafficAnalysis(t, newRuntime(), [
    { name: "a", from: "PC1", to: "SRV1", mbps: 70 },
    { name: "b", from: "PC2", to: "SRV1", mbps: 70 },
    { name: "c", from: "PC3", to: "SRV1", mbps: 10 },
  ]);
  // the server hangs off a 100 Mb/s port: demands 70 + 70 + 10 = 150, fair shares 45, 45, 10
  const by = Object.fromEntries(r.flows.map((f) => [f.flow, f]));
  assert.equal(by.c.achievedMbps, 10);
  assert.equal(by.a.achievedMbps, 45);
  assert.equal(by.b.achievedMbps, 45);
  assert.match(by.a.bottleneck, /SW2 -> SRV1, 100 Mb\/s/);
  assert.equal(by.c.bottleneck, null, "the small flow is satisfied");
  assert.equal(by.a.lossPct, 35.7);
  assert.ok(r.advice.some((a) => /oversubscribed/.test(a)));
  assert.ok(r.fairness < 1 && r.fairness > 0.9);
  const down = buildTemplate("two-lan-router", "p");
  down.links.find((l) => l.id === "L2").up = false;
  const blocked = trafficAnalysis(down, newRuntime(), [{ from: "PC1", to: "SRV1", mbps: 10 }]);
  assert.equal(blocked.totals.blockedFlows, 1);
  assert.equal(blocked.flows[0].blocked, true);
  assert.throws(() => trafficAnalysis(t, newRuntime(), []), /between 1 and/);
  assert.throws(
    () => trafficAnalysis(t, newRuntime(), [{ from: "PC1", to: "SRV1", mbps: -3 }]),
    /positive/,
  );
});

// ---------------------------------------------------------------- syslog

test("syslog: interface, line protocol, OSPF adjacency and HSRP changes are logged in IOS format", () => {
  const t = buildTemplate("ospf-triangle", "p");
  const before = digestOf(t, newRuntime());
  t.links.find((l) => l.a.dev === "R1" && l.b.dev === "R2").up = false;
  const ev = diffDigest(before, digestOf(t, newRuntime()));
  const lines = ev.map(format);
  assert.ok(
    lines.some((l) =>
      /^%LINK-3-UPDOWN: Interface GigabitEthernet0\/0, changed state to down$/.test(l),
    ),
  );
  assert.ok(
    lines.some((l) =>
      /^%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0\/0, changed state to down$/.test(
        l,
      ),
    ),
  );
  const adj = ev.filter((e) => e.facility === "OSPF");
  assert.equal(adj.length, 2, "both routers report the lost neighbour");
  assert.match(adj[0].text, /from FULL to DOWN/);
  const h = buildTemplate("fhrp-gateway", "p");
  const hb = digestOf(h, newRuntime());
  const warm = new Network(h, newRuntime(), {});
  void warm.fhrp;
  h.devices.R1.interfaces[R1G0].shutdown = true;
  const rt = warm.rt;
  const ha = digestOf(h, rt);
  assert.ok(
    diffDigest(hb, ha).some((e) => e.facility === "HSRP" && /Standby -> Active/.test(e.text)),
  );
  const rt2 = newRuntime();
  appendLogs(rt2, 1500, ev);
  assert.equal(readLogs(rt2, { device: "R1" }).length, ev.filter((e) => e.device === "R1").length);
  assert.ok(
    readLogs(rt2, { maxSeverity: 3 }).every(
      (l) => l.severity === "error" || l.severity === "critical",
    ),
  );
  assert.match(showLogging(rt2, "R1", 1500), /%LINK-3-UPDOWN/);
  const long = newRuntime();
  appendLogs(
    long,
    0,
    Array.from({ length: 500 }, (_, i) => ({
      device: "R1",
      severity: "notice",
      facility: "X",
      mnemonic: "Y",
      text: String(i),
    })),
    { max: 100 },
  );
  assert.equal(long.logs.R1.length, 100);
  assert.match(long.logs.R1[99].line, /499$/, "the buffer keeps the newest messages");
});

test("syslog from the simulator: port-security violations and duplicate addresses become log messages", () => {
  const t = buildTemplate("two-lan-router", "p");
  Object.assign(t.devices.SW1.interfaces["FastEthernet0/1"].portSecurity, {
    enabled: true,
    max: 1,
    violation: "restrict",
    macs: ["0a:00:00:00:00:99"],
  });
  const n = net(t);
  ping(n, "PC1", "192.168.10.12", { count: 1 });
  const ev = eventsFromTrace(n.trace);
  assert.ok(ev.some((e) => e.facility === "PORT_SECURITY" && /violation/.test(e.text)));
  assert.equal(
    ev.filter((e) => e.facility === "PORT_SECURITY").length,
    1,
    "repeated violations on one port are reported once per operation",
  );
});

// ---------------------------------------------------------------- compliance

test("compliance: baseline score, matrix, automatic remediation through the real CLI, and rules that cannot be fixed automatically", () => {
  const t = buildTemplate("campus-l3", "p");
  const rules = buildPack();
  const before = evaluate(t, rules);
  assert.ok(
    before.findings.some((f) => f.rule === "L2-002" && f.device === "ACC1"),
    "access ports have no port security",
  );
  assert.ok(
    before.findings.some((f) => f.rule === "SEC-001"),
    "no enable secret anywhere",
  );
  assert.equal(
    before.matrix.find((r) => r.device === "STAFF1").results["SEC-001"],
    "n/a",
    "hosts are out of scope",
  );
  assert.ok(before.score < 100 && before.score > 0);
  const plan = remediationPlan(t, rules);
  assert.ok(plan.plan.some((p) => p.device === "ACC1" && /port-security/.test(p.config)));
  assert.ok(
    plan.skipped.some((s) => s.rule === "SEC-001"),
    "a password cannot be invented automatically",
  );
  const n = net(t);
  for (const step of plan.plan) cfg(n, step.device, step.config);
  const after = evaluate(t, rules);
  assert.ok(after.score > before.score);
  assert.equal(
    after.findings.filter((f) => ["L2-001", "L2-002", "SEC-002", "RT-001"].includes(f.rule)).length,
    0,
    "every auto-fixable finding is gone",
  );
  assert.ok(
    after.findings.some((f) => f.rule === "SEC-001"),
    "but the human-only ones remain",
  );
  assert.equal(plan.before, before.score);
});

test("compliance: custom declarative rules are validated, scoped to device kinds and can carry a fix", () => {
  assert.throws(
    () => validateCustomRule({ id: "x", title: "xx", type: "config-has", regex: "a" }),
    /title/,
  );
  assert.throws(
    () => validateCustomRule({ id: "X1", title: "Valid title", type: "magic" }),
    /type must be/,
  );
  assert.throws(
    () => validateCustomRule({ id: "X1", title: "Valid title", type: "config-has", regex: "(" }),
    /valid regular expression/,
  );
  assert.throws(
    () =>
      validateCustomRule({ id: "X1", title: "Valid title", type: "config-has", regex: "(a+)+$" }),
    /backtrack/,
  );
  assert.throws(
    () =>
      validateCustomRule({
        id: "X1",
        title: "Valid title",
        type: "interface-field",
        field: "ip",
        equals: 1,
      }),
    /field must be/,
  );
  assert.throws(
    () =>
      buildPack([
        { id: "SEC-001", title: "Duplicate of a baseline id", type: "config-has", regex: "x" },
      ]),
    /Duplicate rule id/,
  );
  const t = buildTemplate("ospf-triangle", "p");
  const rules = buildPack(
    [
      {
        id: "C-MTU",
        title: "Every interface uses MTU 1500",
        type: "interface-field",
        field: "mtu",
        equals: 1500,
        severity: "error",
        kinds: ["router"],
      },
      {
        id: "C-DESC",
        title: "Cabled interfaces are described",
        type: "interface-field",
        field: "description",
        in: ["uplink"],
        cabledOnly: true,
        fix: "interface {ifc}\n description uplink",
      },
      {
        id: "C-BAN",
        title: "Routers have a banner",
        type: "config-has",
        regex: "^banner motd",
        kinds: ["router"],
        fix: "banner motd ^hello^",
      },
    ],
    { baseline: false },
  );
  assert.equal(rules.length, 3);
  assert.equal(evaluate(t, rules).findings.filter((f) => f.rule === "C-MTU").length, 0);
  t.devices.R2.interfaces["GigabitEthernet0/0"].mtu = 1400;
  const r = evaluate(t, rules);
  assert.deepEqual(
    r.findings.filter((f) => f.rule === "C-MTU").map((f) => f.where),
    ["R2 GigabitEthernet0/0"],
  );
  const plan = remediationPlan(t, rules, { devices: ["R1"] });
  assert.deepEqual(
    plan.plan.map((p) => p.device),
    ["R1"],
    "remediation can be limited to chosen devices",
  );
  assert.match(plan.plan[0].config, /interface GigabitEthernet0\/0\n description uplink/);
  assert.ok(BASELINE.length >= 14);
});

// ---------------------------------------------------------------- authoring

const goodDef = () => ({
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
});

test("authoring: a verified scenario is accepted; unsolvable, already-solved and malformed ones are rejected with a reason", () => {
  const ok = verifyDefinition(goodDef());
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.before.failing, ["o1"]);
  assert.equal(ok.after.score, 3);
  const already = goodDef();
  already.faults = [];
  assert.throws(() => verifyDefinition(already), /already pass/);
  const wrong = goodDef();
  wrong.solution = [{ device: "PC2", shell: ["ip gateway 192.168.10.2"] }];
  assert.throws(() => verifyDefinition(wrong), /does not satisfy every objective/);
  const unknownDev = goodDef();
  unknownDev.solution = [{ device: "NOPE", shell: ["help"] }];
  assert.throws(() => verifyDefinition(unknownDev), /unknown device NOPE/);
  const badCheck = goodDef();
  badCheck.objectives[0].type = "telepathy";
  assert.throws(() => validateDefinition(badCheck), /Unknown check type/);
  const noHints = goodDef();
  noHints.hints = ["one"];
  assert.throws(() => validateDefinition(noHints), /hints/);
  const both = goodDef();
  both.topology = { devices: {}, links: [] };
  assert.throws(() => validateDefinition(both), /exactly one of/);
  const badFault = goodDef();
  badFault.faults = [{ type: "meteor-strike" }];
  assert.throws(() => validateDefinition(badFault), /Unknown fault/);
  const dup = goodDef();
  dup.objectives.push({ ...dup.objectives[0] });
  assert.throws(() => validateDefinition(dup), /Duplicate objective/);
});

test("authoring: a scenario can be built on a learner's own exported topology, and corrupt exports are refused", () => {
  const base = buildTemplate("vlan-trunk", "p");
  const doc = JSON.parse(JSON.stringify(base));
  const def = {
    title: "Cut-off engineer on my own lab",
    level: "intermediate",
    minutes: 15,
    topology: doc,
    briefing: "ENG2 was moved to the wrong VLAN during a cabling job. Restore it.",
    faults: [{ type: "vlan-mismatch", device: "SW2", ifc: "FastEthernet0/2", vlan: 10 }],
    objectives: [
      {
        id: "o1",
        title: "ENG2 reaches ENG1",
        type: "reachable",
        from: "ENG2",
        to: "ENG1",
        points: 2,
      },
    ],
    hints: ["Which VLAN should ENG2 be in?", "show vlan brief on SW2"],
    solution: [{ device: "SW2", config: "interface Fa0/2\n switchport access vlan 20\n" }],
  };
  assert.equal(verifyDefinition(def).ok, true);
  const t = sanitiseTopology(doc, "x");
  assert.equal(Object.keys(t.devices).length, Object.keys(base.devices).length);
  const hacked = JSON.parse(JSON.stringify(doc));
  delete hacked.devices.R1.interfaces[R1G0].name;
  assert.throws(() => sanitiseTopology(hacked, "x"), /malformed/);
  const dangling = JSON.parse(JSON.stringify(doc));
  dangling.links.push({ id: "Lx", a: { dev: "R1", ifc: R1G0 }, b: { dev: "GHOST", ifc: "Eth0" } });
  assert.throws(() => sanitiseTopology(dangling, "x"), /invalid|already cabled/);
});

// ---------------------------------------------------------------- exports

import {
  toCsv,
  csvCell,
  inventoryCsv,
  cableScheduleCsv,
  ipPlanCsv,
  vlanPlanCsv,
  mermaid,
  dot,
  svg,
  asBuiltMarkdown,
} from "../exports.mjs";
import { validateExam, summariseAttempt, gradebookCsv } from "../exams.mjs";

test("CSV export escapes quotes and commas and defuses spreadsheet formulas", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("-5"), "-5", "a plain negative number stays a number");
  assert.equal(csvCell(null), "");
  assert.equal(toCsv(["a", "b"], [[1, "@x"]]), "a,b\r\n1,'@x\r\n");
});

test("documentation exports are generated from the live topology and agree with it", () => {
  const t = buildTemplate("vlan-trunk", "p");
  t.devices.R1.interfaces["GigabitEthernet0/0"].description = "=cmd|evil";
  const inv = inventoryCsv(t).split("\r\n");
  assert.equal(
    inv.length,
    Object.keys(t.devices).length + 2,
    "header + devices + trailing newline",
  );
  assert.match(
    inv.find((l) => l.startsWith("R1,")),
    /R1,R1,router,10\.10\.10\.1\/24,6,1,,/,
  );
  const cables = cableScheduleCsv(t).split("\r\n").filter(Boolean);
  assert.equal(cables.length, t.links.length + 1);
  const ip = ipPlanCsv(t);
  assert.match(ip, /10\.10\.10\.0\/24,255\.255\.255\.0,SALES1,Ethernet0,10\.10\.10\.11/);
  assert.ok(
    !ip.includes("=cmd|evil,") || ip.includes("'=cmd|evil"),
    "a malicious description cannot become a formula",
  );
  const vlans = vlanPlanCsv(t);
  assert.match(vlans, /^VLAN,Name/);
  assert.match(vlans, /10,SALES,SW1 SW2,SW1:Fa0\/1 SW2:Fa0\/1,/);
  assert.match(vlans, /20,ENGINEERING/);
  const mm = mermaid(t);
  assert.match(mm, /^graph LR/);
  assert.equal((mm.match(/---/g) || []).length, t.links.length);
  t.links[0].up = false;
  assert.match(mermaid(t), /-\.-/, "a down link is dotted");
  assert.match(dot(t), /style=dashed/);
  const s = svg(t);
  assert.match(s, /^<svg xmlns/);
  assert.equal((s.match(/<line /g) || []).length, t.links.length);
  assert.ok(!/<script/i.test(svg(buildTemplate("vlan-trunk", "p"))));
  const renamed = buildTemplate("two-lan-router", "p");
  renamed.devices.R1.hostname = "R1<img onerror=x>";
  assert.ok(!svg(renamed).includes("<img"), "hostnames are escaped in SVG");
  const n = net(buildTemplate("ospf-triangle", "p"));
  const md = asBuiltMarkdown({ name: "Lab", topology: n.topo, runtime: n.rt }, n);
  assert.match(md, /# As-built documentation: Lab/);
  assert.match(md, /\| 192\.168\.3\.0\/24 \| O \| 110\/2 \|/);
  assert.match(md, /### R1\n[\s\S]*router ospf 1/);
  assert.match(md, /Area 0 10\.1\.12\.0\/30/);
});

test("exam definitions are validated and attempts are summarised with the pass mark", () => {
  const has = (id) => ["N01-first-contact", "N02-vlan-trunk"].includes(id);
  assert.throws(() => validateExam({ title: "x", scenarios: [], minutes: 30 }, has), /title/);
  assert.throws(
    () =>
      validateExam(
        {
          title: "Valid exam title",
          scenarios: ["N01-first-contact", "N01-first-contact"],
          minutes: 30,
        },
        has,
      ),
    /only once/,
  );
  assert.throws(
    () => validateExam({ title: "Valid exam title", scenarios: ["nope"], minutes: 30 }, has),
    /Unknown scenario/,
  );
  assert.throws(
    () =>
      validateExam(
        { title: "Valid exam title", scenarios: ["N01-first-contact"], minutes: 2 },
        has,
      ),
    /minutes/,
  );
  assert.throws(
    () =>
      validateExam(
        {
          title: "Valid exam title",
          scenarios: ["N01-first-contact"],
          minutes: 30,
          passMarkPct: 120,
        },
        has,
      ),
    /passMarkPct/,
  );
  const e = validateExam(
    { title: "Valid exam title", scenarios: ["N01-first-contact", "N02-vlan-trunk"], minutes: 45 },
    has,
  );
  assert.equal(e.passMarkPct, 50);
  const sum = summariseAttempt(
    [
      { scenario: "a", title: "A", score: 5, max: 5, passedAll: true },
      { scenario: "b", title: "B", score: 1, max: 5, passedAll: false },
    ],
    50,
  );
  assert.equal(sum.percent, 60);
  assert.equal(sum.passed, true);
  assert.equal(
    summariseAttempt([{ scenario: "a", title: "A", score: 1, max: 5, passedAll: false }], 50)
      .passed,
    false,
  );
  const csv = gradebookCsv({ scenarios: ["a", "b"] }, [
    { learner: "=evil", status: "submitted", result: sum, minutesUsed: 12.5 },
  ]);
  assert.match(csv, /'=evil,submitted,6,10,60,PASS,12.5,5\/5,1\/5/);
});

// ---------------------------------------------------------------- practice

import { generate, mark, publicQuestions } from "../practice.mjs";

test("practice: exercises are reproducible from the seed, never leak answers, and every worked answer is mathematically right", () => {
  const a = generate({ type: "mixed", count: 20, seed: 1234 });
  const b = generate({ type: "mixed", count: 20, seed: 1234 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(
    generate({ type: "mixed", count: 20, seed: 1235 }).map((q) => q.prompt),
    a.map((q) => q.prompt),
  );
  const pub = JSON.stringify(publicQuestions(a));
  for (const q of a)
    for (const ans of Object.values(q.answers))
      if (String(ans).length > 6)
        assert.ok(!pub.includes(`"${ans}"`), "answers are not in the public question list");
  // independent re-derivation of the subnet answers
  for (let seed = 1; seed <= 60; seed++) {
    for (const q of generate({ type: "subnet", count: 5, seed, level: "hard" })) {
      const m = /Host ([\d.]+)\/(\d+)/.exec(q.prompt);
      const c = parseCidrStr(`${m[1]}/${m[2]}`);
      assert.equal(
        q.answers.network,
        `${c.net >>> 24}.${(c.net >>> 16) & 255}.${(c.net >>> 8) & 255}.${c.net & 255}`,
      );
      assert.equal(Number(q.answers.usableHosts), 2 ** (32 - c.len) - 2);
      assert.ok(Number(q.answers.usableHosts) > 0);
    }
    for (const q of generate({ type: "summarise", count: 3, seed })) {
      const nets = q.prompt
        .split("\n")
        .slice(1)
        .map((x) => parseCidrStr(x));
      assert.equal(
        aggregate(nets.map((n) => ({ net: n.net, len: n.len }))).length,
        1,
        "the generated networks are contiguous and aligned",
      );
      const sup = supernet(nets.map((n) => ({ net: n.net, len: n.len })));
      assert.equal(q.answers.summary, sup.text);
      assert.equal(sup.wastedAddresses, 0);
    }
    for (const q of generate({ type: "host-prefix", count: 5, seed })) {
      const hosts = Number(/fits (\d+) hosts/.exec(q.prompt)[1]);
      const len = Number(q.answers.prefix);
      assert.ok(
        2 ** (32 - len) - 2 >= hosts && (len === 30 || 2 ** (32 - len - 1) - 2 < hosts),
        `/${len} is the smallest that fits ${hosts}`,
      );
    }
  }
  assert.throws(() => generate({ type: "magic", seed: 1 }), /type must be/);
  assert.throws(() => generate({ type: "subnet", count: 99, seed: 1 }), /count must be/);
});

test("practice marking: full marks for the right answers, partial credit field by field, worked solution for mistakes", () => {
  const params = { type: "subnet", count: 3, seed: 77, level: "medium" };
  const qs = generate(params);
  const right = Object.fromEntries(qs.map((q) => [q.id, { ...q.answers }]));
  const full = mark(params, right);
  assert.equal(full.percent, 100);
  assert.ok(full.results.every((r) => r.allCorrect && r.explanation === undefined));
  const sloppy = JSON.parse(JSON.stringify(right));
  sloppy.q1.network = ` ${sloppy.q1.network} `;
  sloppy.q2.usableHosts = "0";
  delete sloppy.q3;
  const part = mark(params, sloppy);
  assert.equal(part.results[0].allCorrect, true, "whitespace is forgiven");
  assert.equal(part.results[1].correct.usableHosts, false);
  assert.equal(part.results[1].correct.network, true);
  assert.match(part.results[1].explanation, /Usable hosts = 2\^/);
  assert.equal(part.results[2].allCorrect, false);
  assert.equal(part.max, 15);
  assert.equal(part.score, 5 + 4 + 0);
  const mc = { type: "which-subnet", count: 1, seed: 5 };
  const q = generate(mc)[0];
  assert.equal(
    mark(mc, { q1: { choice: q.answers.choice.toLowerCase() } }).percent,
    100,
    "letters are case-insensitive",
  );
});
