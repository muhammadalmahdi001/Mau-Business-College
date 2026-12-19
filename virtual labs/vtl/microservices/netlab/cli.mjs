// Command-line emulation. Routers, switches, L3 switches and firewalls get an IOS-style CLI (user / privileged / global
// configuration / interface / router / ACL / DHCP-pool / VLAN modes, abbreviations, `no` forms, `?` help, `do`), and PCs and
// servers get a small shell (ifconfig, ping, traceroute, nslookup, curl, dhclient ...). Every configuration command changes
// the same topology document the simulator reads, so what a learner types is immediately what the network does.
import {
  n2ip,
  ip2n,
  isIp,
  parseIp,
  maskToLen,
  lenToMask,
  networkOf,
  broadcastOf,
  inSubnet,
  normIfName,
  shortIf,
  compareIf,
  parseVlanList,
  formatVlanList,
  portNumber,
  ciscoMac,
  normMac,
  need,
  nerr,
  wildMatch,
  wildcardOf,
  round,
  macFor,
} from "./addr.mjs";
import { makeInterface, isHost, isSwitch, ifaceStatus, linkIndex, getIface } from "./topology.mjs";
import { renderConfig } from "./runcfg.mjs";
import { parseRule, ruleText, makeAcl, standardOrExtended } from "./acl.mjs";
import {
  ping,
  traceroute,
  renderPing,
  renderTraceroute,
  tcpConnect,
  dnsQuery,
  dhcpAcquire,
} from "./ops.mjs";
import { showIpRoute, ospfRouterId, ospfCost } from "./routing.mjs";
import { natRows, natState, dhcpRows, dhcpPoolStats } from "./services.mjs";
import { stpState, bridgeIdText } from "./l2.mjs";
import { DNS_TYPES } from "./packet.mjs";
import { setFhrp, showStandby } from "./fhrp.mjs";
import { showLogging } from "./events.mjs";

export class CliError extends Error {}
const bad = (m) => new CliError(m);
const INCOMPLETE = "% Incomplete command.";
const INVALID = "% Invalid input detected at '^' marker.";

// ---------------------------------------------------------------- pattern matching

const parsePattern = (pattern) =>
  pattern.split(/\s+/).map((t) => {
    if (t.startsWith("<*")) return { kind: "rest", name: t.slice(2, -1) };
    if (t.startsWith("[<")) return { kind: "param", name: t.slice(2, -2), optional: true };
    if (t.startsWith("<")) return { kind: "param", name: t.slice(1, -1) };
    return { kind: "lit", alts: t.split("|") };
  });

const literalMatch = (tok, alts) => {
  const t = tok.toLowerCase();
  let exact = false;
  let prefix = null;
  for (const a of alts) {
    if (a === t) exact = a;
    else if (a.startsWith(t)) prefix = prefix ?? a;
  }
  return exact ? { word: exact, exact: true } : prefix ? { word: prefix, exact: false } : null;
};

const matchTokens = (tokens, pat) => {
  const args = {};
  let exact = 0;
  let i = 0;
  for (let p = 0; p < pat.length; p++) {
    const part = pat[p];
    if (part.kind === "rest") {
      if (i >= tokens.length) return { ok: false, incomplete: true };
      args[part.name] = tokens.slice(i).join(" ");
      i = tokens.length;
      continue;
    }
    if (i >= tokens.length) {
      if (part.kind === "param" && part.optional) continue;
      return { ok: false, incomplete: true, at: p };
    }
    if (part.kind === "param") {
      args[part.name] = tokens[i++];
      continue;
    }
    const m = literalMatch(tokens[i], part.alts);
    if (!m) return { ok: false, at: i };
    if (m.exact) exact++;
    args[`_${p}`] = m.word;
    i++;
  }
  if (i < tokens.length) return { ok: false, extra: true, at: i };
  return { ok: true, args, exact };
};

// ---------------------------------------------------------------- the router / switch CLI

const NETWORK_MODES = [
  "config-if",
  "config-subif",
  "config-router",
  "config-acl",
  "config-dhcp",
  "config-vlan",
  "config-line",
];

export class Cli {
  constructor(net, devId, state = null, { allowHost = false } = {}) {
    this.net = net;
    this.dev = net.dev(devId);
    need(allowHost || !isHost(this.dev), `${devId} is a host: use HostShell`);
    this.st = state || { mode: "user", ctx: {}, history: [], awaiting: null, pendingUser: null };
    this.commands = buildCommands();
  }

  get topo() {
    return this.net.topo;
  }

  prompt() {
    const h = this.dev.hostname;
    const m = this.st.mode;
    if (this.st.awaiting) return "Password: ";
    const sfx = {
      user: ">",
      priv: "#",
      config: "(config)#",
      "config-if": "(config-if)#",
      "config-subif": "(config-subif)#",
      "config-router": "(config-router)#",
      "config-acl":
        this.st.ctx.aclType === "standard" ? "(config-std-nacl)#" : "(config-ext-nacl)#",
      "config-dhcp": "(config-dhcp)#",
      "config-vlan": "(config-vlan)#",
      "config-line": "(config-line)#",
    }[m];
    return `${h}${sfx}`;
  }

  setMode(mode, ctx = {}) {
    this.st.mode = mode;
    this.st.ctx = ctx;
  }

  modeOk(modes) {
    const m = this.st.mode;
    return (
      modes.includes(m) ||
      (modes.includes("config-any") && (m === "config" || NETWORK_MODES.includes(m))) ||
      (modes.includes("priv") && m !== "user" && false)
    );
  }

  ifcs() {
    const c = this.st.ctx;
    return (c.ifcs || []).map((n) => this.dev.interfaces[n]).filter(Boolean);
  }

  candidates(tokens, forMode) {
    const out = [];
    for (const cmd of this.commands) {
      if (
        !cmd.modes.some(
          (m) =>
            m === forMode ||
            (m === "config-any" && (forMode === "config" || NETWORK_MODES.includes(forMode))) ||
            (m === "priv" &&
              forMode !== "user" &&
              !NETWORK_MODES.includes(forMode) &&
              forMode !== "config"),
        )
      )
        continue;
      const r = matchTokens(tokens, cmd.pat);
      if (r.ok || r.incomplete) out.push({ cmd, r });
    }
    return out;
  }

  exec(rawLine) {
    const line = String(rawLine ?? "")
      .replace(/\r?\n/g, " ")
      .trim();
    this.st.history.push(line);
    if (this.st.history.length > 200) this.st.history.shift();
    let output = "";
    try {
      if (this.st.awaiting === "enable-password") {
        this.st.awaiting = null;
        if (line === this.dev.enableSecret) this.setMode("priv");
        else output = "% Access denied";
        return { output, prompt: this.prompt(), mode: this.st.mode };
      }
      if (!line || line.startsWith("!"))
        return { output: "", prompt: this.prompt(), mode: this.st.mode };
      if (line.endsWith("?"))
        return { output: this.help(line.slice(0, -1)), prompt: this.prompt(), mode: this.st.mode };
      output = this.run(line) ?? "";
    } catch (e) {
      if (e instanceof CliError) output = e.message;
      else if (e.status === 422 || e.status === 404 || e.status === 400) output = `% ${e.message}`;
      else throw e;
    }
    return { output, prompt: this.prompt(), mode: this.st.mode };
  }

  run(line, { viaDo = false } = {}) {
    let tokens = line.split(/\s+/);
    let neg = false;
    let mode = this.st.mode;
    if (tokens[0].toLowerCase() === "do" && mode !== "user" && mode !== "priv") {
      return this.run(tokens.slice(1).join(" "), { viaDo: true });
    }
    if (viaDo) mode = "priv";
    if (tokens[0].toLowerCase() === "no" || tokens[0].toLowerCase() === "default") {
      neg = true;
      tokens = tokens.slice(1);
      if (!tokens.length) return INCOMPLETE;
    }
    let cands = this.candidates(tokens, mode).filter((c) => c.r.ok);
    // IOS lets global-configuration commands be typed inside any configuration sub-mode: it silently returns to global mode first.
    if (!cands.length && NETWORK_MODES.includes(mode) && !viaDo) {
      const global = this.candidates(tokens, "config").filter((c) => c.r.ok);
      if (global.length) {
        this.setMode("config");
        mode = "config";
        cands = global;
      }
    }
    if (!cands.length) {
      const partial = this.candidates(tokens, mode).filter((c) => c.r.incomplete);
      if (partial.length) return INCOMPLETE;
      // a config command typed in the wrong mode?
      const elsewhere = this.commands.some((c) => matchTokens(tokens, c.pat).ok);
      if (elsewhere && (mode === "user" || mode === "priv"))
        return mode === "user" ? "% Command authorization failed: use enable first" : INVALID;
      return INVALID;
    }
    cands.sort((a, b) => b.r.exact - a.r.exact);
    if (
      cands.length > 1 &&
      cands[0].r.exact === cands[1].r.exact &&
      cands[0].cmd !== cands[1].cmd
    ) {
      const words = [
        ...new Set(
          cands
            .filter((c) => c.r.exact === cands[0].r.exact)
            .map((c) => c.cmd.pattern.split(" ")[0]),
        ),
      ];
      if (words.length > 1) return `% Ambiguous command: "${line}"`;
    }
    const { cmd, r } = cands[0];
    if (neg && !cmd.neg) return INVALID;
    const ctx = {
      cli: this,
      net: this.net,
      dev: this.dev,
      topo: this.topo,
      st: this.st,
      args: r.args,
      neg,
      raw: line,
      mode: this.st.mode,
    };
    const out = cmd.run(ctx, r.args, neg);
    if (cmd.modes.includes("config-any") || cmd.modes.includes("config")) {
      this.net.dirty = true;
      this.net.invalidate();
    }
    return out;
  }

  help(prefix) {
    const tokens = prefix.trim() ? prefix.trim().split(/\s+/) : [];
    const endsSpace = /\s$/.test(prefix) || !prefix.trim();
    const words = new Map();
    const target = endsSpace ? tokens : tokens.slice(0, -1);
    const partial = endsSpace ? "" : tokens[tokens.length - 1].toLowerCase();
    let neg = false;
    let t = target;
    if (t[0] === "no") {
      neg = true;
      t = t.slice(1);
    }
    for (const cmd of this.commands) {
      if (
        !cmd.modes.some(
          (m) =>
            m === this.st.mode ||
            (m === "config-any" &&
              (this.st.mode === "config" || NETWORK_MODES.includes(this.st.mode))) ||
            (m === "priv" &&
              this.st.mode !== "user" &&
              this.st.mode !== "config" &&
              !NETWORK_MODES.includes(this.st.mode)),
        )
      )
        continue;
      if (neg && !cmd.neg) continue;
      let ok = true;
      let i = 0;
      for (; i < t.length && i < cmd.pat.length; i++) {
        const part = cmd.pat[i];
        if (part.kind === "lit") {
          if (!literalMatch(t[i], part.alts)) {
            ok = false;
            break;
          }
        } else if (part.kind === "rest") break;
      }
      if (!ok || (i < t.length && cmd.pat[i]?.kind !== "rest")) continue;
      const next = cmd.pat[t.length];
      if (!next) {
        words.set("<cr>", "");
        continue;
      }
      if (next.kind === "lit") {
        for (const a of next.alts) if (a.startsWith(partial)) words.set(a, cmd.help || "");
      } else if (!partial) words.set(`<${next.name}>`, cmd.help || "");
    }
    if (!words.size && !endsSpace) return INVALID;
    return [...words.entries()]
      .sort()
      .map(([w, h]) => `  ${w.padEnd(20)}${h}`)
      .join("\n");
  }

  complete(partial) {
    const tokens = partial.split(/\s+/);
    const last = tokens.pop().toLowerCase();
    const out = new Set();
    for (const cmd of this.commands) {
      let ok = true;
      for (let i = 0; i < tokens.length; i++) {
        const part = cmd.pat[i];
        if (!part || (part.kind === "lit" && !literalMatch(tokens[i], part.alts))) {
          ok = false;
          break;
        }
      }
      const next = cmd.pat[tokens.length];
      if (ok && next?.kind === "lit") for (const a of next.alts) if (a.startsWith(last)) out.add(a);
    }
    return [...out].sort();
  }
}

// ---------------------------------------------------------------- command table

const need4 = (c) => {
  if (c.dev.kind === "switch") throw bad("% This command requires a router or layer 3 switch");
};

const parseIfName = (dev, name) => {
  const full = normIfName(name);
  return full;
};

const maskedIp = (ipS, maskS) => {
  const ip = parseIp(ipS, "address");
  const len = maskToLen(maskS);
  return { ip, len };
};

const setIp = (c, i, ipS, maskS) => {
  const { ip, len } = maskedIp(ipS, maskS);
  if (len < 31 && (ip === networkOf(ip, len) || ip === broadcastOf(ip, len)))
    throw bad(`% Bad mask /${len} for address ${ipS}`);
  for (const o of Object.values(c.dev.interfaces)) {
    if (o === i || o.ip === null || o.ip === undefined) continue;
    if (inSubnet(ip, o.ip, o.len) || inSubnet(o.ip, ip, len))
      throw bad(`% ${ipS}/${len} overlaps with ${o.name}`);
  }
  i.ip = ip;
  i.len = len;
};

const forIfcs = (c, fn) => {
  for (const i of c.cli.ifcs()) fn(i);
};

const ensureIface = (c, name) => {
  const full = normIfName(name);
  const d = c.dev;
  if (d.interfaces[full]) return d.interfaces[full];
  const loop = /^Loopback(\d+)$/.exec(full);
  if (loop) {
    d.interfaces[full] = Object.assign(makeInterface(c.topo.scope, d.id, full, d.kind), {
      mode: "routed",
      shutdown: false,
    });
    return d.interfaces[full];
  }
  const svi = /^Vlan(\d+)$/.exec(full);
  if (svi) {
    need(isSwitch(d), `${d.id} cannot have VLAN interfaces`);
    const v = Number(svi[1]);
    need(v >= 1 && v <= 4094, `Invalid VLAN ${v}`);
    d.interfaces[full] = Object.assign(makeInterface(c.topo.scope, d.id, full, d.kind), {
      mode: "routed",
      shutdown: false,
    });
    return d.interfaces[full];
  }
  const sub = /^(.*)\.(\d+)$/.exec(full);
  if (sub) {
    const parent = d.interfaces[sub[1]];
    if (!parent) throw bad(`% Parent interface ${sub[1]} does not exist`);
    need(
      d.kind === "router" || d.kind === "firewall" || d.kind === "l3switch",
      "Sub-interfaces need a router",
    );
    d.interfaces[full] = Object.assign(makeInterface(c.topo.scope, d.id, full, d.kind), {
      mode: "routed",
      shutdown: false,
      mac: parent.mac,
    });
    return d.interfaces[full];
  }
  throw bad(`% Invalid interface ${name}`);
};

const rangeNames = (dev, spec) => {
  const m = /^(.+?)(\d+)\s*-\s*(\d+)$/.exec(spec.replace(/\s*-\s*/, " - ").replace(/ - /, "-"));
  if (!m) return [parseIfName(dev, spec)];
  const prefix = normIfName(`${m[1]}${m[2]}`).replace(/\d+$/, "");
  const a = Number(m[2]);
  const b = Number(m[3]);
  need(a <= b && b - a < 48, "Invalid interface range");
  const out = [];
  for (let k = a; k <= b; k++) {
    const n = `${prefix}${k}`;
    need(dev.interfaces[n], `% Interface ${n} does not exist`);
    out.push(n);
  }
  return out;
};

const hdr = (cols, rows, widths) => {
  const w =
    widths ||
    cols.map((c, k) => Math.max(c.length, ...rows.map((r) => String(r[k] ?? "").length)) + 2);
  const line = (r) =>
    r
      .map((x, k) => String(x ?? "").padEnd(w[k]))
      .join("")
      .trimEnd();
  return [line(cols), ...rows.map(line)].join("\n");
};

const statusText = (st) =>
  st.admin === "administratively down"
    ? "administratively down"
    : st.admin === "err-disabled"
      ? "err-disabled"
      : st.line;

function buildCommands() {
  const cmds = [];
  const add = (modes, pattern, help, run, neg = false) =>
    cmds.push({ modes, pattern, pat: parsePattern(pattern), help, run, neg });
  const EXEC = ["user", "priv"];
  const PRIV = ["priv"];
  const CONF = ["config"];
  const ANYC = ["config-any"];

  // ---- navigation
  add(["user"], "enable", "turn on privileged commands", (c) => {
    if (c.dev.enableSecret) {
      c.st.awaiting = "enable-password";
      return "";
    }
    c.cli.setMode("priv");
    return "";
  });
  add(["priv"], "disable", "turn off privileged commands", (c) => {
    c.cli.setMode("user");
  });
  add(EXEC, "exit|logout", "leave the session", (c) => {
    c.cli.setMode("user");
  });
  add(PRIV, "configure terminal", "enter configuration mode", (c) => {
    c.cli.setMode("config");
    return "Enter configuration commands, one per line.  End with CNTL/Z.";
  });
  add(ANYC, "exit", "leave this mode", (c) => {
    const m = c.st.mode;
    c.cli.setMode(
      m === "config"
        ? "priv"
        : m === "config-subif" ||
            m === "config-if" ||
            m === "config-router" ||
            m === "config-acl" ||
            m === "config-dhcp" ||
            m === "config-vlan" ||
            m === "config-line"
          ? "config"
          : "priv",
    );
  });
  add(ANYC, "end", "return to privileged mode", (c) => {
    c.cli.setMode("priv");
  });
  add(ANYC, "do <*cmd>", "run a privileged command", (c, a) => c.cli.run(a.cmd, { viaDo: true }));

  // ---- exec: housekeeping
  add(EXEC, "terminal length <n>", "set screen length", () => "");
  add(PRIV, "write|copy [<a>] [<b>] [<c>]", "save the running configuration", (c, a) => {
    if (a._0 === "copy" && !(a.a === "running-config" || /^run/.test(a.a || "")))
      throw bad(INVALID);
    c.dev.startup = renderConfig(c.dev);
    c.net.dirty = true;
    return "Building configuration...\n[OK]";
  });
  add(
    PRIV,
    "reload",
    "restart the device (runtime state is cleared, saved configuration is kept)",
    (c) => {
      const id = c.dev.id;
      delete c.net.rt.mac[id];
      delete c.net.rt.arp[id];
      delete c.net.rt.nat[id];
      delete c.net.rt.sessions[id];
      c.net.dirty = true;
      return "Proceed with reload? [confirm]\n\nSystem restarted: MAC table, ARP cache, NAT translations and sessions were cleared.";
    },
  );
  add(PRIV, "erase|clear [<a>] [<b>] [<c>] [<d>]", "erase or clear runtime tables", (c, a) => {
    const id = c.dev.id;
    const what = [a.a, a.b, a.c, a.d].filter(Boolean).join(" ").toLowerCase();
    if (a._0 === "erase") {
      c.dev.startup = null;
      c.net.dirty = true;
      return "[OK]\nErase of nvram: complete";
    }
    if (/^arp/.test(what) || /^ip arp/.test(what)) {
      c.net.rt.arp[id] = {};
      return "";
    }
    if (/^mac/.test(what)) {
      c.net.rt.mac[id] = {};
      return "";
    }
    if (/^ip nat trans/.test(what)) {
      c.net.rt.nat[id] = { entries: [], nextPort: 20000, hits: 0, misses: 0 };
      return "";
    }
    if (/^counters/.test(what)) {
      c.net.rt.counters[id] = {};
      return 'Clear "show interface" counters on all interfaces [confirm]';
    }
    if (/^ip dhcp binding/.test(what)) {
      c.net.rt.dhcp[id] = {};
      return "";
    }
    if (/^ip ospf process/.test(what))
      return "Reset ALL OSPF processes? [no]: (the simulator re-converges immediately)";
    throw bad(INVALID);
  });

  // ---- ping / traceroute
  add(EXEC, "ping <target> [<o1>] [<v1>] [<o2>] [<v2>] [<o3>] [<v3>]", "send ICMP echo", (c, a) => {
    const o = {};
    for (const [k, v] of [
      [a.o1, a.v1],
      [a.o2, a.v2],
      [a.o3, a.v3],
    ]) {
      if (!k) continue;
      if (v === undefined) throw bad(INCOMPLETE);
      if (/^rep/.test(k)) o.count = Number(v);
      else if (/^siz/.test(k)) o.size = Number(v) - 28 < 0 ? 0 : Number(v) - 28;
      else if (/^sou/.test(k))
        o.source = isIp(v) ? v : n2ip(c.dev.interfaces[normIfName(v)]?.ip ?? 0);
      else if (/^ttl/.test(k)) o.ttl = Number(v);
      else if (/^df/.test(k)) o.df = true;
      else throw bad(INVALID);
    }
    if (o.count === undefined) o.count = 5;
    const r = ping(c.net, c.dev.id, a.target, o);
    return renderPing(c.dev, r);
  });
  add(EXEC, "traceroute <target>", "trace the route", (c, a) =>
    renderTraceroute(c.dev, traceroute(c.net, c.dev.id, a.target, {})),
  );

  // ---- show
  const show = (pattern, help, run) => add(EXEC, `show|sh ${pattern}`, help, run);
  show(
    "version",
    "system hardware and software status",
    (c) =>
      `NETLAB IOS-like Software, Version 15.2(sim)\n${c.dev.hostname} uptime is ${Math.round(c.net.now / 1000)} seconds (simulated clock)\n${Object.keys(c.dev.interfaces).length} interfaces\nConfiguration register is 0x2102`,
  );
  show(
    "clock",
    "display the simulated clock",
    (c) =>
      `*${new Date(1767225600000 + c.net.now).toISOString().replace("T", " ").slice(0, 23)} UTC (simulated)`,
  );
  show("history", "commands entered", (c) => c.st.history.slice(-20).join("\n"));
  show(
    "running-config|run",
    "current configuration",
    (c) => `Building configuration...\n\nCurrent configuration:\n${renderConfig(c.dev)}`,
  );
  show("startup-config|start", "saved configuration", (c) =>
    c.dev.startup ? c.dev.startup : "startup-config is not present",
  );
  show("ip interface brief|int|interfaces <*x>", "interface summary", (c, a) => {
    const rows = Object.values(c.dev.interfaces)
      .filter(
        (i) =>
          !(
            isSwitch(c.dev) &&
            c.dev.kind === "switch" &&
            i.ip === null &&
            !/^Vlan/.test(i.name) &&
            false
          ),
      )
      .sort((x, y) => compareIf(x.name, y.name))
      .map((i) => {
        const st = ifaceStatus(c.topo, c.dev, i, c.net.idx);
        return [
          i.name,
          i.ip !== null && i.ip !== undefined ? n2ip(i.ip) : "unassigned",
          "YES",
          i.ip !== null && i.ip !== undefined ? "manual" : "unset",
          statusText(st),
          st.protocol,
        ];
      });
    return hdr(
      ["Interface", "IP-Address", "OK?", "Method", "Status", "Protocol"],
      rows,
      [24, 16, 5, 8, 24, 8],
    );
  });
  cmds.pop();
  add(EXEC, "show|sh ip interface brief", "interface summary", (c) => {
    const rows = Object.values(c.dev.interfaces)
      .sort((x, y) => compareIf(x.name, y.name))
      .map((i) => {
        const st = ifaceStatus(c.topo, c.dev, i, c.net.idx);
        return [
          i.name,
          i.ip !== null ? n2ip(i.ip) : "unassigned",
          "YES",
          i.ip !== null ? "manual" : "unset",
          statusText(st),
          st.protocol,
        ];
      });
    return hdr(
      ["Interface", "IP-Address", "OK?", "Method", "Status", "Protocol"],
      rows,
      [24, 16, 5, 8, 24, 8],
    );
  });
  add(EXEC, "show|sh interfaces|int [<x>]", "interface details", (c, a) => {
    const list = a.x
      ? [getIface(c.dev, a.x)]
      : Object.values(c.dev.interfaces).sort((x, y) => compareIf(x.name, y.name));
    const ctr = c.net.rt.counters[c.dev.id] || {};
    return list
      .map((i) => {
        const st = ifaceStatus(c.topo, c.dev, i, c.net.idx);
        const k = ctr[i.name] || {
          rxPackets: 0,
          txPackets: 0,
          rxBytes: 0,
          txBytes: 0,
          drops: 0,
          errors: 0,
          broadcasts: 0,
        };
        return [
          `${i.name} is ${st.admin === "up" ? st.line : st.admin}, line protocol is ${st.protocol}`,
          `  Hardware is Ethernet, address is ${ciscoMac(i.mac)} (bia ${ciscoMac(i.mac)})`,
          i.description ? `  Description: ${i.description}` : null,
          i.ip !== null
            ? `  Internet address is ${n2ip(i.ip)}/${i.len}`
            : "  Internet protocol processing disabled",
          `  MTU ${i.mtu} bytes, BW ${i.bandwidthKbps || i.speedMbps * 1000} Kbit/sec`,
          `  ${i.speedMbps} Mb/s, full-duplex`,
          `     ${k.rxPackets} packets input, ${k.rxBytes} bytes, ${k.broadcasts} broadcasts`,
          `     ${k.txPackets} packets output, ${k.txBytes} bytes`,
          `     ${k.drops} drops, ${k.errors} errors`,
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n");
  });
  add(EXEC, "show|sh interfaces|int status", "switch port status", (c) => {
    const rows = Object.values(c.dev.interfaces)
      .filter((i) => !/^(Vlan|Loopback)/.test(i.name))
      .sort((x, y) => compareIf(x.name, y.name))
      .map((i) => {
        const st = ifaceStatus(c.topo, c.dev, i, c.net.idx);
        return [
          shortIf(i.name),
          i.description.slice(0, 18),
          i.errDisabled
            ? "err-disabled"
            : st.line === "up"
              ? "connected"
              : st.admin === "up"
                ? "notconnect"
                : "disabled",
          i.mode === "trunk" ? "trunk" : i.mode === "access" ? String(i.accessVlan) : "routed",
          "a-full",
          `a-${i.speedMbps}`,
        ];
      });
    return hdr(["Port", "Name", "Status", "Vlan", "Duplex", "Speed"], rows, [10, 20, 14, 8, 8, 8]);
  });
  add(EXEC, "show|sh ip route|r [<x>]", "routing table", (c, a) => {
    const rib = c.net.rib(c.dev.id);
    if (a.x && isIp(a.x)) {
      const r = rib.lookup(ip2n(a.x));
      if (!r) return `% Network not in table`;
      return `Routing entry for ${n2ip(r.net)}/${r.len}\n  Known via "${r.code}", distance ${r.ad}, metric ${r.metric}\n${r.hops.map((h) => `  ${h.ip !== null && h.ip !== undefined ? `* ${n2ip(h.ip)}, via ${h.ifc}` : `directly connected, via ${h.ifc}`}`).join("\n")}`;
    }
    return showIpRoute(c.dev, rib);
  });
  add(EXEC, "show|sh ip protocols", "routing protocol summary", (c) => {
    const o = [];
    if (c.dev.ospf)
      o.push(
        `Routing Protocol is "ospf ${c.dev.ospf.pid}"`,
        `  Router ID ${n2ip(ospfRouterId(c.topo, c.dev))}`,
        "  Routing for Networks:",
        ...c.dev.ospf.networks.map((n) => `    ${n2ip(n.base)} ${n2ip(n.wild)} area ${n.area}`),
        c.dev.ospf.passive.length ? `  Passive Interface(s): ${c.dev.ospf.passive.join(", ")}` : "",
        `  Reference bandwidth unit is ${c.dev.ospf.refBandwidthMbps} mbps`,
      );
    if (c.dev.rip)
      o.push(
        'Routing Protocol is "rip"',
        `  Default version control: send version ${c.dev.rip.version}, receive version ${c.dev.rip.version}`,
        `  Automatic network summarization is ${c.dev.rip.autoSummary ? "" : "not "}in effect`,
        "  Routing for Networks:",
        ...c.dev.rip.networks.map((n) => `    ${n2ip(n.net)}`),
        c.dev.rip.passive.length ? `  Passive Interface(s): ${c.dev.rip.passive.join(", ")}` : "",
      );
    return o.filter(Boolean).join("\n") || "No routing protocol is configured";
  });
  add(EXEC, "show|sh ip ospf neighbor|nei", "OSPF neighbours", (c) => {
    const rows = (c.net.control.ospf.neighbors[c.dev.id] || []).map((n) => [
      n.neighborId,
      n.priority,
      n.state,
      n2ip(n.address),
      shortIf(n.ifc),
    ]);
    return rows.length
      ? hdr(["Neighbor ID", "Pri", "State", "Address", "Interface"], rows, [16, 6, 14, 16, 12])
      : "";
  });
  add(EXEC, "show|sh ip ospf database|data", "OSPF link-state database", (c) => {
    const ospf = c.net.control.ospf;
    const out = [];
    const rid = ospf.rid?.get(c.dev.id);
    if (rid !== undefined)
      out.push(`            OSPF Router with ID (${n2ip(rid)}) (Process ID ${c.dev.ospf.pid})`);
    for (const [area, l] of Object.entries(ospf.lsdb)) {
      out.push(
        "",
        `                Router Link States (Area ${area})`,
        ...l.routers.map((r) => `  ${r}  (router LSA)`),
      );
      if (l.transitNetworks.length)
        out.push(
          "",
          `                Net Link States (Area ${area})`,
          ...l.transitNetworks.map((n) => `  ${n}  (network LSA)`),
        );
      if (l.stubNetworks.length)
        out.push(
          "",
          `                Stub networks (Area ${area})`,
          ...l.stubNetworks.map((s) => `  ${s.prefix} from ${s.router} cost ${s.cost}`),
        );
    }
    return out.join("\n");
  });
  add(EXEC, "show|sh ip ospf interface brief", "OSPF interfaces", (c) => {
    const rows = [...(c.net.control.ospf.enabled?.values() || [])]
      .filter((e) => e.d.id === c.dev.id)
      .map((e) => [
        shortIf(e.i.name),
        1,
        e.area,
        `${n2ip(e.i.ip)}/${e.i.len}`,
        e.cost,
        e.passive ? "PASSIVE" : "UP",
      ]);
    return hdr(
      ["Interface", "PID", "Area", "IP Address/Mask", "Cost", "State"],
      rows,
      [14, 6, 8, 20, 8, 10],
    );
  });
  add(EXEC, "show|sh ip rip database", "RIP database", (c) => {
    const t = c.net.control.rip.tables?.get(c.dev.id);
    if (!t) return "";
    return [...t.table.values()]
      .map(
        (e) =>
          `${n2ip(e.net)}/${e.len}  ${e.local ? "directly connected" : `[${e.metric}] via ${n2ip(e.hop)}, ${e.ifc}`}`,
      )
      .join("\n");
  });
  add(EXEC, "show|sh vlan brief|bri", "VLAN summary", (c) => {
    const rows = Object.entries(c.dev.vlans).map(([id, v]) => [
      id,
      v.name,
      "active",
      Object.values(c.dev.interfaces)
        .filter((p) => p.mode === "access" && p.accessVlan === Number(id) && !/^Vlan/.test(p.name))
        .map((p) => shortIf(p.name))
        .join(", "),
    ]);
    return hdr(["VLAN", "Name", "Status", "Ports"], rows, [6, 20, 10, 60]);
  });
  add(EXEC, "show|sh mac address-table|mac-address-table [<x>]", "MAC address table", (c) => {
    const rows = [];
    for (const m of c.dev.macStatic) rows.push([m.vlan, ciscoMac(m.mac), "STATIC", shortIf(m.ifc)]);
    for (const [vlan, t] of Object.entries(c.net.rt.mac[c.dev.id] || {}))
      for (const [mac, e] of Object.entries(t))
        if (c.net.now - e.at <= 300000)
          rows.push([vlan, ciscoMac(mac), "DYNAMIC", e.ifc === "CPU" ? "CPU" : shortIf(e.ifc)]);
    rows.sort((a, b) => Number(a[0]) - Number(b[0]) || a[1].localeCompare(b[1]));
    return `          Mac Address Table\n-------------------------------------------\n${hdr(["Vlan", "Mac Address", "Type", "Ports"], rows, [6, 18, 10, 10])}\nTotal Mac Addresses for this criterion: ${rows.length}`;
  });
  const arpTable = (c) => {
    const rows = Object.entries(c.net.rt.arp[c.dev.id] || {}).map(([ip, e]) => [
      "Internet",
      n2ip(Number(ip)),
      Math.round((c.net.now - e.at) / 60000),
      ciscoMac(e.mac),
      "ARPA",
      e.ifc,
    ]);
    for (const i of Object.values(c.dev.interfaces))
      if (i.ip !== null) rows.push(["Internet", n2ip(i.ip), "-", ciscoMac(i.mac), "ARPA", i.name]);
    return hdr(
      ["Protocol", "Address", "Age(min)", "Hardware Addr", "Type", "Interface"],
      rows,
      [10, 16, 10, 18, 7, 24],
    );
  };
  add(EXEC, "show|sh arp", "ARP table", arpTable);
  add(EXEC, "show|sh ip arp", "ARP table", arpTable);
  add(EXEC, "show|sh spanning-tree [<v>] [<n>]", "spanning tree state", (c, a) => {
    const per = c.net.stp.perSwitch[c.dev.id] || {};
    const only = a.n ? String(a.n) : null;
    const out = [];
    for (const [vlan, info] of Object.entries(per)) {
      if (only && vlan !== only) continue;
      out.push(
        `VLAN${String(vlan).padStart(4, "0")}`,
        `  Spanning tree enabled protocol ${c.dev.stp.mode === "rapid-pvst" ? "rstp" : "ieee"}`,
        `  Root ID    ${info.isRoot ? "This bridge is the root" : `Cost ${info.rootPathCost}, Port ${info.rootPort}`}`,
        `  Bridge ID  Priority ${info.bridgeId.split(".")[0]}  Address ${ciscoMac(info.bridgeId.split(".")[1])}`,
        "",
      );
      out.push(
        hdr(
          ["Interface", "Role", "Sts", "Cost"],
          info.ports.map((p) => [
            shortIf(p.ifc),
            p.role === "alternate" ? "Altn" : p.role === "root" ? "Root" : "Desg",
            p.state === "blocking" ? "BLK" : "FWD",
            p.cost,
          ]),
          [14, 8, 6, 6],
        ),
        "",
      );
    }
    return out.join("\n") || "No spanning tree instances exist";
  });
  add(EXEC, "show|sh interfaces|int trunk", "trunk ports", (c) => {
    const rows = Object.values(c.dev.interfaces)
      .filter((i) => i.mode === "trunk")
      .map((i) => [
        shortIf(i.name),
        "on",
        "802.1q",
        ifaceStatus(c.topo, c.dev, i, c.net.idx).line === "up" ? "trunking" : "not-trunking",
        i.nativeVlan,
        i.trunkAllowed === null ? "1-4094" : formatVlanList(i.trunkAllowed),
      ]);
    return hdr(
      ["Port", "Mode", "Encap", "Status", "Native", "Allowed vlans"],
      rows,
      [10, 6, 8, 14, 8, 20],
    );
  });
  const showAcls = (c, a) => {
    const out = [];
    for (const [name, acl] of Object.entries(c.dev.acls)) {
      if (a.x && a.x !== name) continue;
      out.push(`${acl.type === "standard" ? "Standard" : "Extended"} IP access list ${name}`);
      let n = 0;
      acl.rules.forEach((r, k) => {
        if (r.remark !== undefined) {
          out.push(`    remark ${r.remark}`);
          return;
        }
        n++;
        const hits = c.net.rt.aclHits[c.dev.id]?.[name]?.[k];
        out.push(`    ${n * 10} ${ruleText(r, acl.type)}${hits ? ` (${hits} matches)` : ""}`);
      });
    }
    return out.join("\n");
  };
  add(EXEC, "show|sh access-lists [<x>]", "access lists with hit counters", showAcls);
  add(EXEC, "show|sh ip access-lists [<x>]", "access lists with hit counters", showAcls);
  add(EXEC, "show|sh ip nat translations", "NAT translations", (c) => {
    const rows = natRows(c.net.rt, c.dev.id, c.net.now).map((r) => [
      r.protocol,
      r.insideGlobal,
      r.insideLocal,
      r.outsideLocal,
      r.outsideGlobal,
    ]);
    return hdr(
      ["Pro", "Inside global", "Inside local", "Outside local", "Outside global"],
      rows,
      [6, 24, 24, 24, 24],
    );
  });
  add(EXEC, "show|sh ip nat statistics", "NAT statistics", (c) => {
    const st = natState(c.net.rt, c.dev.id);
    return `Total active translations: ${st.entries.length}\nHits: ${st.hits}  Misses: ${st.misses}\nInside interfaces: ${Object.values(
      c.dev.interfaces,
    )
      .filter((i) => i.natRole === "inside")
      .map((i) => i.name)
      .join(", ")}\nOutside interfaces: ${Object.values(c.dev.interfaces)
      .filter((i) => i.natRole === "outside")
      .map((i) => i.name)
      .join(", ")}`;
  });
  add(EXEC, "show|sh ip dhcp binding", "DHCP leases", (c) =>
    hdr(
      ["IP address", "Hardware address", "State", "Lease expires in (s)"],
      dhcpRows(c.dev, c.net.rt, c.net.now).map((r) => [
        r.ip,
        ciscoMac(r.mac),
        r.state,
        r.expiresInSec,
      ]),
      [18, 20, 10, 22],
    ),
  );
  add(EXEC, "show|sh ip dhcp pool", "DHCP pool utilisation", (c) =>
    dhcpPoolStats(c.dev, c.net.rt, c.net.now)
      .map(
        (p) =>
          `Pool ${p.pool}:\n  Network ${p.network}, ${p.usable} usable addresses, ${p.leased} leased (${p.utilisationPct}%)`,
      )
      .join("\n"),
  );
  add(EXEC, "show|sh ip dhcp snooping binding", "DHCP snooping bindings", (c) =>
    hdr(
      ["MacAddress", "IpAddress", "VLAN"],
      (c.net.rt.snooping[c.dev.id] || []).map((b) => [ciscoMac(b.mac), b.ip, b.vlan]),
      [18, 16, 6],
    ),
  );
  add(EXEC, "show|sh port-security [<x>] [<y>]", "port security", (c) => {
    const rows = Object.values(c.dev.interfaces)
      .filter((i) => i.portSecurity.enabled)
      .map((i) => [
        shortIf(i.name),
        i.portSecurity.max,
        i.portSecurity.macs.length,
        i.portSecurity.violation,
        i.errDisabled ? "Secure-shutdown" : "Secure-up",
      ]);
    return hdr(
      ["Secure Port", "MaxSecureAddr", "CurrentAddr", "Violation", "Status"],
      rows,
      [14, 16, 14, 12, 18],
    );
  });
  add(EXEC, "show|sh cdp neighbors|nei [<x>]", "directly connected devices", (c) => {
    const rows = [];
    for (const l of c.topo.links) {
      if (!l.up) continue;
      const mine = l.a.dev === c.dev.id ? [l.a, l.b] : l.b.dev === c.dev.id ? [l.b, l.a] : null;
      if (!mine) continue;
      const other = c.topo.devices[mine[1].dev];
      rows.push([
        other.hostname,
        shortIf(mine[0].ifc),
        150,
        other.kind === "router"
          ? "R"
          : other.kind === "switch"
            ? "S"
            : other.kind === "l3switch"
              ? "R S"
              : "H",
        other.kind,
        shortIf(mine[1].ifc),
      ]);
    }
    return hdr(
      ["Device ID", "Local Intrfce", "Holdtme", "Capability", "Platform", "Port ID"],
      rows,
      [18, 16, 10, 12, 12, 12],
    );
  });
  add(EXEC, "show|sh logging|log", "syslog buffer", (c) =>
    showLogging(c.net.rt, c.dev.id, c.net.now),
  );
  add(
    EXEC,
    "show|sh standby [<x>]",
    "first-hop redundancy groups",
    (c) => showStandby(c.dev, c.net.fhrp.roles) || "No standby groups are configured",
  );
  add(EXEC, "show|sh ip dns", "DNS server records", (c) =>
    c.dev.dnsServer.records.map((r) => `${r.name}  ${r.type}  ${r.value}`).join("\n"),
  );

  // ---- global configuration
  add(
    CONF,
    "hostname <name>",
    "set the device name",
    (c, a, neg) => {
      if (neg) c.dev.hostname = c.dev.id;
      else {
        need(/^[\w-]{1,30}$/.test(a.name), "Invalid hostname");
        c.dev.hostname = a.name;
      }
    },
    true,
  );
  add(
    CONF,
    "enable secret|password <pw>",
    "privileged password",
    (c, a, neg) => {
      c.dev.enableSecret = neg ? null : a.pw;
    },
    true,
  );
  add(
    CONF,
    "username <name> [<o1>] [<v1>] [<o2>] [<v2>]",
    "local user",
    (c, a, neg) => {
      c.dev.users = c.dev.users.filter((u) => u.name !== a.name);
      if (!neg)
        c.dev.users.push({
          name: a.name,
          privilege: a.o1 === "privilege" ? Number(a.v1) : 1,
          secret: a.o2 === "secret" || a.o2 === "password" ? a.v2 : a.o1 === "secret" ? a.v1 : "",
        });
    },
    true,
  );
  add(
    CONF,
    "banner motd <*text>",
    "login banner",
    (c, a, neg) => {
      c.dev.banner = neg ? "" : a.text.replace(/^(.)(.*)\1$/, "$2");
    },
    true,
  );
  add(
    CONF,
    "ip routing",
    "enable IP routing (layer 3 switch)",
    (c, a, neg) => {
      need(c.dev.kind !== "switch", "This switch has no layer 3 capability");
      c.dev.ipRouting = !neg;
    },
    true,
  );
  add(
    CONF,
    "ip domain-lookup|domain-name|cef|classless|subnet-zero [<x>]",
    "ignored in the lab",
    () => "",
    true,
  );
  add(
    CONF,
    "ip default-gateway <gw>",
    "management default gateway (switch)",
    (c, a, neg) => {
      c.dev.mgmt.defaultGateway = neg ? null : parseIp(a.gw, "gateway");
    },
    true,
  );
  add(
    CONF,
    "ip route <net> <mask> <nh> [<ad>]",
    "static route",
    (c, a, neg) => {
      const net = parseIp(a.net, "network");
      const len = maskToLen(a.mask);
      const isIf = !isIp(a.nh);
      const nextHop = isIf ? null : parseIp(a.nh, "next hop");
      const iface = isIf ? normIfName(a.nh) : null;
      if (isIf && !c.dev.interfaces[iface]) throw bad(`% Invalid interface ${a.nh}`);
      const same = (r) =>
        r.net === networkOf(net, len) &&
        r.len === len &&
        r.nextHop === nextHop &&
        r.iface === iface;
      if (neg) {
        c.dev.routes = c.dev.routes.filter((r) => !same(r));
        return;
      }
      if (!c.dev.routes.some(same))
        c.dev.routes.push({
          net: networkOf(net, len),
          len,
          nextHop,
          iface,
          ad: a.ad ? Number(a.ad) : 1,
        });
    },
    true,
  );
  add(CONF, "interface|int range <x> [<y>] [<z>]", "select interfaces", (c, a) => {
    if (/^ran/.test(a.x) || (a._0 === undefined && false)) throw bad(INVALID);
    const spec = [a.x, a.y, a.z].filter(Boolean).join(" ");
    c.cli.setMode("config-if", { ifcs: rangeNames(c.dev, spec) });
    for (const n of c.st.ctx.ifcs) ensureIface(c, n);
  });
  cmds.pop();
  add(
    CONF,
    "interface|int <x>",
    "select an interface",
    (c, a, neg) => {
      if (neg) {
        const full = normIfName(a.x);
        if (/^(Loopback|Vlan)\d+$/.test(full) || full.includes(".")) delete c.dev.interfaces[full];
        return;
      }
      const i = ensureIface(c, a.x);
      c.cli.setMode(i.name.includes(".") ? "config-subif" : "config-if", { ifcs: [i.name] });
    },
    true,
  );
  add(CONF, "interface|int range <x> [<y>] [<z>]", "select several interfaces", (c, a) => {
    const spec = [a.x, a.y, a.z].filter(Boolean).join(" ");
    c.cli.setMode("config-if", { ifcs: rangeNames(c.dev, spec) });
  });
  cmds[cmds.length - 1].pat = parsePattern("interface|int range <x> [<y>] [<z>]");
  add(
    CONF,
    "vlan <id>",
    "create a VLAN",
    (c, a, neg) => {
      need(isSwitch(c.dev), "VLANs exist on switches");
      const ids = parseVlanList(a.id);
      if (neg) {
        for (const v of ids) delete c.dev.vlans[v];
        return;
      }
      for (const v of ids) c.dev.vlans[v] ||= { name: `VLAN${String(v).padStart(4, "0")}` };
      c.cli.setMode("config-vlan", { vlans: ids });
    },
    true,
  );
  add(
    CONF,
    "mac address-table static <mac> vlan <v> interface <x>",
    "static MAC entry",
    (c, a, neg) => {
      const mac = normMac(a.mac);
      const vlan = Number(a.v);
      const ifc = normIfName(a.x);
      c.dev.macStatic = c.dev.macStatic.filter((e) => !(e.mac === mac && e.vlan === vlan));
      if (!neg) c.dev.macStatic.push({ mac, vlan, ifc });
    },
    true,
  );
  add(CONF, "spanning-tree mode <m>", "STP mode", (c, a) => {
    need(["pvst", "rapid-pvst", "mst"].includes(a.m), "mode must be pvst or rapid-pvst");
    c.dev.stp.mode = a.m === "mst" ? "rapid-pvst" : a.m;
  });
  add(
    CONF,
    "spanning-tree vlan <v> priority|root <p> [<q>]",
    "STP bridge priority",
    (c, a, neg) => {
      for (const v of parseVlanList(a.v)) {
        if (neg) {
          delete c.dev.stp.priority[v];
          continue;
        }
        if (a._2 === "root") {
          const roots = Object.values(c.topo.devices)
            .filter((d) => d !== c.dev && d.stp?.priority !== undefined)
            .map((d) => d.stp.priority[v] ?? 32768);
          const lowest = roots.length ? Math.min(...roots) : 32768;
          c.dev.stp.priority[v] =
            a.p === "secondary" ? 28672 : lowest <= 24576 ? Math.max(0, lowest - 4096) : 24576;
        } else {
          const p = Number(a.p);
          need(p % 4096 === 0 && p >= 0 && p <= 61440, "priority must be a multiple of 4096");
          c.dev.stp.priority[v] = p;
        }
      }
    },
    true,
  );
  add(
    CONF,
    "spanning-tree vlan <v>",
    "enable or disable STP for VLANs",
    (c, a, neg) => {
      const list = parseVlanList(a.v);
      c.dev.stp.disabledVlans = c.dev.stp.disabledVlans || [];
      if (neg) {
        c.dev.stp.disabledVlans = [...new Set([...c.dev.stp.disabledVlans, ...list])];
        if (list.length > 100) c.dev.stp.enabled = false;
      } else {
        c.dev.stp.disabledVlans = c.dev.stp.disabledVlans.filter((x) => !list.includes(x));
        c.dev.stp.enabled = true;
      }
    },
    true,
  );

  // ---- DHCP / DNS / NAT / ACL (global)
  add(
    CONF,
    "ip dhcp pool <name>",
    "DHCP pool",
    (c, a, neg) => {
      if (neg) {
        delete c.dev.dhcp.pools[a.name];
        return;
      }
      c.dev.dhcp.pools[a.name] ||= { net: 0, len: 24, excluded: [], dns: [] };
      c.cli.setMode("config-dhcp", { pool: a.name });
    },
    true,
  );
  add(
    CONF,
    "ip dhcp excluded-address <lo> [<hi>]",
    "addresses the server must not hand out",
    (c, a, neg) => {
      const lo = parseIp(a.lo, "address");
      const hi = a.hi ? parseIp(a.hi, "address") : lo;
      need(lo <= hi, "Invalid range");
      const hit = Object.values(c.dev.dhcp.pools).filter((p) => inSubnet(lo, p.net, p.len));
      need(hit.length || Object.keys(c.dev.dhcp.pools).length === 0 || true, "");
      for (const p of Object.values(c.dev.dhcp.pools)) {
        p.excluded ||= [];
        if (inSubnet(lo, p.net, p.len)) {
          p.excluded = p.excluded.filter(([x, y]) => !(x === lo && y === hi));
          if (!neg) p.excluded.push([lo, hi]);
        }
      }
      c.dev.dhcpExcludedPending = c.dev.dhcpExcludedPending || [];
      if (!hit.length && !neg) c.dev.dhcpExcludedPending.push([lo, hi]);
    },
    true,
  );
  add(
    CONF,
    "ip dhcp snooping [<x>] [<v>]",
    "DHCP snooping",
    (c, a, neg) => {
      need(isSwitch(c.dev), "DHCP snooping runs on switches");
      if (a.x === "vlan") {
        const l = parseVlanList(a.v);
        c.dev.security.snoopingVlans = neg
          ? c.dev.security.snoopingVlans.filter((x) => !l.includes(x))
          : [...new Set([...c.dev.security.snoopingVlans, ...l])];
      }
    },
    true,
  );
  add(
    CONF,
    "ip arp inspection vlan <v>",
    "dynamic ARP inspection",
    (c, a, neg) => {
      const l = parseVlanList(a.v);
      c.dev.security.dai = neg
        ? c.dev.security.dai.filter((x) => !l.includes(x))
        : [...new Set([...c.dev.security.dai, ...l])];
    },
    true,
  );
  add(
    CONF,
    "ip source binding <mac> vlan <v> <ip>",
    "static DHCP-snooping binding",
    (c, a, neg) => {
      const b = { mac: normMac(a.mac), vlan: Number(a.v), ip: a.ip };
      c.dev.security.bindings = c.dev.security.bindings.filter(
        (x) => !(x.mac === b.mac && x.ip === b.ip),
      );
      if (!neg) c.dev.security.bindings.push(b);
    },
    true,
  );
  add(
    CONF,
    "ip dns server",
    "run a DNS server on this device",
    (c, a, neg) => {
      c.dev.dnsServer.enabled = !neg;
    },
    true,
  );
  add(
    CONF,
    "ip dns record <name> <type> [<value>] [<pref>]",
    "add a DNS record",
    (c, a, neg) => {
      const type = a.type.toUpperCase();
      need(DNS_TYPES[type], `Unsupported record type ${a.type}`);
      if (!neg && a.value === undefined) throw bad(INCOMPLETE);
      if (!neg && type === "A") parseIp(a.value, "address");
      c.dev.dnsServer.records = c.dev.dnsServer.records.filter(
        (r) => !(r.name === a.name && r.type === type && (neg ? true : r.value === a.value)),
      );
      if (!neg)
        c.dev.dnsServer.records.push({
          name: a.name,
          type,
          value: a.value,
          ...(type === "MX" ? { pref: Number(a.pref || 10) } : {}),
          ttl: 300,
        });
    },
    true,
  );
  add(
    CONF,
    "ip dns forwarder <ip>",
    "upstream DNS server",
    (c, a, neg) => {
      const ip = parseIp(a.ip, "address");
      c.dev.dnsServer.forwarders = neg
        ? c.dev.dnsServer.forwarders.filter((x) => x !== ip)
        : [...new Set([...c.dev.dnsServer.forwarders, ip])];
    },
    true,
  );
  add(
    CONF,
    "ip name-server <ip>",
    "DNS server used by this device",
    (c, a, neg) => {
      const ip = parseIp(a.ip, "address");
      c.dev.host.dns = neg
        ? c.dev.host.dns.filter((x) => x !== ip)
        : [...new Set([...c.dev.host.dns, ip])];
    },
    true,
  );
  add(
    CONF,
    "ip nat pool <name> <lo> <hi> netmask <mask>",
    "NAT address pool",
    (c, a, neg) => {
      if (neg) {
        delete c.dev.nat.pools[a.name];
        return;
      }
      const start = parseIp(a.lo, "address");
      const end = parseIp(a.hi, "address");
      need(start <= end, "Invalid pool range");
      c.dev.nat.pools[a.name] = { start, end, len: maskToLen(a.mask) };
    },
    true,
  );
  add(
    CONF,
    "ip nat inside source list <acl> pool <pool> [<ov>]",
    "dynamic NAT with a pool",
    (c, a, neg) => {
      c.dev.nat.rules = c.dev.nat.rules.filter(
        (r) => !(r.kind === "dynamic" && r.acl === a.acl && !r.interface),
      );
      if (!neg) {
        need(c.dev.nat.pools[a.pool], `NAT pool ${a.pool} is not defined`);
        c.dev.nat.rules.push({
          kind: "dynamic",
          acl: a.acl,
          pool: a.pool,
          overload: a.ov === "overload",
        });
      }
    },
    true,
  );
  add(
    CONF,
    "ip nat inside source list <acl> interface <x> [<ov>]",
    "PAT through an interface address",
    (c, a, neg) => {
      const ifc = normIfName(a.x);
      c.dev.nat.rules = c.dev.nat.rules.filter(
        (r) => !(r.kind === "dynamic" && r.acl === a.acl && r.interface),
      );
      if (!neg) {
        need(c.dev.interfaces[ifc], `Invalid interface ${a.x}`);
        c.dev.nat.rules.push({
          kind: "dynamic",
          acl: a.acl,
          interface: ifc,
          overload: a.ov === "overload",
        });
      }
    },
    true,
  );
  add(
    CONF,
    "ip nat inside source static <a> <b> [<c>] [<d>]",
    "static NAT",
    (c, a, neg) => {
      let rule;
      if (a.a === "tcp" || a.a === "udp")
        rule = {
          kind: "static",
          proto: a.a,
          inside: parseIp(a.b, "address"),
          port: portNumber(a.c),
          outside: parseIp(a.d, "address"),
        };
      else
        rule = {
          kind: "static",
          inside: parseIp(a.a, "address"),
          outside: parseIp(a.b, "address"),
        };
      if (rule.proto && a.d === undefined) throw bad(INCOMPLETE);
      c.dev.nat.rules = c.dev.nat.rules.filter(
        (r) => !(r.kind === "static" && r.inside === rule.inside && r.port === rule.port),
      );
      if (!neg) c.dev.nat.rules.push(rule);
    },
    true,
  );
  add(
    CONF,
    "access-list <n> <*rule>",
    "numbered access list",
    (c, a, neg) => {
      const type = standardOrExtended(a.n);
      if (neg) {
        delete c.dev.acls[a.n];
        return;
      }
      const acl = (c.dev.acls[a.n] ||= makeAcl(type));
      acl.rules.push(parseRule(a.rule, type));
    },
    true,
  );
  add(
    CONF,
    "ip access-list <type> <name>",
    "named access list",
    (c, a, neg) => {
      need(a.type === "standard" || a.type === "extended", "type must be standard or extended");
      if (neg) {
        delete c.dev.acls[a.name];
        return;
      }
      c.dev.acls[a.name] ||= makeAcl(a.type);
      c.cli.setMode("config-acl", { acl: a.name, aclType: c.dev.acls[a.name].type });
    },
    true,
  );
  add(
    CONF,
    "router ospf <pid>",
    "OSPF process",
    (c, a, neg) => {
      if (neg) {
        c.dev.ospf = null;
        return;
      }
      c.dev.ospf ||= {
        pid: Number(a.pid),
        routerId: null,
        networks: [],
        passive: [],
        defaultOriginate: false,
        refBandwidthMbps: 100,
        redistribute: {},
      };
      c.cli.setMode("config-router", { proto: "ospf" });
    },
    true,
  );
  add(
    CONF,
    "router rip",
    "RIP process",
    (c, a, neg) => {
      if (neg) {
        c.dev.rip = null;
        return;
      }
      c.dev.rip ||= {
        version: 2,
        networks: [],
        passive: [],
        autoSummary: false,
        defaultOriginate: false,
        redistribute: {},
      };
      c.cli.setMode("config-router", { proto: "rip" });
    },
    true,
  );
  add(
    CONF,
    "line|logging|clock|ntp|crypto|aaa|snmp-server|cdp|lldp|errdisable <*x>",
    "accepted, no effect in the lab",
    () => "",
    true,
  );
  add(CONF, "ip ssh|http <*x>", "accepted, no effect in the lab", () => "", true);
  add(
    CONF,
    "service <proto> <port> [<o>] [<n>]",
    "listening service on a server or device",
    (c, a, neg) => {
      if (a.proto !== "tcp" && a.proto !== "udp") return "";
      const port = portNumber(a.port);
      c.dev.services = c.dev.services.filter((s) => !(s.proto === a.proto && s.port === port));
      if (!neg)
        c.dev.services.push({
          proto: a.proto,
          port,
          name: a.o === "name" ? a.n : String(port),
          enabled: a.o !== "disabled",
        });
    },
    true,
  );

  // ---- interface sub-mode
  const IF = ["config-if", "config-subif"];
  add(
    IF,
    "ip address [<ip>] [<mask>]",
    "interface address",
    (c, a, neg) => {
      if (!neg && (a.ip === undefined || a.mask === undefined)) throw bad(INCOMPLETE);
      forIfcs(c, (i) => {
        if (neg) {
          i.ip = null;
          i.len = null;
          return;
        }
        if (isSwitch(c.dev) && i.mode !== "routed" && !/^Vlan/.test(i.name))
          throw bad('% This is a switch port: use "no switchport" first or an SVI');
        setIp(c, i, a.ip, a.mask);
      });
    },
    true,
  );
  add(IF, "ip address dhcp", "obtain an address by DHCP (hosts)", () => {
    throw bad("% Interface DHCP clients run on PCs and servers in this lab");
  });
  add(
    IF,
    "shutdown|shut",
    "disable the interface",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.shutdown = !neg;
        if (!neg) i.errDisabled = false;
      }),
    true,
  );
  add(
    IF,
    "description <*t>",
    "interface description",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.description = neg ? "" : a.t.slice(0, 80);
      }),
    true,
  );
  add(
    IF,
    "speed <s>",
    "port speed",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (neg || a.s === "auto") {
          i.speedMbps = i.name.startsWith("Fast") ? 100 : 1000;
          return;
        }
        need([10, 100, 1000, 10000].includes(Number(a.s)), "speed must be 10, 100, 1000 or auto");
        i.speedMbps = Number(a.s);
      }),
    true,
  );
  add(IF, "duplex <d>", "duplex", () => "", true);
  add(
    IF,
    "mtu <n>",
    "maximum transmission unit",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        const n = neg ? 1500 : Number(a.n);
        need(n >= 576 && n <= 9216, "MTU must be between 576 and 9216");
        i.mtu = n;
      }),
    true,
  );
  add(
    IF,
    "bandwidth <kbps>",
    "bandwidth for routing metrics",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.bandwidthKbps = neg ? null : Number(a.kbps);
      }),
    true,
  );
  add(
    IF,
    "encapsulation dot1q <v>",
    "sub-interface VLAN (router on a stick)",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        need(i.name.includes("."), "encapsulation is for sub-interfaces");
        i.encap = neg ? null : Number(a.v);
      }),
    true,
  );
  add(IF, "no switchport", "make this a routed port", (c) =>
    forIfcs(c, (i) => {
      need(c.dev.kind === "l3switch", "Only layer 3 switches have routed ports");
      i.mode = "routed";
    }),
  );
  cmds[cmds.length - 1].pat = parsePattern("switchport");
  cmds[cmds.length - 1].neg = true;
  cmds[cmds.length - 1].run = (c, a, neg) =>
    forIfcs(c, (i) => {
      need(isSwitch(c.dev), "switchport is a switch command");
      if (neg) {
        need(c.dev.kind === "l3switch", "Only layer 3 switches have routed ports");
        i.mode = "routed";
      } else if (i.mode === "routed") i.mode = "access";
    });
  add(IF, "switchport mode <m>", "access or trunk", (c, a) =>
    forIfcs(c, (i) => {
      need(isSwitch(c.dev), "switchport is a switch command");
      need(a.m === "access" || a.m === "trunk", "mode must be access or trunk");
      i.mode = a.m;
    }),
  );
  add(
    IF,
    "switchport access vlan <v>",
    "access VLAN",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        const v = neg ? 1 : Number(a.v);
        need(v >= 1 && v <= 4094, "VLAN out of range");
        i.accessVlan = v;
        i.mode = "access";
        if (!c.dev.vlans[v]) {
          c.dev.vlans[v] = { name: `VLAN${String(v).padStart(4, "0")}` };
        }
      }),
    true,
  );
  add(
    IF,
    "switchport trunk native vlan <v>",
    "native VLAN",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.nativeVlan = neg ? 1 : Number(a.v);
      }),
    true,
  );
  add(
    IF,
    "switchport trunk allowed vlan <op> [<list>]",
    "VLANs carried on the trunk",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        const op = a.op;
        if (neg || op === "all") {
          i.trunkAllowed = null;
          return;
        }
        if (op === "none") {
          i.trunkAllowed = [];
          return;
        }
        if (op === "add") {
          if (i.trunkAllowed !== null)
            i.trunkAllowed = [...new Set([...i.trunkAllowed, ...parseVlanList(a.list)])].sort(
              (x, y) => x - y,
            );
          return;
        }
        if (op === "remove") {
          const all = i.trunkAllowed ?? Array.from({ length: 4094 }, (_, k) => k + 1);
          const rm = parseVlanList(a.list);
          i.trunkAllowed = all.filter((x) => !rm.includes(x));
          return;
        }
        i.trunkAllowed = parseVlanList(op);
      }),
    true,
  );
  add(
    IF,
    "ip access-group <acl> <dir>",
    "apply an ACL to the interface",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        need(a.dir === "in" || a.dir === "out", "direction must be in or out");
        if (neg) {
          if (a.dir === "in") i.aclIn = null;
          else i.aclOut = null;
          return;
        }
        if (a.dir === "in") i.aclIn = a.acl;
        else i.aclOut = a.acl;
      }),
    true,
  );
  add(
    IF,
    "ip nat <role>",
    "NAT inside / outside",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        need(a.role === "inside" || a.role === "outside", "use inside or outside");
        i.natRole = neg ? null : a.role;
      }),
    true,
  );
  add(
    IF,
    "ip helper-address <ip>",
    "DHCP relay target",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        const ip = parseIp(a.ip, "address");
        i.dhcpHelper = neg
          ? i.dhcpHelper.filter((x) => x !== ip)
          : [...new Set([...i.dhcpHelper, ip])];
      }),
    true,
  );
  add(
    IF,
    "ip proxy-arp",
    "answer ARP for routed destinations",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.proxyArp = !neg;
      }),
    true,
  );
  add(
    IF,
    "standby <g> ip <vip>",
    "virtual gateway address",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        const g = Number(a.g);
        if (neg) {
          i.fhrp = null;
          return;
        }
        const vip = parseIp(a.vip, "virtual IP");
        need(i.ip !== null, "Give the interface an address before configuring standby");
        if (!inSubnet(vip, i.ip, i.len))
          throw bad(`% Virtual IP ${a.vip} is not in the subnet of ${i.name}`);
        if (vip === i.ip) throw bad("% The virtual IP must differ from the interface address");
        setFhrp(i, g, { vip });
      }),
    true,
  );
  add(
    IF,
    "standby <g> priority [<n>]",
    "election priority",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!i.fhrp) throw bad('% Configure "standby <group> ip" first');
        if (!neg && a.n === undefined) throw bad(INCOMPLETE);
        const p = neg ? 100 : Number(a.n);
        need(Number.isInteger(p) && p >= 0 && p <= 255, "priority must be between 0 and 255");
        setFhrp(i, Number(a.g), { priority: p });
      }),
    true,
  );
  add(
    IF,
    "standby <g> preempt",
    "take over when a higher priority router appears",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!i.fhrp) throw bad('% Configure "standby <group> ip" first');
        setFhrp(i, Number(a.g), { preempt: !neg });
      }),
    true,
  );
  add(
    IF,
    "standby <g> track <x> [<dec>]",
    "lower the priority when a tracked interface goes down",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!i.fhrp) throw bad('% Configure "standby <group> ip" first');
        const ifc = normIfName(a.x);
        need(c.dev.interfaces[ifc], `Invalid interface ${a.x}`);
        const track = i.fhrp.track.filter((t) => t.ifc !== ifc);
        if (!neg) track.push({ ifc, decrement: a.dec === undefined ? 10 : Number(a.dec) });
        setFhrp(i, Number(a.g), { track });
      }),
    true,
  );
  add(
    IF,
    "ip ospf cost [<n>]",
    "OSPF interface cost",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!neg && a.n === undefined) throw bad(INCOMPLETE);
        i.ospfCost = neg ? null : Number(a.n);
      }),
    true,
  );
  add(
    IF,
    "ip ospf hello-interval [<n>]",
    "OSPF hello timer",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!neg && a.n === undefined) throw bad(INCOMPLETE);
        i.ospfHello = neg ? 10 : Number(a.n);
      }),
    true,
  );
  add(
    IF,
    "ip ospf dead-interval [<n>]",
    "OSPF dead timer",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!neg && a.n === undefined) throw bad(INCOMPLETE);
        i.ospfDead = neg ? 40 : Number(a.n);
      }),
    true,
  );
  add(
    IF,
    "ip ospf priority [<n>]",
    "OSPF DR priority",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (!neg && a.n === undefined) throw bad(INCOMPLETE);
        i.ospfPriority = neg ? 1 : Number(a.n);
      }),
    true,
  );
  add(
    IF,
    "ip ospf network <t>",
    "OSPF network type",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        need(
          ["broadcast", "point-to-point"].includes(a.t),
          "type must be broadcast or point-to-point",
        );
        i.ospfNetworkType = neg ? "broadcast" : a.t;
      }),
    true,
  );
  add(
    IF,
    "spanning-tree portfast",
    "edge port",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.portfast = !neg;
      }),
    true,
  );
  add(
    IF,
    "spanning-tree bpduguard enable",
    "shut the port when a BPDU arrives",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.bpduGuard = !neg;
      }),
    true,
  );
  add(
    IF,
    "ip dhcp snooping trust",
    "trusted DHCP port",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.trust = !neg;
      }),
    true,
  );
  add(
    IF,
    "ip arp inspection trust",
    "trusted ARP port",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.trust = !neg;
      }),
    true,
  );
  add(
    IF,
    "switchport port-security",
    "enable port security",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        need(i.mode === "access", "Port security needs an access port");
        i.portSecurity.enabled = !neg;
        if (neg) i.portSecurity.macs = [];
      }),
    true,
  );
  add(
    IF,
    "switchport port-security maximum <n>",
    "secure address limit",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        i.portSecurity.max = neg ? 1 : Number(a.n);
      }),
    true,
  );
  add(IF, "switchport port-security violation <v>", "violation action", (c, a) =>
    forIfcs(c, (i) => {
      need(
        ["shutdown", "restrict", "protect"].includes(a.v),
        "violation must be shutdown, restrict or protect",
      );
      i.portSecurity.violation = a.v;
    }),
  );
  add(
    IF,
    "switchport port-security mac-address <s> [<mac>]",
    "sticky or static secure address",
    (c, a, neg) =>
      forIfcs(c, (i) => {
        if (a.s === "sticky" && !a.mac) {
          i.portSecurity.sticky = !neg;
          return;
        }
        const mac = normMac(a.mac || a.s);
        i.portSecurity.macs = neg
          ? i.portSecurity.macs.filter((m) => m !== mac)
          : [...new Set([...i.portSecurity.macs, mac])];
      }),
    true,
  );

  // ---- router sub-mode
  const RT = ["config-router"];
  const procIs = (c, p) => {
    if (c.st.ctx.proto !== p) throw bad(INVALID);
  };
  add(
    RT,
    "router-id <id>",
    "OSPF router id",
    (c, a, neg) => {
      procIs(c, "ospf");
      c.dev.ospf.routerId = neg ? null : parseIp(a.id, "router id");
    },
    true,
  );
  add(
    RT,
    "network <ip> <wild> area <area>",
    "OSPF network statement",
    (c, a, neg) => {
      procIs(c, "ospf");
      const base = parseIp(a.ip, "network");
      const wild = parseIp(a.wild, "wildcard");
      const area = Number(a.area);
      c.dev.ospf.networks = c.dev.ospf.networks.filter(
        (n) => !(n.base === (base & ~wild) >>> 0 && n.wild === wild),
      );
      if (!neg) c.dev.ospf.networks.push({ base: (base & ~wild) >>> 0, wild, area });
    },
    true,
  );
  add(
    RT,
    "network <ip>",
    "RIP network statement (classful)",
    (c, a, neg) => {
      procIs(c, "rip");
      const ip = parseIp(a.ip, "network");
      const f =
        ip >>> 24 < 128
          ? { net: (ip & 0xff000000) >>> 0 }
          : ip >>> 24 < 192
            ? { net: (ip & 0xffff0000) >>> 0 }
            : { net: (ip & 0xffffff00) >>> 0 };
      c.dev.rip.networks = c.dev.rip.networks.filter((n) => n.net !== f.net);
      if (!neg) c.dev.rip.networks.push(f);
    },
    true,
  );
  add(
    RT,
    "passive-interface <x>",
    "do not form neighbours on this interface",
    (c, a, neg) => {
      const p = c.st.ctx.proto === "ospf" ? c.dev.ospf : c.dev.rip;
      const ifc = normIfName(a.x);
      p.passive = neg ? p.passive.filter((x) => x !== ifc) : [...new Set([...p.passive, ifc])];
    },
    true,
  );
  add(
    RT,
    "default-information originate [<x>]",
    "advertise a default route",
    (c, a, neg) => {
      (c.st.ctx.proto === "ospf" ? c.dev.ospf : c.dev.rip).defaultOriginate = !neg;
    },
    true,
  );
  add(
    RT,
    "auto-cost reference-bandwidth <mbps>",
    "OSPF reference bandwidth",
    (c, a, neg) => {
      procIs(c, "ospf");
      c.dev.ospf.refBandwidthMbps = neg ? 100 : Number(a.mbps);
    },
    true,
  );
  add(RT, "version <v>", "RIP version", (c, a) => {
    procIs(c, "rip");
    need(a.v === "1" || a.v === "2", "version must be 1 or 2");
    c.dev.rip.version = Number(a.v);
  });
  add(
    RT,
    "auto-summary",
    "summarise at classful boundaries",
    (c, a, neg) => {
      procIs(c, "rip");
      c.dev.rip.autoSummary = !neg;
    },
    true,
  );
  add(
    RT,
    "redistribute <src> [<x>] [<y>]",
    "redistribute routes",
    (c, a, neg) => {
      const p = c.st.ctx.proto === "ospf" ? c.dev.ospf : c.dev.rip;
      need(
        ["static", "connected", "rip", "ospf"].includes(a.src),
        "source must be static, connected, rip or ospf",
      );
      p.redistribute[a.src] = !neg;
    },
    true,
  );

  // ---- ACL, DHCP pool, VLAN, line sub-modes
  add(
    ["config-acl"],
    "<action> <*rule>",
    "ACL entry",
    (c, a, neg) => {
      const acl = c.dev.acls[c.st.ctx.acl];
      if (a.action === "remark") {
        acl.rules.push({ remark: a.rule });
        return;
      }
      const text = `${a.action} ${a.rule}`;
      const rule = parseRule(text, acl.type);
      if (neg) {
        const t = ruleText(rule, acl.type);
        acl.rules = acl.rules.filter((r) => ruleText(r, acl.type) !== t);
        return;
      }
      acl.rules.push(rule);
    },
    true,
  );
  const POOL = ["config-dhcp"];
  const pool = (c) => c.dev.dhcp.pools[c.st.ctx.pool];
  add(POOL, "network <ip> <mask>", "pool network", (c, a, neg) => {
    const p = pool(c);
    const len = maskToLen(a.mask);
    p.net = networkOf(parseIp(a.ip, "network"), len);
    p.len = len;
    const pend = c.dev.dhcpExcludedPending || [];
    p.excluded = [...(p.excluded || []), ...pend.filter(([lo]) => inSubnet(lo, p.net, p.len))];
    c.dev.dhcpExcludedPending = pend.filter(([lo]) => !inSubnet(lo, p.net, p.len));
  });
  add(
    POOL,
    "default-router <ip>",
    "gateway handed to clients",
    (c, a, neg) => {
      pool(c).router = neg ? undefined : parseIp(a.ip, "address");
    },
    true,
  );
  add(
    POOL,
    "dns-server <*ips>",
    "DNS servers handed to clients",
    (c, a, neg) => {
      pool(c).dns = neg ? [] : a.ips.split(/\s+/).map((x) => parseIp(x, "address"));
    },
    true,
  );
  add(POOL, "lease <d> [<h>] [<m>]", "lease duration (days hours minutes)", (c, a) => {
    pool(c).leaseSec =
      (Number(a.d) || 0) * 86400 + (Number(a.h) || 0) * 3600 + (Number(a.m) || 0) * 60;
  });
  add(["config-vlan"], "name <n>", "VLAN name", (c, a) => {
    for (const v of c.st.ctx.vlans) c.dev.vlans[v].name = a.n;
  });
  add(["config-line"], "<*x>", "accepted", () => "");
  return cmds;
}

// ---------------------------------------------------------------- host shell (PC / server)

export class HostShell {
  constructor(net, devId, state = null) {
    this.net = net;
    this.dev = net.dev(devId);
    need(isHost(this.dev), `${devId} is not a host`);
    this.st = state || { mode: "host", history: [] };
  }

  prompt() {
    return `${this.dev.host.hostname}:~$ `;
  }

  nic() {
    return this.dev.interfaces.Ethernet0;
  }

  exec(line) {
    const raw = String(line ?? "").trim();
    this.st.history.push(raw);
    if (!raw) return { output: "", prompt: this.prompt(), mode: "host" };
    let output;
    try {
      output = this.run(raw);
    } catch (e) {
      output = e.status
        ? `error: ${e.message}`
        : (() => {
            throw e;
          })();
    }
    return { output, prompt: this.prompt(), mode: "host" };
  }

  run(raw) {
    const [cmd, ...a] = raw.split(/\s+/);
    const d = this.dev;
    const nic = this.nic();
    switch (cmd.toLowerCase()) {
      case "help":
      case "?":
        return "Commands: ifconfig | ip addr | ip addr set <ip>/<len> | ip gateway <ip> | ip dns <ip> | dhclient [-r] | ping [-c n] [-s size] <host> | traceroute <host> | nslookup <name> [type] | curl <host>[:port][/path] | nc -z <host> <port> | arp -a | route | hostname | service <tcp|udp> <port> [on|off] | netstat";
      case "hostname":
        return d.host.hostname;
      case "ifconfig":
      case "ipconfig":
      case "ip": {
        if (cmd === "ip" && a[0] === "addr" && a[1] === "set") {
          const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/.exec(a[2] || "");
          if (!m) throw nerr("usage: ip addr set A.B.C.D/LEN");
          nic.ip = parseIp(m[1], "address");
          nic.len = Number(m[2]);
          d.host.dhcpClient = false;
          this.net.dirty = true;
          this.net.invalidate();
          return `${m[1]}/${m[2]} set`;
        }
        if (cmd === "ip" && a[0] === "gateway") {
          d.host.gateway = parseIp(a[1], "gateway");
          this.net.dirty = true;
          this.net.invalidate();
          return `default gateway ${a[1]}`;
        }
        if (cmd === "ip" && a[0] === "dns") {
          d.host.dns = a.slice(1).map((x) => parseIp(x, "address"));
          this.net.dirty = true;
          return `DNS ${a.slice(1).join(", ")}`;
        }
        const st = ifaceStatus(this.net.topo, d, nic, this.net.idx);
        return [
          `eth0: flags=<${st.line === "up" ? "UP,RUNNING" : "DOWN"}>  mtu ${nic.mtu}`,
          `        inet ${nic.ip !== null ? n2ip(nic.ip) : "none"}  netmask ${nic.ip !== null ? lenToMask(nic.len) : "-"}  broadcast ${nic.ip !== null ? n2ip(broadcastOf(nic.ip, nic.len)) : "-"}`,
          `        ether ${nic.mac}`,
          `        gateway ${d.host.gateway !== null ? n2ip(d.host.gateway) : "none"}  dns ${d.host.dns.map(n2ip).join(", ") || "none"}`,
          `        configured by ${d.host.dhcpClient ? "DHCP" : "hand"}`,
        ].join("\n");
      }
      case "dhclient": {
        const r = dhcpAcquire(this.net, d.id, { release: a[0] === "-r" });
        return r.timeline.map((t) => `[${t.t} ms] ${t.msg}`).join("\n") || r.status;
      }
      case "ping": {
        const o = {};
        let target = null;
        for (let i = 0; i < a.length; i++) {
          if (a[i] === "-c") o.count = Number(a[++i]);
          else if (a[i] === "-s") o.size = Number(a[++i]);
          else if (a[i] === "-t") o.ttl = Number(a[++i]);
          else target = a[i];
        }
        if (!target) throw nerr("usage: ping [-c count] [-s size] [-t ttl] <host>");
        if (o.count === undefined) o.count = 4;
        return renderPing(d, ping(this.net, d.id, target, o));
      }
      case "traceroute":
      case "tracert":
        if (!a[0]) throw nerr("usage: traceroute <host>");
        return renderTraceroute(d, traceroute(this.net, d.id, a[0], {}));
      case "nslookup":
      case "dig": {
        if (!a[0]) throw nerr("usage: nslookup <name> [type]");
        const r = dnsQuery(this.net, d.id, a[0], { type: (a[1] || "A").toUpperCase() });
        if (r.status === "ok")
          return [
            `Server:  ${r.server}`,
            ...r.answers.map(
              (x) =>
                `${x.name}\t${Object.entries(DNS_TYPES).find(([, v]) => v === x.type)[0]}\t${typeof x.data === "string" ? x.data : `${x.data.pref} ${x.data.host}`}`,
            ),
          ].join("\n");
        return `** server can't find ${a[0]}: ${r.status.toUpperCase()}`;
      }
      case "curl":
      case "wget": {
        if (!a[0]) throw nerr("usage: curl <host>[:port][/path]");
        const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(a[0]);
        const port = m[2] ? Number(m[2]) : /^https:/.test(a[0]) ? 443 : 80;
        const r = tcpConnect(this.net, d.id, m[1], port, {
          http: true,
          path: m[3] || "/",
          host: m[1],
        });
        if (r.http?.status)
          return `${r.http.body}\n[HTTP ${r.http.status}, ${r.http.bytes} bytes, ${r.http.totalMs} ms]`;
        return `curl: (7) Failed to connect to ${m[1]} port ${port}: ${{ refused: "Connection refused", timeout: "Connection timed out", blocked: `Administratively prohibited by ${r.blockedBy}`, unreachable: "Host unreachable", "no-route": "Network is unreachable", established: "no HTTP response" }[r.state] || r.state}`;
      }
      case "nc": {
        const host = a.find((x) => !x.startsWith("-"));
        const port = Number(a[a.length - 1]);
        const r = tcpConnect(this.net, d.id, host, port, {});
        return r.state === "established"
          ? `Connection to ${host} ${port} port [tcp] succeeded!`
          : `nc: connect to ${host} port ${port} (tcp) failed: ${r.state}`;
      }
      case "arp":
        return hdr(
          ["Address", "HWaddress", "Iface"],
          Object.entries(this.net.rt.arp[d.id] || {}).map(([ip, e]) => [
            n2ip(Number(ip)),
            e.mac,
            "eth0",
          ]),
          [18, 20, 8],
        );
      case "route":
        return this.net
          .rib(d.id)
          .all()
          .filter((r) => r.code !== "L")
          .map(
            (r) =>
              `${n2ip(r.net)}/${r.len}  ${r.hops[0].ip !== null ? `via ${n2ip(r.hops[0].ip)}` : "dev eth0"}`,
          )
          .join("\n");
      case "service": {
        const proto = a[0];
        const port = Number(a[1]);
        need(proto === "tcp" || proto === "udp", "usage: service <tcp|udp> <port> [on|off]");
        let s = d.services.find((x) => x.proto === proto && x.port === port);
        if (a[2] === "off") {
          if (s) s.enabled = false;
        } else {
          if (!s) {
            s = { proto, port, name: String(port), enabled: true };
            d.services.push(s);
          }
          s.enabled = true;
        }
        this.net.dirty = true;
        return `${proto}/${port} ${s?.enabled ? "listening" : "stopped"}`;
      }
      case "netstat":
        return (
          d.services
            .map((s) => `${s.proto}  0.0.0.0:${s.port}  LISTEN${s.enabled ? "" : " (stopped)"}`)
            .join("\n") || "no listening sockets"
        );
      default:
        return `${cmd}: command not found (try "help")`;
    }
  }
}

export const makeShell = (net, devId, state = null) =>
  isHost(net.dev(devId)) ? new HostShell(net, devId, state) : new Cli(net, devId, state);

// Apply a block of configuration text through the real CLI (used for scenario setup, configuration push and restore).
export const applyConfigText = (net, devId, text) => {
  const cli = new Cli(net, devId, null, { allowHost: true });
  cli.st.mode = "config";
  const errors = [];
  let n = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    const t = line.trim();
    if (!t || t === "!" || t === "end") {
      if (t === "end") cli.st.mode = "config";
      continue;
    }
    // indentation marks sub-mode lines; a non-indented line returns to global configuration
    if (!/^\s/.test(line) && cli.st.mode !== "config") cli.st.mode = "config";
    n++;
    const r = cli.exec(t);
    if (r.output && /^%/.test(r.output)) errors.push({ line: n, text: t, error: r.output });
  }
  net.dirty = true;
  net.invalidate();
  return { lines: n, errors };
};
