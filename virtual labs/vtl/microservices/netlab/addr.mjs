// Addressing helpers for NETLAB: IPv4 arithmetic, MAC addresses, Cisco-style interface names, VLAN lists, route summarisation.
// The raw IPv4 primitives (ip2n, n2ip, maskOf, maskLen) are the VTL core ones so there is exactly one implementation of them.
import crypto from "node:crypto";
import { ip2n, n2ip, maskOf, maskLen } from "../../core/util.mjs";
import { HttpError } from "../_common/http.mjs";

export { ip2n, n2ip, maskOf, maskLen };

// Every validation failure in the lab engine is a 422 with a message a learner can act on.
export const nerr = (message, details, status = 422) => new HttpError(status, message, details);
export const need = (cond, message, details) => {
  if (!cond) throw nerr(message, details);
};

export const BROADCAST_MAC = "ff:ff:ff:ff:ff:ff";
export const ZERO_IP = 0;

// ---------------------------------------------------------------- IPv4

export const isIp = (s) => {
  if (typeof s !== "string") return false;
  const p = s.trim().split(".");
  return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255);
};

export const parseIp = (s, what = "address") => {
  need(isIp(s), `Invalid IPv4 ${what}: ${JSON.stringify(s)}`);
  return ip2n(s);
};

export const prefixMask = (len) => {
  need(Number.isInteger(len) && len >= 0 && len <= 32, `Invalid prefix length: ${len}`);
  return maskOf(len);
};

export const networkOf = (ip, len) => (ip & prefixMask(len)) >>> 0;
export const broadcastOf = (ip, len) => (networkOf(ip, len) | (~prefixMask(len) >>> 0)) >>> 0;
export const inSubnet = (ip, net, len) =>
  (ip & prefixMask(len)) >>> 0 === (net & prefixMask(len)) >>> 0;
export const wildcardOf = (len) => ~prefixMask(len) >>> 0;
export const hostCount = (len) => (len >= 31 ? 2 ** (32 - len) : 2 ** (32 - len) - 2);
export const firstHost = (net, len) => (len >= 31 ? net : net + 1) >>> 0;
export const lastHost = (net, len) =>
  (len >= 31 ? broadcastOf(net, len) : broadcastOf(net, len) - 1) >>> 0;

// "10.1.2.0/24" -> {net, len, mask, bcast}; also accepts "10.1.2.0 255.255.255.0" and "10.1.2.0 0.0.0.255" is NOT accepted here.
export const parseCidrStr = (s, what = "prefix") => {
  const text = String(s).trim();
  let ipPart;
  let len;
  if (text.includes("/")) {
    const [a, l] = text.split("/");
    need(/^\d{1,2}$/.test(l) && Number(l) <= 32, `Invalid ${what}: ${text}`);
    ipPart = a;
    len = Number(l);
  } else if (/\s/.test(text)) {
    const [a, m] = text.split(/\s+/);
    ipPart = a;
    len = maskLen(m);
  } else {
    ipPart = text;
    len = 32;
  }
  const ip = parseIp(ipPart, what);
  return { ip, net: networkOf(ip, len), len, mask: prefixMask(len), bcast: broadcastOf(ip, len) };
};

export const cidrText = (net, len) => `${n2ip(net)}/${len}`;

// Valid subnet mask (contiguous ones)? Returns the prefix length or throws.
export const maskToLen = (m) => {
  need(isIp(m), `Invalid subnet mask: ${m}`);
  const v = ip2n(m);
  const inv = ~v >>> 0;
  need((inv & (inv + 1)) === 0, `Subnet mask ${m} is not contiguous`);
  return 32 - Math.log2(inv + 1);
};
export const lenToMask = (len) => n2ip(prefixMask(len));

// Wildcard matching as used by ACLs and OSPF network statements: bits set to 1 in the wildcard are "don't care".
export const wildMatch = (ip, base, wild) => ((ip ^ base) & ~wild) >>> 0 === 0;

export const classify = (ip) => {
  const a = ip >>> 24;
  if (a === 0) return "this-network";
  if (a === 127) return "loopback";
  if (a >= 224 && a <= 239) return "multicast";
  if (a >= 240) return "reserved";
  if (
    a === 10 ||
    (a === 172 && ((ip >>> 16) & 255) >= 16 && ((ip >>> 16) & 255) <= 31) ||
    (a === 192 && ((ip >>> 16) & 255) === 168)
  )
    return "private";
  if (a === 169 && ((ip >>> 16) & 255) === 254) return "link-local";
  return "public";
};

export const isUsableHost = (ip, net, len) => {
  if (!inSubnet(ip, net, len)) return false;
  if (len >= 31) return true;
  return ip !== networkOf(net, len) && ip !== broadcastOf(net, len);
};

// ---------------------------------------------------------------- aggregation

// Smallest set of prefixes covering exactly the given prefixes (merges siblings, drops covered ones).
export const aggregate = (list) => {
  let cur = list.map((c) => ({ net: networkOf(c.net ?? c.ip, c.len), len: c.len }));
  const key = (c) => `${c.net}/${c.len}`;
  let changed = true;
  while (changed) {
    changed = false;
    const seen = new Map();
    for (const c of cur) seen.set(key(c), c);
    cur = [...seen.values()].sort((a, b) => a.net - b.net || a.len - b.len);
    // drop covered
    const kept = [];
    for (const c of cur) {
      if (kept.some((k) => k.len <= c.len && inSubnet(c.net, k.net, k.len))) {
        changed = true;
        continue;
      }
      kept.push(c);
    }
    cur = kept;
    // merge siblings
    const out = [];
    const used = new Set();
    for (let i = 0; i < cur.length; i++) {
      if (used.has(i)) continue;
      const a = cur[i];
      let merged = false;
      if (a.len > 0) {
        const sib = (a.net ^ (1 << (32 - a.len))) >>> 0;
        const j = cur.findIndex(
          (b, k) => k !== i && !used.has(k) && b.len === a.len && b.net === sib,
        );
        if (j >= 0) {
          used.add(j);
          out.push({ net: networkOf(a.net, a.len - 1), len: a.len - 1 });
          merged = true;
          changed = true;
        }
      }
      if (!merged) out.push(a);
    }
    cur = out;
  }
  return cur.sort((a, b) => a.net - b.net || a.len - b.len);
};

// The single smallest prefix that contains every given prefix (may include extra address space).
export const supernet = (list) => {
  need(list.length > 0, "Nothing to summarise");
  let lo = Infinity;
  let hi = -1;
  for (const c of list) {
    const net = networkOf(c.net ?? c.ip, c.len);
    lo = Math.min(lo, net);
    hi = Math.max(hi, broadcastOf(net, c.len));
  }
  let len = 32;
  while (len > 0 && networkOf(lo, len) !== networkOf(hi, len)) len--;
  const net = networkOf(lo, len);
  const size = 2 ** (32 - len);
  const covered = list.reduce((s, c) => s + 2 ** (32 - c.len), 0);
  return { net, len, text: cidrText(net, len), wastedAddresses: Math.max(0, size - covered) };
};

// ---------------------------------------------------------------- MAC addresses

export const isMac = (s) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(String(s));
export const isBroadcastMac = (m) => m === BROADCAST_MAC;
export const isMulticastMac = (m) => (parseInt(m.slice(0, 2), 16) & 1) === 1;

// Accepts aa:bb:cc:dd:ee:ff, aa-bb-cc-dd-ee-ff and aabb.ccdd.eeff; returns the canonical lower-case colon form.
export const normMac = (s) => {
  const hex = String(s)
    .trim()
    .toLowerCase()
    .replace(/[^0-9a-f]/g, "");
  need(
    hex.length === 12 &&
      /^[0-9a-f]{12}$/.test(String(s).trim().toLowerCase().replace(/[.:-]/g, "")),
    `Invalid MAC address: ${s}`,
  );
  return hex.match(/../g).join(":");
};
export const ciscoMac = (m) => {
  const h = m.replace(/:/g, "");
  return `${h.slice(0, 4)}.${h.slice(4, 8)}.${h.slice(8, 12)}`;
};

// Deterministic, locally administered unicast MAC for (project, device, interface): stable across restarts and exports.
export const macFor = (scope, device, ifName) => {
  const h = crypto.createHash("sha1").update(`${scope}|${device}|${ifName}`).digest();
  const b = [0x02, h[0], h[1], h[2], h[3], h[4]]; // 0x02: locally administered, unicast
  return b.map((x) => x.toString(16).padStart(2, "0")).join(":");
};

export const macToBytes = (m) => Buffer.from(m.replace(/:/g, ""), "hex");
export const bytesToMac = (b, off = 0) =>
  Array.from(b.subarray(off, off + 6), (x) => x.toString(16).padStart(2, "0")).join(":");

// ---------------------------------------------------------------- interface names

const IF_FAMILIES = [
  {
    re: /^(gigabitethernet|gigabit|gigethernet|gi|gig|g)(?=[\d/])/i,
    full: "GigabitEthernet",
    short: "Gi",
  },
  { re: /^(fastethernet|fast|fa|f)(?=[\d/])/i, full: "FastEthernet", short: "Fa" },
  { re: /^(tengigabitethernet|tengig|te)(?=[\d/])/i, full: "TenGigabitEthernet", short: "Te" },
  { re: /^(ethernet|eth|e)(?=[\d/])/i, full: "Ethernet", short: "Eth" },
  { re: /^(serial|ser|se|s)(?=[\d/])/i, full: "Serial", short: "Se" },
  { re: /^(loopback|loop|lo)(?=[\d/])/i, full: "Loopback", short: "Lo" },
  { re: /^(vlan|vl)(?=[\d/])/i, full: "Vlan", short: "Vl" },
  { re: /^(port-channel|portchannel|po)(?=[\d/])/i, full: "Port-channel", short: "Po" },
  { re: /^(tunnel|tu)(?=[\d/])/i, full: "Tunnel", short: "Tu" },
];

export const normIfName = (s) => {
  const text = String(s).trim();
  for (const fam of IF_FAMILIES) {
    const m = fam.re.exec(text);
    if (m) {
      const rest = text.slice(m[0].length);
      need(/^[\d/]+(\.\d+)?$/.test(rest), `Invalid interface name: ${s}`);
      return fam.full + rest;
    }
  }
  throw nerr(`Unknown interface type in "${s}"`);
};

export const shortIf = (name) => {
  for (const fam of IF_FAMILIES)
    if (name.startsWith(fam.full)) return fam.short + name.slice(fam.full.length);
  return name;
};

export const splitSubIf = (name) => {
  const m = /^(.*?)\.(\d+)$/.exec(name);
  return m ? { parent: m[1], sub: Number(m[2]) } : { parent: name, sub: null };
};

export const ifSortKey = (name) => {
  const m = /^([A-Za-z-]+)([\d/]*)(?:\.(\d+))?$/.exec(name);
  if (!m) return [name, [0]];
  return [
    m[1],
    m[2]
      .split("/")
      .filter(Boolean)
      .map(Number)
      .concat(m[3] ? [Number(m[3])] : []),
  ];
};
export const compareIf = (a, b) => {
  const [fa, na] = ifSortKey(a);
  const [fb, nb] = ifSortKey(b);
  if (fa !== fb) return fa < fb ? -1 : 1;
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] ?? -1) - (nb[i] ?? -1);
    if (d) return d;
  }
  return 0;
};

// ---------------------------------------------------------------- VLAN lists

export const parseVlanList = (text) => {
  const out = new Set();
  for (const part of String(text).split(",")) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(p);
    need(m, `Invalid VLAN list item "${p}"`);
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    need(a >= 1 && b <= 4094 && a <= b, `VLAN ids must satisfy 1 <= id <= 4094 (got ${p})`);
    for (let v = a; v <= b; v++) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
};

export const formatVlanList = (list) => {
  const v = [...new Set(list)].sort((x, y) => x - y);
  const parts = [];
  for (let i = 0; i < v.length; ) {
    let j = i;
    while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++;
    parts.push(j > i ? `${v[i]}-${v[j]}` : String(v[i]));
    i = j + 1;
  }
  return parts.join(",");
};

// ---------------------------------------------------------------- ports and protocols

export const PORT_NAMES = {
  ftp: 21,
  ssh: 22,
  telnet: 23,
  smtp: 25,
  domain: 53,
  dns: 53,
  bootps: 67,
  bootpc: 68,
  tftp: 69,
  www: 80,
  http: 80,
  pop3: 110,
  ntp: 123,
  imap: 143,
  snmp: 161,
  bgp: 179,
  https: 443,
  syslog: 514,
  ldap: 389,
};
export const portNumber = (p) => {
  if (typeof p === "number") {
    need(Number.isInteger(p) && p >= 0 && p <= 65535, `Invalid port ${p}`);
    return p;
  }
  const s = String(p).trim().toLowerCase();
  if (/^\d+$/.test(s)) return portNumber(Number(s));
  need(PORT_NAMES[s] !== undefined, `Unknown port name "${p}"`);
  return PORT_NAMES[s];
};
const PORT_LABELS = {
  21: "ftp",
  22: "ssh",
  23: "telnet",
  25: "smtp",
  53: "domain",
  67: "bootps",
  68: "bootpc",
  69: "tftp",
  80: "www",
  110: "pop3",
  123: "ntp",
  143: "imap",
  161: "snmp",
  179: "bgp",
  389: "ldap",
  443: "https",
  514: "syslog",
};
export const portName = (n) => PORT_LABELS[n] ?? String(n);

export const PROTO_NUM = { icmp: 1, tcp: 6, udp: 17, ospf: 89, eigrp: 88, gre: 47, esp: 50 };
export const protoName = (n) =>
  Object.entries(PROTO_NUM).find(([, v]) => v === n)?.[0] ?? String(n);

// ---------------------------------------------------------------- misc

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const uniq = (a) => [...new Set(a)];
export const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
export const round = (x, d = 3) => {
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

// Small deterministic generator (xorshift32); the same seed always produces the same loss/jitter pattern.
export const makeRng = (seed = 1) => {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  next.state = () => s;
  return next;
};
