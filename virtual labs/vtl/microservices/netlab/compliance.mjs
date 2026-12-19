// Configuration compliance. A pack of rules is evaluated against every device ("every access port that faces a PC has PortFast",
// "every router has a login banner", "OSPF is passive on user LANs"). Built-in rules know how to fix themselves; trainers can add
// declarative rules of their own (regular expressions over the configuration, or a condition on interface fields). The report is
// a device x rule matrix with a weighted score, and remediation pushes the generated commands through the real CLI.
import { n2ip, need, round, nerr } from "./addr.mjs";
import { isHost, isSwitch, linkIndex } from "./topology.mjs";
import { renderConfig } from "./runcfg.mjs";

const WEIGHT = { error: 5, warn: 3, info: 1 };

const hostFacing = (topo, d, i, idx) => {
  const hit = idx.get(`${d.id}|${i.name}`);
  return !!hit && isHost(topo.devices[hit.peer.dev]);
};

// ---------------------------------------------------------------- built-in baseline

// Each rule: id, title, severity, applies(d), check(topo, d, idx) -> [{where, detail}], fix(topo, d, finding) -> config text | null.
export const BASELINE = [
  {
    id: "SEC-001",
    title: "Privileged mode is password protected",
    severity: "error",
    applies: (d) => !isHost(d),
    check: (t, d) =>
      d.enableSecret ? [] : [{ where: d.id, detail: 'no "enable secret" is configured' }],
    fix: null,
  },
  {
    id: "SEC-002",
    title: "A login banner is configured",
    severity: "info",
    applies: (d) => !isHost(d),
    check: (t, d) => (d.banner ? [] : [{ where: d.id, detail: 'no "banner motd"' }]),
    fix: () => "banner motd ^Authorised users only. Activity is logged.^",
  },
  {
    id: "L2-001",
    title: "Host-facing access ports use PortFast",
    severity: "warn",
    applies: isSwitch,
    check: (t, d, idx) =>
      Object.values(d.interfaces)
        .filter(
          (i) =>
            i.mode === "access" && !/^Vlan/.test(i.name) && hostFacing(t, d, i, idx) && !i.portfast,
        )
        .map((i) => ({ where: `${d.id} ${i.name}`, detail: "PortFast is off", ifc: i.name })),
    fix: (t, d, f) => `interface ${f.ifc}\n spanning-tree portfast`,
  },
  {
    id: "L2-002",
    title: "Host-facing access ports have port security",
    severity: "warn",
    applies: isSwitch,
    check: (t, d, idx) =>
      Object.values(d.interfaces)
        .filter(
          (i) =>
            i.mode === "access" &&
            !/^Vlan/.test(i.name) &&
            hostFacing(t, d, i, idx) &&
            !i.portSecurity.enabled,
        )
        .map((i) => ({ where: `${d.id} ${i.name}`, detail: "port security is off", ifc: i.name })),
    fix: (t, d, f) =>
      `interface ${f.ifc}\n switchport port-security\n switchport port-security maximum 2\n switchport port-security violation restrict`,
  },
  {
    id: "L2-003",
    title: "Spanning tree is enabled",
    severity: "error",
    applies: isSwitch,
    check: (t, d) => (d.stp.enabled ? [] : [{ where: d.id, detail: "spanning tree is disabled" }]),
    fix: () => "spanning-tree vlan 1",
  },
  {
    id: "L2-004",
    title: "Trunks do not use VLAN 1 as native VLAN",
    severity: "info",
    applies: isSwitch,
    check: (t, d) =>
      Object.values(d.interfaces)
        .filter((i) => i.mode === "trunk" && i.nativeVlan === 1)
        .map((i) => ({ where: `${d.id} ${i.name}`, detail: "native VLAN is 1", ifc: i.name })),
    fix: null,
  },
  {
    id: "L2-005",
    title: "Unused switch ports are shut down",
    severity: "info",
    applies: (d) => d.kind === "switch",
    check: (t, d, idx) =>
      Object.values(d.interfaces)
        .filter((i) => !/^Vlan/.test(i.name) && !idx.has(`${d.id}|${i.name}`) && !i.shutdown)
        .map((i) => ({
          where: `${d.id} ${i.name}`,
          detail: "not cabled but not shut down",
          ifc: i.name,
        })),
    fix: (t, d, f) => `interface ${f.ifc}\n shutdown`,
  },
  {
    id: "RT-001",
    title: "OSPF is passive on interfaces facing hosts",
    severity: "warn",
    applies: (d) => !!d.ospf,
    check: (t, d, idx) =>
      Object.values(d.interfaces)
        .filter(
          (i) =>
            i.ip !== null &&
            hostFacing(t, d, i, idx) &&
            d.ospf.networks.some((n) => ((i.ip ^ n.base) & ~n.wild) >>> 0 === 0) &&
            !d.ospf.passive.includes(i.name),
        )
        .map((i) => ({
          where: `${d.id} ${i.name}`,
          detail: "OSPF hellos are sent to users",
          ifc: i.name,
        })),
    fix: (t, d, f) => `router ospf ${d.ospf.pid}\n passive-interface ${f.ifc}`,
  },
  {
    id: "RT-002",
    title: "OSPF router id is set explicitly",
    severity: "info",
    applies: (d) => !!d.ospf,
    check: (t, d) =>
      d.ospf.routerId
        ? []
        : [{ where: d.id, detail: "router-id is derived from interface addresses" }],
    fix: null,
  },
  {
    id: "RT-003",
    title: "RIP does not auto-summarise",
    severity: "warn",
    applies: (d) => !!d.rip,
    check: (t, d) => (d.rip.autoSummary ? [{ where: d.id, detail: "auto-summary is on" }] : []),
    fix: () => "router rip\n no auto-summary",
  },
  {
    id: "ACL-001",
    title: 'No ACL ends with "permit ip any any" after a deny',
    severity: "warn",
    applies: (d) => Object.keys(d.acls).length > 0,
    check: (t, d) =>
      Object.entries(d.acls)
        .filter(([, a]) => a.type === "extended")
        .flatMap(([name, a]) => {
          const rules = a.rules.filter((r) => r.remark === undefined);
          const last = rules[rules.length - 1];
          return last &&
            last.action === "permit" &&
            last.proto === "ip" &&
            last.src.wild === 0xffffffff &&
            last.dst.wild === 0xffffffff &&
            rules.some((r) => r.action === "deny")
            ? [
                {
                  where: `${d.id} ACL ${name}`,
                  detail: "catch-all permit at the end defeats the deny rules above it",
                },
              ]
            : [];
        }),
    fix: null,
  },
  {
    id: "ACL-002",
    title: "Every applied ACL exists",
    severity: "error",
    applies: (d) => !isHost(d),
    check: (t, d) =>
      Object.values(d.interfaces).flatMap((i) =>
        [i.aclIn, i.aclOut]
          .filter((n) => n && !d.acls[n])
          .map((n) => ({
            where: `${d.id} ${i.name}`,
            detail: `ACL ${n} is applied but not defined (everything is permitted)`,
          })),
      ),
    fix: null,
  },
  {
    id: "SVC-001",
    title: "DHCP pools hand out a default gateway",
    severity: "warn",
    applies: (d) => Object.keys(d.dhcp.pools).length > 0,
    check: (t, d) =>
      Object.entries(d.dhcp.pools)
        .filter(([, p]) => p.router === undefined)
        .map(([n]) => ({ where: `${d.id} pool ${n}`, detail: "no default-router" })),
    fix: null,
  },
  {
    id: "HA-001",
    title: "HSRP groups track an uplink",
    severity: "info",
    applies: (d) => Object.values(d.interfaces).some((i) => i.fhrp),
    check: (t, d) =>
      Object.values(d.interfaces)
        .filter((i) => i.fhrp && !(i.fhrp.track || []).length)
        .map((i) => ({
          where: `${d.id} ${i.name}`,
          detail: "no tracked interface: the router stays active with a dead uplink",
        })),
    fix: null,
  },
];

// ---------------------------------------------------------------- custom declarative rules

const FIELDS = [
  "shutdown",
  "mode",
  "accessVlan",
  "nativeVlan",
  "mtu",
  "speedMbps",
  "portfast",
  "bpduGuard",
  "natRole",
  "description",
  "proxyArp",
  "ospfCost",
];

export const validateCustomRule = (r) => {
  need(r && typeof r === "object", "A rule must be an object");
  need(
    typeof r.id === "string" && /^[A-Za-z0-9._-]{1,32}$/.test(r.id),
    "Rule id: 1-32 letters, digits . _ -",
  );
  need(
    typeof r.title === "string" && r.title.length >= 3 && r.title.length <= 120,
    "Rule title: 3-120 characters",
  );
  need(
    ["error", "warn", "info"].includes(r.severity ?? "warn"),
    "severity must be error, warn or info",
  );
  need(
    ["config-has", "config-lacks", "interface-field"].includes(r.type),
    "type must be config-has, config-lacks or interface-field",
  );
  if (r.kinds)
    need(
      Array.isArray(r.kinds) &&
        r.kinds.every((k) =>
          ["router", "switch", "l3switch", "pc", "server", "firewall"].includes(k),
        ),
      "kinds must be device kinds",
    );
  if (r.type === "interface-field") {
    need(FIELDS.includes(r.field), `field must be one of ${FIELDS.join(", ")}`);
    need(
      r.equals !== undefined || Array.isArray(r.in) || r.min !== undefined || r.max !== undefined,
      "give equals, in, min or max",
    );
  } else {
    need(
      typeof r.regex === "string" && r.regex.length >= 1 && r.regex.length <= 200,
      "regex: 1-200 characters",
    );
    try {
      new RegExp(r.regex, "m");
    } catch {
      throw nerr("regex is not a valid regular expression");
    }
    // a pattern with nested quantifiers can hang the matcher: refuse the classic catastrophic shapes
    need(
      !/(\([^)]*[+*][^)]*\))[+*]/.test(r.regex),
      "regex looks like it could backtrack catastrophically; simplify it",
    );
  }
  if (r.fix !== undefined)
    need(
      typeof r.fix === "string" && r.fix.length <= 2000,
      "fix must be configuration text of at most 2000 characters",
    );
  return true;
};

const compileCustom = (r) => {
  validateCustomRule(r);
  const re = r.regex ? new RegExp(r.regex, "m") : null;
  const applies = (d) =>
    !isHost(d) &&
    (!r.kinds || r.kinds.includes(d.kind)) &&
    (!r.devices || r.devices.includes(d.id));
  if (r.type === "config-has")
    return {
      id: r.id,
      title: r.title,
      severity: r.severity ?? "warn",
      custom: true,
      applies,
      check: (t, d) =>
        re.test(renderConfig(d))
          ? []
          : [{ where: d.id, detail: `configuration lacks /${r.regex}/` }],
      fix: r.fix ? () => r.fix : null,
    };
  if (r.type === "config-lacks")
    return {
      id: r.id,
      title: r.title,
      severity: r.severity ?? "warn",
      custom: true,
      applies,
      check: (t, d) =>
        re.test(renderConfig(d))
          ? [{ where: d.id, detail: `configuration contains /${r.regex}/` }]
          : [],
      fix: r.fix ? () => r.fix : null,
    };
  const ok = (v) =>
    r.equals !== undefined
      ? v === r.equals
      : Array.isArray(r.in)
        ? r.in.includes(v)
        : (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max);
  return {
    id: r.id,
    title: r.title,
    severity: r.severity ?? "warn",
    custom: true,
    applies,
    check: (t, d, idx) =>
      Object.values(d.interfaces)
        .filter(
          (i) =>
            !/^(Vlan|Loopback)/.test(i.name) && (!r.cabledOnly || idx.has(`${d.id}|${i.name}`)),
        )
        .filter((i) => !ok(i[r.field]))
        .map((i) => ({
          where: `${d.id} ${i.name}`,
          detail: `${r.field} is ${JSON.stringify(i[r.field])}`,
          ifc: i.name,
        })),
    fix: r.fix ? (t, d, f) => r.fix.replace(/\{ifc\}/g, f.ifc ?? "") : null,
  };
};

export const buildPack = (custom = [], { baseline = true, only = null } = {}) => {
  need(custom.length <= 40, "At most 40 custom rules");
  const ids = new Set();
  const rules = [...(baseline ? BASELINE : []), ...custom.map(compileCustom)].filter(
    (r) => !only || only.includes(r.id),
  );
  for (const r of rules) {
    need(!ids.has(r.id), `Duplicate rule id ${r.id}`);
    ids.add(r.id);
  }
  return rules;
};

// ---------------------------------------------------------------- evaluation and remediation

export const evaluate = (topo, rules) => {
  const idx = linkIndex(topo);
  const matrix = [];
  const findings = [];
  for (const d of Object.values(topo.devices)) {
    const row = { device: d.id, kind: d.kind, results: {} };
    for (const r of rules) {
      if (!r.applies(d)) {
        row.results[r.id] = "n/a";
        continue;
      }
      const f = r.check(topo, d, idx);
      row.results[r.id] = f.length ? "fail" : "pass";
      for (const x of f)
        findings.push({
          rule: r.id,
          title: r.title,
          severity: r.severity,
          device: d.id,
          where: x.where,
          detail: x.detail,
          fixable: !!r.fix,
          ifc: x.ifc,
        });
    }
    matrix.push(row);
  }
  let earned = 0;
  let possible = 0;
  for (const row of matrix) {
    for (const r of rules) {
      const v = row.results[r.id];
      if (v === "n/a") continue;
      possible += WEIGHT[r.severity];
      if (v === "pass") earned += WEIGHT[r.severity];
    }
  }
  const bySeverity = { error: 0, warn: 0, info: 0 };
  for (const f of findings) bySeverity[f.severity]++;
  return {
    score: possible ? round((100 * earned) / possible, 1) : 100,
    rules: rules.map((r) => ({
      id: r.id,
      title: r.title,
      severity: r.severity,
      custom: !!r.custom,
      autoFix: !!r.fix,
      failing: findings.filter((f) => f.rule === r.id).length,
    })),
    matrix,
    findings,
    bySeverity,
  };
};

export const remediationPlan = (topo, rules, { devices = null } = {}) => {
  const report = evaluate(topo, rules);
  const byRule = new Map(rules.map((r) => [r.id, r]));
  const plan = new Map();
  const skipped = [];
  for (const f of report.findings) {
    if (devices && !devices.includes(f.device)) continue;
    const rule = byRule.get(f.rule);
    if (!rule.fix) {
      skipped.push({
        rule: f.rule,
        where: f.where,
        why: "needs a human decision (no safe automatic fix)",
      });
      continue;
    }
    const text = rule.fix(topo, topo.devices[f.device], f);
    if (!text) {
      skipped.push({ rule: f.rule, where: f.where, why: "no fix produced" });
      continue;
    }
    const list = plan.get(f.device) || [];
    if (!list.includes(text)) list.push(text);
    plan.set(f.device, list);
  }
  return {
    plan: [...plan.entries()].map(([device, blocks]) => ({ device, config: blocks.join("\n") })),
    skipped,
    before: report.score,
  };
};
