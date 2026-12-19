// Access control lists as IOS writes them: standard (source only) and extended (protocol, source, destination, ports).
// Parsing, canonical rendering, first-match evaluation with the implicit deny, and an adapter to the core exact analyser
// (core/lib/aclbox.mjs) so shadowed or redundant rules in a learner's ACL are found with the same algebra IPL-104 uses.
import {
  nerr,
  need,
  isIp,
  ip2n,
  n2ip,
  wildMatch,
  portNumber,
  portName,
  PROTO_NUM,
  protoName,
  maskLen,
} from "./addr.mjs";
import { analyse, boxOf, evaluate as boxEvaluate } from "../../core/lib/aclbox.mjs";

export const ANY = { base: 0, wild: 0xffffffff };

const parseAddrSpec = (tokens, what) => {
  const t = tokens.shift();
  need(t !== undefined, `Missing ${what} address`);
  if (t === "any") return { ...ANY };
  if (t === "host") {
    const ip = tokens.shift();
    need(isIp(ip), `"host" must be followed by an IPv4 address (got ${ip})`);
    return { base: ip2n(ip), wild: 0 };
  }
  need(isIp(t), `Invalid ${what} address "${t}": use any, host A.B.C.D or A.B.C.D W.W.W.W`);
  const base = ip2n(t);
  if (tokens.length && isIp(tokens[0])) {
    const w = ip2n(tokens.shift());
    return { base: (base & ~w) >>> 0, wild: w };
  }
  return { base, wild: 0 }; // standard ACL shorthand: bare address means host
};

const parsePortSpec = (tokens) => {
  const op = tokens[0];
  if (!["eq", "neq", "gt", "lt", "range"].includes(op)) return null;
  tokens.shift();
  const a = portNumber(tokens.shift());
  if (op === "range") {
    const b = portNumber(tokens.shift());
    need(a <= b, `Invalid port range ${a} ${b}`);
    return { op, a, b };
  }
  return { op, a };
};

export const parseRule = (text, type = "extended") => {
  const tokens = String(text).trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  need(tokens.length > 0, "Empty ACL rule");
  if (tokens[0] === "remark") return { remark: tokens.slice(1).join(" ") };
  const action = tokens.shift();
  need(
    action === "permit" || action === "deny",
    `An ACL rule starts with permit or deny (got "${action}")`,
  );
  if (type === "standard") {
    const src = parseAddrSpec(tokens, "source");
    const log = tokens[0] === "log" ? (tokens.shift(), true) : false;
    need(
      tokens.length === 0,
      `Unexpected "${tokens.join(" ")}" in a standard ACL rule (standard ACLs match the source only)`,
    );
    return {
      action,
      proto: "ip",
      src,
      dst: { ...ANY },
      srcPort: null,
      dstPort: null,
      established: false,
      icmp: null,
      log,
    };
  }
  const protoTok = tokens.shift();
  need(protoTok !== undefined, "Missing protocol (ip, icmp, tcp, udp or a number)");
  const proto =
    protoTok === "ip" ? "ip" : /^\d+$/.test(protoTok) ? protoName(Number(protoTok)) : protoTok;
  need(proto === "ip" || PROTO_NUM[proto] !== undefined, `Unknown protocol "${protoTok}"`);
  const src = parseAddrSpec(tokens, "source");
  const srcPort = proto === "tcp" || proto === "udp" ? parsePortSpec(tokens) : null;
  const dst = parseAddrSpec(tokens, "destination");
  const dstPort = proto === "tcp" || proto === "udp" ? parsePortSpec(tokens) : null;
  let established = false;
  let icmp = null;
  let log = false;
  while (tokens.length) {
    const t = tokens.shift();
    if (t === "established") {
      need(proto === "tcp", '"established" only applies to tcp');
      established = true;
    } else if (t === "log") log = true;
    else if (proto === "icmp" && ["echo", "echo-reply", "unreachable", "time-exceeded"].includes(t))
      icmp = t;
    else throw nerr(`Unexpected "${t}" in ACL rule`);
  }
  return { action, proto, src, dst, srcPort, dstPort, established, icmp, log };
};

const addrText = (a) => {
  if (a.wild === 0xffffffff) return "any";
  if (a.wild === 0) return `host ${n2ip(a.base)}`;
  return `${n2ip(a.base)} ${n2ip(a.wild)}`;
};
const portText = (p) =>
  p
    ? p.op === "range"
      ? ` range ${portName(p.a)} ${portName(p.b)}`
      : ` ${p.op} ${portName(p.a)}`
    : "";

export const ruleText = (r, type = "extended") => {
  if (r.remark !== undefined) return `remark ${r.remark}`;
  if (type === "standard")
    return `${r.action} ${addrText(r.src)}${r.log ? " log" : ""}`.replace(/host (\S+)$/, "host $1");
  return `${r.action} ${r.proto} ${addrText(r.src)}${portText(r.srcPort)} ${addrText(r.dst)}${portText(r.dstPort)}${r.established ? " established" : ""}${r.icmp ? ` ${r.icmp}` : ""}${r.log ? " log" : ""}`;
};

const portMatch = (spec, port) => {
  if (!spec) return true;
  if (port === undefined || port === null) return false;
  switch (spec.op) {
    case "eq":
      return port === spec.a;
    case "neq":
      return port !== spec.a;
    case "gt":
      return port > spec.a;
    case "lt":
      return port < spec.a;
    default:
      return port >= spec.a && port <= spec.b;
  }
};

// pkt: { src:number, dst:number, proto:number, sport?, dport?, tcpFlags?:{ack,rst,...}, icmpType? }
export const matchRule = (r, pkt) => {
  if (r.remark !== undefined) return false;
  if (r.proto !== "ip" && PROTO_NUM[r.proto] !== pkt.proto) return false;
  if (!wildMatch(pkt.src, r.src.base, r.src.wild)) return false;
  if (!wildMatch(pkt.dst, r.dst.base, r.dst.wild)) return false;
  if (!portMatch(r.srcPort, pkt.sport)) return false;
  if (!portMatch(r.dstPort, pkt.dport)) return false;
  if (r.established && !(pkt.tcpFlags && (pkt.tcpFlags.ack || pkt.tcpFlags.rst))) return false;
  if (r.icmp) {
    const map = { echo: 8, "echo-reply": 0, unreachable: 3, "time-exceeded": 11 };
    if (pkt.icmpType !== map[r.icmp]) return false;
  }
  return true;
};

export const evaluateAcl = (acl, pkt) => {
  let n = 0;
  for (let i = 0; i < acl.rules.length; i++) {
    const r = acl.rules[i];
    if (r.remark !== undefined) continue;
    n++;
    if (matchRule(r, pkt))
      return {
        action: r.action,
        index: i,
        sequence: n,
        rule: ruleText(r, acl.type),
        implicit: false,
      };
  }
  return { action: "deny", index: -1, sequence: n + 1, rule: "implicit deny any", implicit: true };
};

export const standardOrExtended = (name) => {
  if (/^\d+$/.test(name)) {
    const n = Number(name);
    if ((n >= 1 && n <= 99) || (n >= 1300 && n <= 1999)) return "standard";
    if ((n >= 100 && n <= 199) || (n >= 2000 && n <= 2699)) return "extended";
    throw nerr(`ACL number ${name} is out of range (standard 1-99, extended 100-199)`);
  }
  return null;
};

export const makeAcl = (type) => ({ type, rules: [] });

export const addRule = (acl, text, position = null) => {
  const rule = parseRule(text, acl.type);
  if (position === null || position >= acl.rules.length) acl.rules.push(rule);
  else acl.rules.splice(Math.max(0, position), 0, rule);
  return rule;
};

// ---------------------------------------------------------------- analysis through the core exact analyser

const toPortRange = (p) => {
  if (!p) return { ok: true, range: null };
  if (p.op === "eq") return { ok: true, range: [p.a, p.a] };
  if (p.op === "range") return { ok: true, range: [p.a, p.b] };
  if (p.op === "gt") return p.a >= 65535 ? { ok: false } : { ok: true, range: [p.a + 1, 65535] };
  if (p.op === "lt") return p.a <= 1 ? { ok: false } : { ok: true, range: [1, p.a - 1] };
  return { ok: false };
};

const toAddr = (a) => {
  // contiguous wildcard -> prefix
  const inv = ~a.wild >>> 0;
  if (((inv + 1) & inv) !== 0 && inv !== 0xffffffff) {
    // inv must be of the form 11..100..0 -> check by length
  }
  const len = (() => {
    try {
      return maskLen(n2ip(inv));
    } catch {
      return null;
    }
  })();
  if (len === null) return null;
  const net = (a.base & inv) >>> 0;
  const bcast = (net | a.wild) >>> 0;
  return { net, bcast, len, mask: inv };
};

export const analyseAcl = (acl) => {
  need(acl.type === "extended", "Shadow/redundancy analysis is available for extended ACLs");
  const R = [];
  const skipped = [];
  let n = 0;
  for (const r of acl.rules) {
    if (r.remark !== undefined) continue;
    n++;
    if (!["tcp", "udp", "icmp", "ip"].includes(r.proto)) {
      skipped.push({ rule: n, why: `protocol ${r.proto} is not modelled by the analyser` });
      continue;
    }
    if (r.established || r.icmp || r.srcPort) {
      skipped.push({
        rule: n,
        why: 'rules with source ports, "established" or ICMP types are not modelled by the analyser',
      });
      continue;
    }
    const S = toAddr(r.src);
    const D = toAddr(r.dst);
    if (!S || !D) {
      skipped.push({ rule: n, why: "non-contiguous wildcard mask" });
      continue;
    }
    const pr = toPortRange(r.dstPort);
    if (!pr.ok) {
      skipped.push({ rule: n, why: `port operator "${r.dstPort.op}" is not a single range` });
      continue;
    }
    R.push({
      n,
      action: r.action,
      proto: r.proto,
      S,
      D,
      port: pr.range,
      box: boxOf(S, D, r.proto, pr.range),
    });
  }
  if (!R.length) return { analysed: 0, skipped, findings: [], correlations: [], detail: [] };
  const result = analyse(R);
  return { analysed: R.length, skipped, ...result };
};

// First-match test through the core evaluator; used by tests as an independent oracle for evaluateAcl.
export const oracleEvaluate = (acl, pkt) => {
  const analysed = analyseAcl(acl);
  void analysed;
  const R = [];
  let n = 0;
  for (const r of acl.rules) {
    if (r.remark !== undefined) continue;
    n++;
    const S = toAddr(r.src);
    const D = toAddr(r.dst);
    const pr = toPortRange(r.dstPort);
    R.push({
      n,
      action: r.action,
      proto: r.proto,
      S,
      D,
      port: pr.range,
      box: boxOf(S, D, r.proto, pr.range),
    });
  }
  return boxEvaluate(R, {
    proto: protoName(pkt.proto),
    src: n2ip(pkt.src),
    dst: n2ip(pkt.dst),
    port: pkt.dport ?? 0,
  });
};

export const renderAcl = (name, acl) => {
  const head = `ip access-list ${acl.type} ${name}`;
  return [head, ...acl.rules.map((r) => ` ${ruleText(r, acl.type)}`)].join("\n");
};

export const countHits = () => new Map();
