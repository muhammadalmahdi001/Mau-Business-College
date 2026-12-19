// Stateful network services that live inside simulated devices. All state is stored in the project's runtime document
// (plain JSON) so a lab can be paused, saved and resumed: NAT/PAT translations, DHCP leases, firewall sessions.
import { n2ip, ip2n, networkOf, inSubnet, broadcastOf, need, PROTO_NUM } from "./addr.mjs";
import { evaluateAcl } from "./acl.mjs";
import { DHCP_TYPES, DNS_TYPES, DNS_RCODE } from "./packet.mjs";

const TIMEOUT_MS = { tcp: 24 * 3600 * 1000, udp: 300 * 1000, icmp: 60 * 1000 };

// ---------------------------------------------------------------- common packet view used by ACL / NAT / sessions

export const flowOf = (ipPkt) => {
  const l4 = ipPkt.payload;
  const f = {
    src: ip2n(ipPkt.src),
    dst: ip2n(ipPkt.dst),
    proto: ipPkt.proto,
    sport: undefined,
    dport: undefined,
    tcpFlags: undefined,
    icmpType: undefined,
  };
  if (l4.kind === "tcp") {
    f.sport = l4.sport;
    f.dport = l4.dport;
    f.tcpFlags = l4.flags;
  } else if (l4.kind === "udp") {
    f.sport = l4.sport;
    f.dport = l4.dport;
  } else if (l4.kind === "icmp") f.icmpType = l4.type;
  return f;
};

const icmpKey = (p) => (p.payload.kind === "icmp" ? p.payload.id : 0);

// ---------------------------------------------------------------- NAT

export const natState = (rt, devId) => {
  rt.nat ||= {};
  rt.nat[devId] ||= { entries: [], nextPort: 20000, hits: 0, misses: 0 };
  return rt.nat[devId];
};

const protoKey = (p) =>
  p.proto === PROTO_NUM.tcp ? "tcp" : p.proto === PROTO_NUM.udp ? "udp" : "icmp";

const insidePort = (p) => (p.payload.kind === "icmp" ? icmpKey(p) : p.payload.sport);
const outsidePort = (p) => (p.payload.kind === "icmp" ? icmpKey(p) : p.payload.dport);

export const purgeNat = (st, now) => {
  const before = st.entries.length;
  st.entries = st.entries.filter((e) => e.static || now - e.last < TIMEOUT_MS[e.proto]);
  return before - st.entries.length;
};

const poolAddresses = (pool) => {
  const out = [];
  for (let a = pool.start; a <= pool.end && out.length < 1024; a++) out.push(a);
  return out;
};

const rewriteSrc = (pkt, ip, port) => {
  pkt.src = n2ip(ip);
  if (pkt.payload.kind === "icmp") pkt.payload.id = port;
  else if (pkt.payload.kind === "tcp" || pkt.payload.kind === "udp") pkt.payload.sport = port;
};
const rewriteDst = (pkt, ip, port) => {
  pkt.dst = n2ip(ip);
  if (pkt.payload.kind === "icmp") pkt.payload.id = port;
  else if (pkt.payload.kind === "tcp" || pkt.payload.kind === "udp") pkt.payload.dport = port;
};

// Translate a packet leaving the inside. Returns {translated, entry, rule, reason}.
export const natOutbound = (dev, rt, pkt, { egressIp, now }) => {
  const st = natState(rt, dev.id);
  purgeNat(st, now);
  const proto = protoKey(pkt);
  const srcIp = ip2n(pkt.src);
  const sport = insidePort(pkt);
  let entry = st.entries.find(
    (e) =>
      e.proto === proto &&
      e.insideLocal === srcIp &&
      (e.static ? e.insidePort === undefined || e.insidePort === sport : e.insidePort === sport),
  );
  if (!entry) {
    // static rules first
    for (const r of dev.nat.rules) {
      if (r.kind !== "static" || r.inside !== srcIp) continue;
      if (r.port !== undefined && r.port !== sport) continue;
      if (r.proto && r.proto !== proto) continue;
      entry = {
        proto,
        insideLocal: srcIp,
        insidePort: r.port,
        insideGlobal: r.outside,
        globalPort: r.outsidePort ?? r.port,
        static: true,
        created: now,
        last: now,
        rule: "static",
      };
      st.entries.push(entry);
      break;
    }
  }
  if (!entry) {
    for (const r of dev.nat.rules) {
      if (r.kind !== "dynamic") continue;
      const acl = dev.acls[r.acl];
      if (!acl) continue;
      if (evaluateAcl(acl, flowOf(pkt)).action !== "permit") continue;
      let global;
      if (r.interface) {
        if (egressIp === null || egressIp === undefined) continue;
        global = egressIp;
      } else {
        const pool = dev.nat.pools[r.pool];
        if (!pool) continue;
        const addrs = poolAddresses(pool);
        if (r.overload) {
          const load = (a) => st.entries.filter((e) => e.insideGlobal === a).length;
          global = addrs.reduce(
            (best, a) => (best === undefined || load(a) < load(best) ? a : best),
            undefined,
          );
        } else {
          const used = new Set(st.entries.map((e) => e.insideGlobal));
          // an inside host keeps one global address for all its flows
          const mine = st.entries.find((e) => e.insideLocal === srcIp && !e.static);
          global = mine ? mine.insideGlobal : addrs.find((a) => !used.has(a));
        }
        if (global === undefined) {
          st.misses++;
          return { translated: false, reason: `NAT pool ${r.pool} is exhausted` };
        }
      }
      let gport = sport;
      const taken = (p) =>
        st.entries.some(
          (e) => e.proto === proto && e.insideGlobal === global && e.globalPort === p,
        );
      if (r.overload || r.interface) {
        if (taken(gport)) {
          do {
            gport = st.nextPort++;
            if (st.nextPort > 65000) st.nextPort = 20000;
          } while (taken(gport));
        }
      }
      entry = {
        proto,
        insideLocal: srcIp,
        insidePort: sport,
        insideGlobal: global,
        globalPort: gport,
        outsideGlobal: ip2n(pkt.dst),
        outsidePort: outsidePort(pkt),
        static: false,
        created: now,
        last: now,
        rule: r.interface
          ? `list ${r.acl} interface overload`
          : `list ${r.acl} pool ${r.pool}${r.overload ? " overload" : ""}`,
      };
      st.entries.push(entry);
      break;
    }
  }
  if (!entry) {
    st.misses++;
    return { translated: false, reason: "no NAT rule matches this packet" };
  }
  entry.last = now;
  entry.outsideGlobal = ip2n(pkt.dst);
  entry.outsidePort = outsidePort(pkt);
  st.hits++;
  const before = `${pkt.src}${sport !== undefined ? `:${sport}` : ""}`;
  rewriteSrc(pkt, entry.insideGlobal, entry.globalPort ?? sport);
  return {
    translated: true,
    entry,
    note: `${before} -> ${pkt.src}${entry.globalPort !== undefined ? `:${entry.globalPort}` : ""}`,
  };
};

// Translate a packet arriving from the outside whose destination is one of our global addresses.
export const natInbound = (dev, rt, pkt, { now }) => {
  const st = natState(rt, dev.id);
  purgeNat(st, now);
  const proto = protoKey(pkt);
  const dst = ip2n(pkt.dst);
  const dport = outsidePort(pkt);
  // PAT/dynamic entries are matched on the global address and port; static one-to-one entries on the address alone
  let entry = st.entries.find(
    (e) =>
      e.proto === proto &&
      e.insideGlobal === dst &&
      e.globalPort === dport &&
      (e.static || e.outsideGlobal === ip2n(pkt.src)),
  );
  if (!entry)
    entry = st.entries.find(
      (e) =>
        e.static &&
        e.insideGlobal === dst &&
        (e.globalPort === undefined || e.globalPort === dport) &&
        (!e.proto || e.proto === proto || e.insidePort === undefined),
    );
  if (!entry) {
    for (const r of dev.nat.rules) {
      if (r.kind !== "static" || r.outside !== dst) continue;
      if (r.port !== undefined && (r.outsidePort ?? r.port) !== dport) continue;
      if (r.proto && r.proto !== proto) continue;
      entry = {
        proto,
        insideLocal: r.inside,
        insidePort: r.port,
        insideGlobal: r.outside,
        globalPort: r.outsidePort ?? r.port,
        static: true,
        created: now,
        last: now,
        rule: "static",
      };
      st.entries.push(entry);
      break;
    }
  }
  if (!entry) return { translated: false };
  entry.last = now;
  st.hits++;
  const before = `${pkt.dst}${dport !== undefined && pkt.payload.kind !== "icmp" ? `:${dport}` : ""}`;
  rewriteDst(pkt, entry.insideLocal, entry.insidePort ?? dport);
  return { translated: true, entry, note: `${before} -> ${pkt.dst}` };
};

export const natRows = (rt, devId, now) => {
  const st = natState(rt, devId);
  purgeNat(st, now);
  return st.entries.map((e) => ({
    protocol: e.proto,
    insideGlobal: `${n2ip(e.insideGlobal)}${e.globalPort !== undefined ? `:${e.globalPort}` : ""}`,
    insideLocal: `${n2ip(e.insideLocal)}${e.insidePort !== undefined ? `:${e.insidePort}` : ""}`,
    outsideLocal:
      e.outsideGlobal !== undefined
        ? `${n2ip(e.outsideGlobal)}${e.outsidePort !== undefined ? `:${e.outsidePort}` : ""}`
        : "---",
    outsideGlobal:
      e.outsideGlobal !== undefined
        ? `${n2ip(e.outsideGlobal)}${e.outsidePort !== undefined ? `:${e.outsidePort}` : ""}`
        : "---",
    static: !!e.static,
    idleSec: Math.round((now - e.last) / 1000),
  }));
};

// ---------------------------------------------------------------- stateful firewall sessions

export const sessionState = (rt, devId) => {
  rt.sessions ||= {};
  rt.sessions[devId] ||= [];
  return rt.sessions[devId];
};

const sessKey = (f) => `${f.proto}|${f.src}|${f.sport ?? 0}|${f.dst}|${f.dport ?? 0}`;
const reverseKey = (f) => `${f.proto}|${f.dst}|${f.dport ?? 0}|${f.src}|${f.sport ?? 0}`;
const SESSION_TTL = { 6: 3600 * 1000, 17: 120 * 1000, 1: 30 * 1000 };

export const sessionMatch = (rt, devId, f, now) => {
  const list = sessionState(rt, devId);
  const alive = list.filter((s) => now - s.last < (SESSION_TTL[s.proto] ?? 30000));
  if (alive.length !== list.length) rt.sessions[devId] = alive;
  const rk = f.proto === 1 && f.icmpType === 0 ? `1|${f.dst}|0|${f.src}|0` : reverseKey(f);
  const s = alive.find((x) => x.key === rk);
  if (s) s.last = now;
  return s || null;
};

export const sessionCreate = (rt, devId, f, now) => {
  const list = sessionState(rt, devId);
  const key = f.proto === 1 ? `1|${f.src}|0|${f.dst}|0` : sessKey(f);
  const existing = list.find((x) => x.key === key);
  if (existing) {
    existing.last = now;
    return existing;
  }
  const s = {
    key,
    proto: f.proto,
    src: f.src,
    dst: f.dst,
    sport: f.sport,
    dport: f.dport,
    created: now,
    last: now,
  };
  list.push(s);
  if (list.length > 4000) list.splice(0, list.length - 4000);
  return s;
};

// ---------------------------------------------------------------- DHCP server

export const dhcpState = (rt, devId) => {
  rt.dhcp ||= {};
  rt.dhcp[devId] ||= {};
  return rt.dhcp[devId];
};

const excludedIn = (pool, ip) => (pool.excluded || []).some(([lo, hi]) => ip >= lo && ip <= hi);

export const poolFor = (dev, ifaceIp, giaddr) => {
  const probe = giaddr ? ip2n(giaddr) : ifaceIp;
  for (const [name, pool] of Object.entries(dev.dhcp.pools))
    if (inSubnet(probe, pool.net, pool.len)) return { name, pool };
  return null;
};

export const dhcpHandle = (dev, rt, msg, { ifaceIp, now }) => {
  const sel = poolFor(dev, ifaceIp, msg.giaddr && msg.giaddr !== "0.0.0.0" ? msg.giaddr : null);
  if (!sel)
    return {
      log: `no DHCP pool matches ${msg.giaddr && msg.giaddr !== "0.0.0.0" ? msg.giaddr : n2ip(ifaceIp)}`,
    };
  const { name, pool } = sel;
  const leases = (dhcpState(rt, dev.id)[name] ||= {});
  const leaseSec = pool.leaseSec ?? 86400;
  // expire old
  for (const [ip, l] of Object.entries(leases)) if (l.expires <= now) delete leases[ip];
  const ownIps = new Set(
    Object.values(dev.interfaces)
      .filter((i) => i.ip !== null)
      .map((i) => i.ip),
  );
  const mine = Object.entries(leases).find(([, l]) => l.mac === msg.chaddr);
  const isFree = (ip) =>
    !leases[ip] &&
    !ownIps.has(ip) &&
    !excludedIn(pool, ip) &&
    ip !== networkOf(pool.net, pool.len) &&
    ip !== broadcastOf(pool.net, pool.len) &&
    !(pool.router !== undefined && ip === pool.router);
  const options = {
    subnetMask: n2ip(~((1 << (32 - pool.len)) - 1) >>> 0),
    router: pool.router !== undefined ? n2ip(pool.router) : undefined,
    dns: (pool.dns || []).map(n2ip),
    lease: leaseSec,
    serverId: n2ip(ifaceIp),
  };
  const reply = (type, yi) => ({
    kind: "dhcp",
    op: 2,
    xid: msg.xid,
    broadcast: msg.broadcast,
    ciaddr: "0.0.0.0",
    yiaddr: n2ip(yi),
    siaddr: n2ip(ifaceIp),
    giaddr: msg.giaddr || "0.0.0.0",
    chaddr: msg.chaddr,
    msgType: type,
    options,
  });

  if (msg.msgType === DHCP_TYPES.discover) {
    let ip;
    if (mine) ip = Number(mine[0]);
    else if (
      msg.options?.requestedIp &&
      inSubnet(ip2n(msg.options.requestedIp), pool.net, pool.len) &&
      isFree(ip2n(msg.options.requestedIp))
    )
      ip = ip2n(msg.options.requestedIp);
    else
      for (let a = pool.net + 1; a < broadcastOf(pool.net, pool.len); a++)
        if (isFree(a)) {
          ip = a;
          break;
        }
    if (ip === undefined)
      return { log: `pool ${name} is exhausted: DISCOVER from ${msg.chaddr} gets no OFFER` };
    leases[ip] = {
      mac: msg.chaddr,
      state: "offered",
      expires: now + 60000,
      hostname: msg.options?.hostname,
    };
    return {
      reply: reply(DHCP_TYPES.offer, ip),
      pool: name,
      log: `OFFER ${n2ip(ip)} to ${msg.chaddr}`,
    };
  }
  if (msg.msgType === DHCP_TYPES.request) {
    if (msg.options?.serverId && msg.options.serverId !== n2ip(ifaceIp)) {
      // client chose another server: release our offer
      if (mine && mine[1].state === "offered") delete leases[mine[0]];
      return { log: `${msg.chaddr} selected server ${msg.options.serverId}; offer withdrawn` };
    }
    const want = msg.options?.requestedIp
      ? ip2n(msg.options.requestedIp)
      : msg.ciaddr && msg.ciaddr !== "0.0.0.0"
        ? ip2n(msg.ciaddr)
        : null;
    if (want === null) return { log: "REQUEST without an address" };
    const cur = leases[want];
    const ok =
      inSubnet(want, pool.net, pool.len) &&
      (!cur || cur.mac === msg.chaddr) &&
      !excludedIn(pool, want) &&
      !ownIps.has(want);
    if (!ok)
      return {
        reply: reply(DHCP_TYPES.nak, 0),
        pool: name,
        log: `NAK ${n2ip(want)} to ${msg.chaddr}`,
      };
    leases[want] = {
      mac: msg.chaddr,
      state: "bound",
      expires: now + leaseSec * 1000,
      hostname: msg.options?.hostname,
      since: cur?.since ?? now,
    };
    return {
      reply: reply(DHCP_TYPES.ack, want),
      pool: name,
      log: `ACK ${n2ip(want)} to ${msg.chaddr}`,
    };
  }
  if (msg.msgType === DHCP_TYPES.release) {
    const ip = ip2n(msg.ciaddr);
    if (leases[ip]?.mac === msg.chaddr) delete leases[ip];
    return { log: `RELEASE ${msg.ciaddr} from ${msg.chaddr}` };
  }
  if (msg.msgType === DHCP_TYPES.decline) {
    const ip = msg.options?.requestedIp ? ip2n(msg.options.requestedIp) : null;
    if (ip !== null)
      leases[ip] = { mac: "declined", state: "declined", expires: now + 3600 * 1000 };
    return { log: `DECLINE ${msg.options?.requestedIp} from ${msg.chaddr}: address quarantined` };
  }
  return { log: `ignored DHCP message type ${msg.msgType}` };
};

export const dhcpRows = (dev, rt, now) => {
  const rows = [];
  const all = dhcpState(rt, dev.id);
  for (const [pool, leases] of Object.entries(all)) {
    for (const [ip, l] of Object.entries(leases)) {
      if (l.expires <= now) continue;
      rows.push({
        pool,
        ip: n2ip(Number(ip)),
        mac: l.mac,
        state: l.state,
        expiresInSec: Math.round((l.expires - now) / 1000),
        hostname: l.hostname,
      });
    }
  }
  return rows.sort((a, b) => ip2n(a.ip) - ip2n(b.ip));
};

export const dhcpPoolStats = (dev, rt, now) =>
  Object.entries(dev.dhcp.pools).map(([name, pool]) => {
    const leases = Object.values(dhcpState(rt, dev.id)[name] || {}).filter(
      (l) => l.expires > now && l.state !== "declined",
    );
    const size = pool.len >= 31 ? 0 : 2 ** (32 - pool.len) - 2;
    const excluded =
      (pool.excluded || []).reduce((s, [lo, hi]) => s + (hi - lo + 1), 0) +
      (pool.router !== undefined ? 1 : 0);
    const usable = Math.max(0, size - excluded);
    return {
      pool: name,
      network: `${n2ip(pool.net)}/${pool.len}`,
      usable,
      leased: leases.length,
      utilisationPct: usable ? Math.round((1000 * leases.length) / usable) / 10 : 0,
    };
  });

// ---------------------------------------------------------------- DNS server

const norm = (n) => String(n).trim().toLowerCase().replace(/\.$/, "");
export const reverseName = (ip) => `${n2ip(ip).split(".").reverse().join(".")}.in-addr.arpa`;

export const dnsRecordsOf = (dev) => {
  const rs = dev.dnsServer.records.map((r) => ({ ...r, name: norm(r.name) }));
  const ptr = rs
    .filter((r) => r.type === "A")
    .map((r) => ({
      name: reverseName(ip2n(r.value)),
      type: "PTR",
      value: norm(r.name),
      ttl: r.ttl ?? 300,
      synthetic: true,
    }));
  return [...rs, ...ptr];
};

const typeNum = (t) => DNS_TYPES[t] ?? t;

export const dnsAnswer = (dev, question) => {
  const name = norm(question.name);
  const qtype = Object.entries(DNS_TYPES).find(([, v]) => v === question.type)?.[0];
  if (!qtype) return { rcode: DNS_RCODE.notimp, answers: [] };
  const recs = dnsRecordsOf(dev);
  const matches = (rname, qname) =>
    rname === qname ||
    (rname.startsWith("*.") && qname.endsWith(rname.slice(1)) && qname !== rname.slice(2));
  const answers = [];
  let current = name;
  let known = false;
  for (let hop = 0; hop < 8; hop++) {
    const here = recs.filter((r) => matches(r.name, current));
    if (here.length) known = true;
    const direct = here.filter((r) => r.type === qtype);
    if (direct.length) {
      for (const r of direct)
        answers.push({
          name: current,
          type: typeNum(r.type),
          class: 1,
          ttl: r.ttl ?? 300,
          data:
            r.type === "MX"
              ? { pref: r.pref ?? 10, host: norm(r.value) }
              : r.type === "A"
                ? r.value
                : r.type === "TXT"
                  ? r.value
                  : norm(r.value),
        });
      return { rcode: DNS_RCODE.ok, answers, authoritative: true };
    }
    const cname = here.find((r) => r.type === "CNAME");
    if (cname && qtype !== "CNAME") {
      answers.push({
        name: current,
        type: DNS_TYPES.CNAME,
        class: 1,
        ttl: cname.ttl ?? 300,
        data: norm(cname.value),
      });
      current = norm(cname.value);
      continue;
    }
    break;
  }
  const knownName = known || recs.some((r) => matches(r.name, name));
  if (answers.length) return { rcode: DNS_RCODE.ok, answers, authoritative: true };
  return { rcode: knownName ? DNS_RCODE.ok : DNS_RCODE.nxdomain, answers: [], authoritative: true };
};

// Is this server authoritative for the name (does it hold any record at or under the same registered suffix)?
export const dnsAuthoritativeFor = (dev, name) => {
  const n = norm(name);
  return dev.dnsServer.records.some((r) => {
    const rn = norm(r.name).replace(/^\*\./, "");
    return (
      n === rn ||
      n.endsWith(`.${rn}`) ||
      rn.endsWith(`.${n.split(".").slice(-2).join(".")}`) ||
      n.split(".").slice(-2).join(".") === rn.split(".").slice(-2).join(".")
    );
  });
};

export const needPool = (dev, name) => {
  const p = dev.dhcp.pools[name];
  need(p, `${dev.id} has no DHCP pool "${name}"`);
  return p;
};
