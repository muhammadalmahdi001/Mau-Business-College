// User-level operations that drive a Network: each one injects real packets, lets the discrete-event simulator run, and
// turns what came back (or did not) into a structured result plus the IOS / Linux style text a learner expects to see.
import { n2ip, ip2n, isIp, need, nerr, round, BROADCAST_MAC, normMac, networkOf } from "./addr.mjs";
import {
  ipPacket,
  icmpEcho,
  udpDatagram,
  tcpSegment,
  frame as mkFrame,
  arpReply,
  ICMP,
  ICMP_UNREACH,
  DHCP_TYPES,
  DNS_TYPES,
  DNS_RCODE,
} from "./packet.mjs";
import { isHost, deviceByHostname, deviceByIp } from "./topology.mjs";

// Probe ids come from the lab's own runtime counter so a repeated operation on an identical lab produces an identical trace.
const nextProbeId = (net) => {
  net.rt.seq = (net.rt.seq || 0) + 1;
  return 100 + (net.rt.seq % 60000);
};

const firstAddress = (dev) => Object.values(dev.interfaces).find((i) => i.ip !== null);

// ---------------------------------------------------------------- name resolution

export const resolveTarget = (net, src, target) => {
  if (isIp(String(target))) return { ip: ip2n(String(target)), name: null, via: "literal" };
  const name = String(target).trim();
  if (src.host.dns.length) {
    const r = dnsQuery(net, src.id, name, {});
    if (r.status === "ok" && r.addresses.length)
      return { ip: ip2n(r.addresses[0]), name, via: `DNS ${r.server}`, dns: r };
    throw nerr(
      `Name resolution failed for "${name}": ${r.status === "ok" ? "no A record" : r.status}`,
      { dns: r },
    );
  }
  const d = deviceByHostname(net.topo, name);
  if (d) {
    const a = firstAddress(d);
    if (a) return { ip: a.ip, name, via: "lab device name (no DNS server configured)" };
  }
  throw nerr(
    `Cannot resolve "${name}": use an IPv4 address, a device name, or configure a DNS server on ${src.id}`,
  );
};

export const reverseLookup = (net, ip) => {
  const hit = deviceByIp(net.topo, ip);
  return hit ? hit.dev.hostname : null;
};

// ---------------------------------------------------------------- ping

export const ping = (net, srcId, target, opts = {}) => {
  const src = net.dev(srcId);
  const {
    count = 4,
    size = 56,
    ttl = 64,
    intervalMs = 1000,
    timeoutMs = 2000,
    df = false,
    source = null,
    viaIfc = null,
  } = opts;
  need(Number.isInteger(count) && count >= 1 && count <= 100, "count must be between 1 and 100");
  need(
    Number.isInteger(size) && size >= 0 && size <= 18000,
    "size must be between 0 and 18000 bytes",
  );
  need(Number.isInteger(ttl) && ttl >= 1 && ttl <= 255, "ttl must be between 1 and 255");
  const dest = resolveTarget(net, src, target);
  const id = nextProbeId(net);
  const results = [];
  const t0 = net.now;
  for (let i = 0; i < count; i++) {
    const seq = i + 1;
    const rec = {
      seq,
      status: "pending",
      from: null,
      rttMs: null,
      ttl: null,
      sentAt: t0 + i * intervalMs,
    };
    results.push(rec);
    let stop = () => {};
    net.schedule(
      i * intervalMs,
      () => {
        rec.sentAt = net.now;
        stop = net.listen(
          src.id,
          (p) =>
            p.payload.kind === "icmp" &&
            ((p.payload.type === ICMP.echoReply && p.payload.id === id && p.payload.seq === seq) ||
              ((p.payload.type === ICMP.unreachable || p.payload.type === ICMP.timeExceeded) &&
                p.payload.orig?.payload?.kind === "icmp" &&
                p.payload.orig.payload.id === id &&
                p.payload.orig.payload.seq === seq)),
          (p) => {
            if (rec.status !== "pending") return;
            const m = p.payload;
            rec.from = p.src;
            rec.rttMs = round(net.now - rec.sentAt, 3);
            rec.ttl = p.ttl;
            if (m.type === ICMP.echoReply) rec.status = "reply";
            else if (m.type === ICMP.timeExceeded) rec.status = "ttl-exceeded";
            else
              rec.status =
                m.code === ICMP_UNREACH.adminProhibited
                  ? "admin-prohibited"
                  : m.code === ICMP_UNREACH.fragNeeded
                    ? "frag-needed"
                    : m.code === ICMP_UNREACH.host
                      ? "host-unreachable"
                      : "net-unreachable";
            if (m.nextHopMtu) rec.nextHopMtu = m.nextHopMtu;
            stop();
          },
          { once: true },
        );
        const pkt = ipPacket({
          src: source ? n2ip(ip2n(source)) : null,
          dst: n2ip(dest.ip),
          proto: 1,
          ttl,
          df,
          payload: icmpEcho({ id, seq, size }),
        });
        const sent = net.originate(src, pkt, { viaIfc });
        if (!sent.ok) {
          rec.status = "no-route";
          rec.error = sent.reason;
          stop();
        }
      },
      "ping-send",
    );
    net.schedule(
      i * intervalMs + timeoutMs,
      () => {
        if (rec.status === "pending") {
          rec.status = "timeout";
          stop();
        }
      },
      "ping-timeout",
    );
  }
  net.run();
  const got = results.filter((r) => r.status === "reply");
  const rtts = got.map((r) => r.rttMs);
  const stats = {
    sent: count,
    received: got.length,
    lossPct: round(((count - got.length) / count) * 100, 1),
    minMs: rtts.length ? Math.min(...rtts) : null,
    avgMs: rtts.length ? round(rtts.reduce((a, b) => a + b, 0) / rtts.length, 3) : null,
    maxMs: rtts.length ? Math.max(...rtts) : null,
  };
  return {
    target: { ip: n2ip(dest.ip), name: dest.name, via: dest.via },
    size,
    ttl,
    results: results.map((r) => ({ ...r, sentAt: undefined })),
    stats,
    diagnosis: diagnosePing(results, net, src, dest),
  };
};

const diagnosePing = (results, net, src, dest) => {
  const replies = results.filter((r) => r.status === "reply").length;
  if (replies === results.length) return "Destination reachable.";
  const err = results.find((r) => !["reply", "timeout", "pending"].includes(r.status));
  if (err) {
    const who = err.from
      ? `${err.from}${reverseLookup(net, ip2n(err.from)) ? ` (${reverseLookup(net, ip2n(err.from))})` : ""}`
      : "an upstream device";
    const why = {
      "net-unreachable": `${who} has no route to ${n2ip(dest.ip)}: check its routing table`,
      "host-unreachable": `${who} could not reach the host on its connected subnet (ARP failed): is the host up and on the right VLAN/subnet?`,
      "admin-prohibited": `${who} blocked the packet with an ACL or firewall rule`,
      "frag-needed": `the packet is larger than the path MTU (${err.nextHopMtu ?? "?"}) and the DF bit is set`,
      "ttl-exceeded": `the TTL ran out at ${who}: probably a routing loop or too small a TTL`,
      "no-route": `${src.id} has no route to ${n2ip(dest.ip)}: ${err.error || "configure an address and default gateway"}`,
    }[err.status];
    return `ICMP error from the network: ${why}.`;
  }
  const arpFail = net.trace.find((e) => e.arpFailed);
  if (arpFail)
    return `ARP failed on ${arpFail.dev} ${arpFail.ifc}: the next hop did not answer. Check cabling, VLANs and the next-hop address.`;
  const acl = net.trace.find((e) => e.kind === "acl" && e.denied);
  if (acl) return `Silently filtered: ${acl.msg}`;
  if (replies > 0)
    return "Partial loss: the path works but frames are being lost (see link loss settings) or the destination is rate-limiting.";
  return "No reply and no error: the request or the reply was dropped somewhere. Trace the packet to see where.";
};

const ICMP_CHAR = {
  reply: "!",
  timeout: ".",
  "net-unreachable": "U",
  "host-unreachable": "U",
  "admin-prohibited": "A",
  "frag-needed": "M",
  "ttl-exceeded": "&",
  "no-route": ".",
};

export const renderPing = (dev, res) => {
  if (isHost(dev)) {
    const lines = [
      `PING ${res.target.name || res.target.ip} (${res.target.ip}) ${res.size}(${res.size + 28}) bytes of data.`,
    ];
    for (const r of res.results) {
      if (r.status === "reply")
        lines.push(
          `${res.size + 8} bytes from ${r.from}: icmp_seq=${r.seq} ttl=${r.ttl} time=${r.rttMs} ms`,
        );
      else if (r.status === "timeout") lines.push(`Request timeout for icmp_seq ${r.seq}`);
      else if (r.status === "no-route") lines.push(`ping: connect: Network is unreachable`);
      else
        lines.push(
          `From ${r.from} icmp_seq=${r.seq} ${{ "net-unreachable": "Destination Net Unreachable", "host-unreachable": "Destination Host Unreachable", "admin-prohibited": "Packet filtered", "ttl-exceeded": "Time to live exceeded", "frag-needed": "Frag needed and DF set" }[r.status] || r.status}`,
        );
    }
    lines.push(
      "",
      `--- ${res.target.ip} ping statistics ---`,
      `${res.stats.sent} packets transmitted, ${res.stats.received} received, ${res.stats.lossPct}% packet loss`,
    );
    if (res.stats.received)
      lines.push(`rtt min/avg/max = ${res.stats.minMs}/${res.stats.avgMs}/${res.stats.maxMs} ms`);
    return lines.join("\n");
  }
  const marks = res.results.map((r) => ICMP_CHAR[r.status] || "?").join("");
  const lines = [
    "Type escape sequence to abort.",
    `Sending ${res.stats.sent}, ${res.size + 28}-byte ICMP Echos to ${res.target.ip}, timeout is 2 seconds:`,
    marks,
    `Success rate is ${Math.round((100 * res.stats.received) / res.stats.sent)} percent (${res.stats.received}/${res.stats.sent})${res.stats.received ? `, round-trip min/avg/max = ${Math.max(1, Math.round(res.stats.minMs))}/${Math.max(1, Math.round(res.stats.avgMs))}/${Math.max(1, Math.round(res.stats.maxMs))} ms` : ""}`,
  ];
  return lines.join("\n");
};

// ---------------------------------------------------------------- traceroute

export const traceroute = (net, srcId, target, opts = {}) => {
  const src = net.dev(srcId);
  const { maxHops = 16, probes = 3, timeoutMs = 1500, source = null } = opts;
  need(
    Number.isInteger(maxHops) && maxHops >= 1 && maxHops <= 40,
    "maxHops must be between 1 and 40",
  );
  need(Number.isInteger(probes) && probes >= 1 && probes <= 5, "probes must be between 1 and 5");
  const dest = resolveTarget(net, src, target);
  const id = nextProbeId(net);
  const hops = [];
  let reachedAt = null;
  const spacing = 5;
  for (let h = 1; h <= maxHops; h++) {
    const hop = { hop: h, probes: [] };
    hops.push(hop);
    for (let p = 0; p < probes; p++) {
      const seq = h * 10 + p;
      const rec = { status: "pending", from: null, rttMs: null };
      hop.probes.push(rec);
      let stop = () => {};
      const at = ((h - 1) * probes + p) * spacing;
      net.schedule(
        at,
        () => {
          const sent = net.now;
          stop = net.listen(
            src.id,
            (pk) =>
              pk.payload.kind === "icmp" &&
              ((pk.payload.type === ICMP.echoReply &&
                pk.payload.id === id &&
                pk.payload.seq === seq) ||
                ((pk.payload.type === ICMP.timeExceeded || pk.payload.type === ICMP.unreachable) &&
                  pk.payload.orig?.payload?.kind === "icmp" &&
                  pk.payload.orig.payload.id === id &&
                  pk.payload.orig.payload.seq === seq)),
            (pk) => {
              rec.from = pk.src;
              rec.rttMs = round(net.now - sent, 3);
              rec.status =
                pk.payload.type === ICMP.echoReply
                  ? "reached"
                  : pk.payload.type === ICMP.timeExceeded
                    ? "hop"
                    : "unreachable";
              rec.code = pk.payload.code;
              stop();
            },
            { once: true },
          );
          const out = net.originate(
            src,
            ipPacket({
              src: source,
              dst: n2ip(dest.ip),
              proto: 1,
              ttl: h,
              payload: icmpEcho({ id, seq, size: 32 }),
            }),
          );
          if (!out.ok) {
            rec.status = "no-route";
            stop();
          }
        },
        "trace-send",
      );
      net.schedule(
        at + timeoutMs,
        () => {
          if (rec.status === "pending") {
            rec.status = "timeout";
            stop();
          }
        },
        "trace-timeout",
      );
    }
  }
  net.run();
  const out = [];
  for (const hop of hops) {
    const done = hop.probes.some((p) => p.status === "reached" || p.status === "unreachable");
    out.push({
      hop: hop.hop,
      address: hop.probes.find((p) => p.from)?.from ?? null,
      name: hop.probes.find((p) => p.from)
        ? reverseLookup(net, ip2n(hop.probes.find((p) => p.from).from))
        : null,
      rttMs: hop.probes.map((p) => p.rttMs),
      status: done
        ? hop.probes.some((p) => p.status === "reached")
          ? "reached"
          : "unreachable"
        : hop.probes.every((p) => p.status === "timeout" || p.status === "no-route")
          ? "no-reply"
          : "hop",
      code: hop.probes.find((p) => p.code !== undefined)?.code,
    });
    if (done) {
      reachedAt = hop.hop;
      break;
    }
  }
  return {
    target: { ip: n2ip(dest.ip), name: dest.name, via: dest.via },
    hops: out,
    reached: reachedAt !== null,
    hopCount: reachedAt,
  };
};

export const renderTraceroute = (dev, res) => {
  const lines = [
    `Tracing the route to ${res.target.name ? `${res.target.name} (${res.target.ip})` : res.target.ip}`,
    "",
  ];
  for (const h of res.hops) {
    const times = h.rttMs
      .map((t) => (t === null ? "*" : `${Math.max(1, Math.round(t))} msec`))
      .join("  ");
    const who = h.address ? `${h.address}${h.name ? ` (${h.name})` : ""}` : "";
    const note =
      h.status === "unreachable" ? `  !${h.code === ICMP_UNREACH.adminProhibited ? "A" : "U"}` : "";
    lines.push(`  ${String(h.hop).padStart(2)}  ${who ? `${who}  ` : ""}${times}${note}`);
  }
  if (!res.reached) lines.push("", "Destination not reached.");
  void dev;
  return lines.join("\n");
};

// ---------------------------------------------------------------- TCP and HTTP

export const tcpConnect = (net, srcId, target, port, opts = {}) => {
  const src = net.dev(srcId);
  const { timeoutMs = 3000, http = false, path = "/", host = null } = opts;
  need(Number.isInteger(port) && port >= 1 && port <= 65535, "port must be between 1 and 65535");
  const dest = resolveTarget(net, src, target);
  const sport = net.ephemeral(src.id);
  const iss = (Math.floor(net.rng() * 0xffffff) + 5000) >>> 0;
  const res = {
    target: { ip: n2ip(dest.ip), name: dest.name },
    port,
    sport,
    state: "pending",
    rttMs: null,
    events: [],
    http: null,
  };
  const t0 = net.now;
  const note = (m) => res.events.push({ t: round(net.now - t0, 3), msg: m });
  const send = (flags, extra = {}) =>
    net.originate(
      src,
      ipPacket({
        src: null,
        dst: n2ip(dest.ip),
        proto: 6,
        ttl: 64,
        payload: tcpSegment({ sport, dport: port, flags, ...extra }),
      }),
    );
  let finish = () => {};
  const stop = net.listen(
    src.id,
    (p) =>
      (p.payload.kind === "tcp" &&
        p.payload.sport === port &&
        p.payload.dport === sport &&
        p.src === n2ip(dest.ip)) ||
      (p.payload.kind === "icmp" &&
        p.payload.type === ICMP.unreachable &&
        p.payload.orig?.payload?.kind === "tcp" &&
        p.payload.orig.payload.sport === sport),
    (p) => {
      const m = p.payload;
      if (m.kind === "icmp") {
        res.state = m.code === ICMP_UNREACH.adminProhibited ? "blocked" : "unreachable";
        res.blockedBy = p.src;
        note(`ICMP unreachable (code ${m.code}) from ${p.src}`);
        finish();
        return;
      }
      if (m.flags.rst) {
        res.state = "refused";
        note("RST: connection refused (nothing listens on that port)");
        finish();
        return;
      }
      if (m.flags.syn && m.flags.ack && res.state === "pending") {
        res.state = "established";
        res.rttMs = round(net.now - t0, 3);
        note(`SYN/ACK received: connection established in ${res.rttMs} ms`);
        send({ ack: true }, { seq: (iss + 1) >>> 0, ack: (m.seq + 1) >>> 0 });
        if (http) {
          const text = `GET ${path} HTTP/1.1\r\nHost: ${host || dest.name || n2ip(dest.ip)}\r\nUser-Agent: netlab\r\nConnection: close\r\n\r\n`;
          note(`sending HTTP request GET ${path}`);
          send(
            { ack: true, psh: true },
            { seq: (iss + 1) >>> 0, ack: (m.seq + 1) >>> 0, data: { kind: "http", text } },
          );
        } else {
          send({ fin: true, ack: true }, { seq: (iss + 1) >>> 0, ack: (m.seq + 1) >>> 0 });
          finish();
        }
        return;
      }
      if (m.data?.kind === "http") {
        const status = /^HTTP\/1\.1 (\d{3})/.exec(m.data.text);
        res.http = {
          status: status ? Number(status[1]) : null,
          bytes: m.data.text.length,
          totalMs: round(net.now - t0, 3),
          body: m.data.text.split("\r\n\r\n")[1] || "",
        };
        note(`HTTP response ${res.http.status} (${res.http.bytes} bytes)`);
        finish();
      }
    },
  );
  finish = () => {
    stop();
  };
  net.schedule(0, () => {
    note(`SYN ${src.id}:${sport} -> ${n2ip(dest.ip)}:${port}`);
    const o = send({ syn: true }, { seq: iss });
    if (!o.ok) {
      res.state = "no-route";
      res.error = o.reason;
      stop();
    }
  });
  net.schedule(timeoutMs, () => {
    if (res.state === "pending") {
      res.state = "timeout";
      note("no answer: the SYN (or its reply) was silently dropped");
    }
    stop();
  });
  net.run();
  if (res.state === "established" && http && !res.http)
    res.http = { status: null, bytes: 0, totalMs: null, body: "" };
  return res;
};

// ---------------------------------------------------------------- DNS client

export const dnsQuery = (net, srcId, name, opts = {}) => {
  const src = net.dev(srcId);
  const type = opts.type || "A";
  need(DNS_TYPES[type], `Unsupported DNS type ${type}`);
  const server = opts.server ? ip2n(opts.server) : src.host.dns[0];
  const res = {
    name,
    type,
    server: server === undefined ? null : n2ip(server),
    status: "pending",
    rcode: null,
    addresses: [],
    answers: [],
    rttMs: null,
    attempts: 0,
  };
  if (server === undefined) {
    res.status = "no-server";
    return res;
  }
  const sport = net.ephemeral(src.id);
  const id = Math.floor(net.rng() * 65535);
  const t0 = net.now;
  const stop = net.listen(
    src.id,
    (p) =>
      p.payload.kind === "udp" &&
      p.payload.dport === sport &&
      p.payload.data?.kind === "dns" &&
      p.payload.data.qr &&
      p.payload.data.id === id,
    (p) => {
      const d = p.payload.data;
      res.rcode = d.rcode;
      res.answers = d.answers;
      res.addresses = d.answers.filter((a) => a.type === DNS_TYPES.A).map((a) => a.data);
      res.rttMs = round(net.now - t0, 3);
      res.status =
        d.rcode === DNS_RCODE.ok
          ? "ok"
          : d.rcode === DNS_RCODE.nxdomain
            ? "nxdomain"
            : `rcode-${d.rcode}`;
      stop();
    },
    { once: true },
  );
  const attempt = (n) => {
    if (res.status !== "pending") return;
    if (n > 2) {
      res.status = "timeout";
      stop();
      return;
    }
    res.attempts = n;
    const q = {
      kind: "dns",
      id,
      qr: 0,
      rd: 1,
      ra: 0,
      aa: 0,
      rcode: 0,
      questions: [{ name, type: DNS_TYPES[type], class: 1 }],
      answers: [],
    };
    const o = net.originate(
      src,
      ipPacket({
        src: null,
        dst: n2ip(server),
        proto: 17,
        ttl: 64,
        payload: udpDatagram({ sport, dport: 53, data: q }),
      }),
    );
    if (!o.ok) {
      res.status = "no-route";
      res.error = o.reason;
      stop();
      return;
    }
    net.schedule(2000, () => attempt(n + 1), "dns-retry");
  };
  net.schedule(0, () => attempt(1));
  net.run();
  if (res.status === "pending") res.status = "timeout";
  return res;
};

// ---------------------------------------------------------------- DHCP client

const maskText = (len) => n2ip(len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0);

export const dhcpAcquire = (net, hostId, opts = {}) => {
  const host = net.dev(hostId);
  need(isHost(host), "DHCP client operations run on a pc or server");
  const nic = host.interfaces.Ethernet0;
  const { release = false } = opts;
  const res = { host: hostId, mac: nic.mac, status: "pending", timeline: [], lease: null };
  const t0 = net.now;
  const mark = (m) => res.timeline.push({ t: round(net.now - t0, 3), msg: m });
  if (release) {
    if (nic.ip === null) {
      res.status = "nothing-to-release";
      return res;
    }
    const msg = {
      kind: "dhcp",
      op: 1,
      xid: 1,
      broadcast: false,
      ciaddr: n2ip(nic.ip),
      yiaddr: "0.0.0.0",
      siaddr: "0.0.0.0",
      giaddr: "0.0.0.0",
      chaddr: nic.mac,
      msgType: DHCP_TYPES.release,
      options: {},
    };
    net.originate(
      host,
      ipPacket({
        src: n2ip(nic.ip),
        dst: host.host.gateway ? n2ip(host.host.gateway) : "255.255.255.255",
        proto: 17,
        payload: udpDatagram({ sport: 68, dport: 67, data: msg }),
      }),
    );
    nic.ip = null;
    nic.len = null;
    host.host.gateway = null;
    host.host.dns = [];
    net.dirty = true;
    net.invalidate();
    net.run();
    res.status = "released";
    return res;
  }
  const xid = Math.floor(net.rng() * 0xffffffff) >>> 0;
  const base = {
    kind: "dhcp",
    op: 1,
    xid,
    broadcast: true,
    ciaddr: "0.0.0.0",
    yiaddr: "0.0.0.0",
    siaddr: "0.0.0.0",
    giaddr: "0.0.0.0",
    chaddr: nic.mac,
  };
  const sendBroadcast = (msg) => {
    const p = ipPacket({
      src: "0.0.0.0",
      dst: "255.255.255.255",
      proto: 17,
      ttl: 64,
      payload: udpDatagram({ sport: 68, dport: 67, data: msg }),
    });
    net.emitFrame(host, nic, mkFrame({ src: nic.mac, dst: BROADCAST_MAC, payload: p }));
  };
  let stage = "discover";
  let stop = () => {};
  const handler = (p) => {
    const d = p.payload.data;
    if (d.msgType === DHCP_TYPES.offer && stage === "discover") {
      stage = "request";
      mark(
        `OFFER ${d.yiaddr} from ${d.options.serverId} (router ${d.options.router || "-"}, lease ${d.options.lease}s)`,
      );
      sendBroadcast({
        ...base,
        msgType: DHCP_TYPES.request,
        options: {
          requestedIp: d.yiaddr,
          serverId: d.options.serverId,
          hostname: host.host.hostname,
        },
      });
      mark("REQUEST sent");
    } else if (d.msgType === DHCP_TYPES.ack && stage === "request") {
      stage = "done";
      const len = d.options.subnetMask
        ? 32 - Math.log2((~ip2n(d.options.subnetMask) + 1) >>> 0 || 1)
        : 24;
      nic.ip = ip2n(d.yiaddr);
      nic.len = Math.round(len);
      host.host.gateway = d.options.router ? ip2n(d.options.router) : null;
      host.host.dns = (d.options.dns || []).map(ip2n);
      host.host.dhcpClient = true;
      net.dirty = true;
      net.invalidate();
      res.status = "bound";
      res.lease = {
        ip: d.yiaddr,
        mask: d.options.subnetMask || maskText(nic.len),
        gateway: d.options.router || null,
        dns: d.options.dns || [],
        leaseSec: d.options.lease,
        server: d.options.serverId,
      };
      mark(`ACK: bound ${d.yiaddr}/${nic.len}`);
      stop();
    } else if (d.msgType === DHCP_TYPES.nak) {
      res.status = "nak";
      mark("NAK: server refused the address");
      stop();
    }
  };
  stop = net.listen(
    host.id,
    (p) =>
      p.payload.kind === "udp" &&
      p.payload.dport === 68 &&
      p.payload.data?.kind === "dhcp" &&
      p.payload.data.op === 2 &&
      p.payload.data.xid === xid &&
      p.payload.data.chaddr === nic.mac,
    handler,
  );
  net.listeners[net.listeners.length - 1].dhcp = true;
  const previousIp = nic.ip;
  if (previousIp !== null) {
    nic.ip = null;
    nic.len = null;
    net.invalidate();
  }
  net.schedule(0, () => {
    mark("DISCOVER broadcast");
    sendBroadcast({
      ...base,
      msgType: DHCP_TYPES.discover,
      options: { hostname: host.host.hostname },
    });
  });
  net.schedule(6000, () => {
    if (res.status === "pending") {
      res.status = "no-offer";
      mark(
        "no OFFER received: no DHCP server reachable (is a relay configured? is the server in another VLAN?)",
      );
      stop();
    }
  });
  net.run();
  if (res.status === "pending") res.status = "no-offer";
  if (res.status !== "bound" && previousIp !== null && nic.ip === null) {
    nic.ip = previousIp;
    net.invalidate();
  }
  return res;
};

// ---------------------------------------------------------------- layer 2 exercises (training topologies only)

// A host announces an IP address it does not own (ARP spoofing demonstration; blocked by DAI / static ARP in the lab).
export const arpAnnounce = (net, hostId, claimIp, { broadcast = true } = {}) => {
  const host = net.dev(hostId);
  const nic = host.interfaces.Ethernet0;
  need(nic.ip !== null, `${hostId} needs an IP address to send ARP`);
  const ip = n2ip(ip2n(claimIp));
  const before = {};
  for (const d of Object.values(net.topo.devices)) {
    const e = net.arpCache(d.id)[ip2n(ip)];
    if (e) before[d.id] = e.mac;
  }
  const f = mkFrame({
    src: nic.mac,
    dst: broadcast ? BROADCAST_MAC : nic.mac,
    payload: arpReply(nic.mac, ip, BROADCAST_MAC, ip),
  });
  net.schedule(0, () => net.emitFrame(host, nic, f));
  net.run();
  const poisoned = [];
  for (const d of Object.values(net.topo.devices)) {
    const e = net.arpCache(d.id)[ip2n(ip)];
    if (e && e.mac === nic.mac && before[d.id] !== nic.mac && d.id !== hostId)
      poisoned.push({ device: d.id, previous: before[d.id] || null, now: nic.mac });
  }
  const blocked = net.trace.filter((e) => e.violation);
  return {
    claimed: ip,
    byMac: nic.mac,
    poisonedCaches: poisoned,
    blockedBy: blocked.map((b) => `${b.dev} ${b.ifc}: ${b.msg}`),
    outcome: poisoned.length
      ? "ARP caches were overwritten: traffic for the victim now flows to the attacker"
      : blocked.length
        ? "Blocked by a layer 2 security feature"
        : "No cache changed",
  };
};

// A host sends frames with many different source MACs to show CAM-table pressure and port security.
export const macFlood = (net, hostId, count = 50) => {
  const host = net.dev(hostId);
  const nic = host.interfaces.Ethernet0;
  need(Number.isInteger(count) && count >= 1 && count <= 500, "count must be between 1 and 500");
  const hit = net.idx.get(`${hostId}|Ethernet0`);
  need(hit, `${hostId} is not cabled`);
  const sw = net.topo.devices[hit.peer.dev];
  for (let i = 0; i < count; i++) {
    const mac = `0a:00:${((i >> 8) & 255).toString(16).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}:aa:bb`;
    net.schedule(
      i * 0.01,
      () =>
        net.txPhysical(
          host,
          "Ethernet0",
          mkFrame({
            src: mac,
            dst: BROADCAST_MAC,
            payload: ipPacket({
              src: `169.254.${(i >> 8) & 255}.${i & 255 || 1}`,
              dst: "255.255.255.255",
              proto: 17,
              ttl: 1,
              payload: udpDatagram({ sport: 9, dport: 9, data: { kind: "raw", size: 18 } }),
            }),
          }),
        ),
      "flood",
    );
  }
  net.run();
  const table = net.macTable(sw);
  const learned = Object.values(table).reduce((s, v) => s + Object.keys(v).length, 0);
  const port = sw.interfaces[hit.peer.ifc];
  return {
    switch: sw.id,
    port: port.name,
    framesSent: count,
    macAddressesLearned: learned,
    portErrDisabled: port.errDisabled,
    portSecurityEnabled: port.portSecurity.enabled,
    outcome: port.errDisabled
      ? "Port security shut the port down after the first violation"
      : port.portSecurity.enabled
        ? "Port security restricted the extra addresses"
        : "Without port security the switch learned every forged address",
  };
};
