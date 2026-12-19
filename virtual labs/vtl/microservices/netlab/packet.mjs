// Packet model for the simulator. Frames are plain objects while they travel through the simulated network (cheap to inspect,
// easy to put in a trace) and can be encoded to the exact bytes a real wire would carry: Ethernet II with optional 802.1Q tag,
// ARP, IPv4 with a correct header checksum, ICMP, UDP and TCP with pseudo-header checksums, DHCP (RFC 2131) and DNS (RFC 1035).
// decodeFrame() is the inverse, so a capture written by the lab can be read back by Wireshark and by the lab itself.
import { crc32 } from "../../core/lib/crc.mjs";
import { ip2n, n2ip, macToBytes, bytesToMac, nerr, need } from "./addr.mjs";

export const ETHERTYPE = { ipv4: 0x0800, arp: 0x0806, dot1q: 0x8100 };
export const ICMP = { echoReply: 0, unreachable: 3, echoRequest: 8, timeExceeded: 11 };
export const ICMP_UNREACH = {
  net: 0,
  host: 1,
  protocol: 2,
  port: 3,
  fragNeeded: 4,
  adminProhibited: 13,
};
export const DHCP_TYPES = {
  discover: 1,
  offer: 2,
  request: 3,
  decline: 4,
  ack: 5,
  nak: 6,
  release: 7,
  inform: 8,
};
export const DNS_TYPES = { A: 1, NS: 2, CNAME: 5, PTR: 12, MX: 15, TXT: 16, AAAA: 28 };
export const DNS_RCODE = { ok: 0, formerr: 1, servfail: 2, nxdomain: 3, notimp: 4, refused: 5 };

// ---------------------------------------------------------------- checksums

export const inetChecksum = (buf) => {
  let sum = 0;
  for (let i = 0; i + 1 < buf.length; i += 2) sum += (buf[i] << 8) | buf[i + 1];
  if (buf.length % 2) sum += buf[buf.length - 1] << 8;
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
};

const pseudoHeader = (src, dst, proto, length) => {
  const b = Buffer.alloc(12);
  b.writeUInt32BE(ip2n(src), 0);
  b.writeUInt32BE(ip2n(dst), 4);
  b[8] = 0;
  b[9] = proto;
  b.writeUInt16BE(length, 10);
  return b;
};

// ---------------------------------------------------------------- constructors (what the simulator builds)

export const arpRequest = (sha, spa, tpa) => ({
  kind: "arp",
  op: 1,
  sha,
  spa,
  tha: "00:00:00:00:00:00",
  tpa,
});
export const arpReply = (sha, spa, tha, tpa) => ({ kind: "arp", op: 2, sha, spa, tha, tpa });

let ipIdCounter = 1;
export const nextIpId = () => (ipIdCounter = (ipIdCounter + 1) & 0xffff);

export const ipPacket = ({
  src,
  dst,
  proto,
  ttl = 64,
  id = nextIpId(),
  df = false,
  tos = 0,
  payload,
}) => ({ kind: "ip", src, dst, proto, ttl, id, df, tos, payload });
export const icmpEcho = ({ type = ICMP.echoRequest, id = 1, seq = 1, size = 56 }) => ({
  kind: "icmp",
  type,
  code: 0,
  id,
  seq,
  size,
});
export const icmpError = ({ type, code, orig }) => ({
  kind: "icmp",
  type,
  code,
  id: 0,
  seq: 0,
  size: 0,
  orig,
});
export const udpDatagram = ({ sport, dport, data }) => ({ kind: "udp", sport, dport, data });
export const tcpSegment = ({
  sport,
  dport,
  seq = 0,
  ack = 0,
  flags = {},
  win = 8192,
  data = { kind: "raw", size: 0 },
}) => ({
  kind: "tcp",
  sport,
  dport,
  seq,
  ack,
  flags: { syn: false, ack: false, fin: false, rst: false, psh: false, ...flags },
  win,
  data,
});
export const frame = ({ src, dst, vlan = null, payload }) => ({
  src,
  dst,
  vlan,
  etherType: payload.kind === "arp" ? ETHERTYPE.arp : ETHERTYPE.ipv4,
  payload,
});

// ---------------------------------------------------------------- DNS wire format

const encName = (name) => {
  const parts = String(name).replace(/\.$/, "").split(".").filter(Boolean);
  const bufs = [];
  for (const p of parts) {
    need(p.length >= 1 && p.length <= 63, `DNS label too long: ${p}`);
    bufs.push(Buffer.from([p.length]), Buffer.from(p, "ascii"));
  }
  bufs.push(Buffer.from([0]));
  return Buffer.concat(bufs);
};

const decName = (buf, off) => {
  const labels = [];
  let p = off;
  let jumped = false;
  let end = off;
  let guard = 0;
  for (;;) {
    need(p < buf.length && guard++ < 128, "Malformed DNS name");
    const len = buf[p];
    if (len === 0) {
      if (!jumped) end = p + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (!jumped) end = p + 2;
      p = ((len & 0x3f) << 8) | buf[p + 1];
      jumped = true;
      continue;
    }
    labels.push(buf.toString("ascii", p + 1, p + 1 + len));
    p += 1 + len;
  }
  return { name: labels.join("."), next: end };
};

const encRData = (rr) => {
  switch (rr.type) {
    case DNS_TYPES.A:
      return Buffer.from(n2ip(ip2n(rr.data)).split(".").map(Number));
    case DNS_TYPES.NS:
    case DNS_TYPES.CNAME:
    case DNS_TYPES.PTR:
      return encName(rr.data);
    case DNS_TYPES.MX:
      return Buffer.concat([
        Buffer.from([rr.data.pref >> 8, rr.data.pref & 255]),
        encName(rr.data.host),
      ]);
    case DNS_TYPES.TXT: {
      const t = Buffer.from(String(rr.data), "utf8");
      return Buffer.concat([Buffer.from([Math.min(255, t.length)]), t.subarray(0, 255)]);
    }
    default:
      return Buffer.alloc(0);
  }
};

export const encodeDns = (m) => {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(m.id & 0xffff, 0);
  const flags =
    ((m.qr ? 1 : 0) << 15) |
    (0 << 11) |
    ((m.aa ? 1 : 0) << 10) |
    ((m.rd ? 1 : 0) << 8) |
    ((m.ra ? 1 : 0) << 7) |
    (m.rcode & 15);
  head.writeUInt16BE(flags, 2);
  head.writeUInt16BE(m.questions.length, 4);
  head.writeUInt16BE((m.answers || []).length, 6);
  const parts = [head];
  for (const q of m.questions) {
    const t = Buffer.alloc(4);
    t.writeUInt16BE(q.type, 0);
    t.writeUInt16BE(q.class || 1, 2);
    parts.push(encName(q.name), t);
  }
  for (const rr of m.answers || []) {
    const data = encRData(rr);
    const t = Buffer.alloc(10);
    t.writeUInt16BE(rr.type, 0);
    t.writeUInt16BE(rr.class || 1, 2);
    t.writeUInt32BE(rr.ttl >>> 0, 4);
    t.writeUInt16BE(data.length, 8);
    parts.push(encName(rr.name), t, data);
  }
  return Buffer.concat(parts);
};

export const decodeDns = (buf) => {
  need(buf.length >= 12, "DNS message shorter than its header");
  const flags = buf.readUInt16BE(2);
  const qd = buf.readUInt16BE(4);
  const an = buf.readUInt16BE(6);
  let p = 12;
  const questions = [];
  for (let i = 0; i < qd; i++) {
    const n = decName(buf, p);
    p = n.next;
    questions.push({ name: n.name, type: buf.readUInt16BE(p), class: buf.readUInt16BE(p + 2) });
    p += 4;
  }
  const answers = [];
  for (let i = 0; i < an; i++) {
    const n = decName(buf, p);
    p = n.next;
    const type = buf.readUInt16BE(p);
    const ttl = buf.readUInt32BE(p + 4);
    const rdlen = buf.readUInt16BE(p + 8);
    p += 10;
    let data;
    if (type === DNS_TYPES.A) data = Array.from(buf.subarray(p, p + 4)).join(".");
    else if (type === DNS_TYPES.NS || type === DNS_TYPES.CNAME || type === DNS_TYPES.PTR)
      data = decName(buf, p).name;
    else if (type === DNS_TYPES.MX)
      data = { pref: buf.readUInt16BE(p), host: decName(buf, p + 2).name };
    else if (type === DNS_TYPES.TXT) data = buf.toString("utf8", p + 1, p + 1 + buf[p]);
    else data = buf.subarray(p, p + rdlen).toString("hex");
    answers.push({ name: n.name, type, class: 1, ttl, data });
    p += rdlen;
  }
  return {
    kind: "dns",
    id: buf.readUInt16BE(0),
    qr: (flags >> 15) & 1,
    aa: (flags >> 10) & 1,
    rd: (flags >> 8) & 1,
    ra: (flags >> 7) & 1,
    rcode: flags & 15,
    questions,
    answers,
  };
};

// ---------------------------------------------------------------- DHCP wire format

const DHCP_COOKIE = Buffer.from([99, 130, 83, 99]);

export const encodeDhcp = (m) => {
  const b = Buffer.alloc(236);
  b[0] = m.op;
  b[1] = 1; // htype ethernet
  b[2] = 6;
  b.writeUInt32BE(m.xid >>> 0, 4);
  b.writeUInt16BE(m.broadcast ? 0x8000 : 0, 10);
  b.writeUInt32BE(ip2n(m.ciaddr || "0.0.0.0"), 12);
  b.writeUInt32BE(ip2n(m.yiaddr || "0.0.0.0"), 16);
  b.writeUInt32BE(ip2n(m.siaddr || "0.0.0.0"), 20);
  b.writeUInt32BE(ip2n(m.giaddr || "0.0.0.0"), 24);
  macToBytes(m.chaddr).copy(b, 28);
  const o = m.options || {};
  const opts = [DHCP_COOKIE, Buffer.from([53, 1, m.msgType])];
  const ipOpt = (code, ip) => Buffer.from([code, 4, ...n2ip(ip2n(ip)).split(".").map(Number)]);
  if (o.subnetMask) opts.push(ipOpt(1, o.subnetMask));
  if (o.router) opts.push(ipOpt(3, o.router));
  if (o.dns?.length)
    opts.push(
      Buffer.from([
        6,
        4 * o.dns.length,
        ...o.dns.flatMap((d) => n2ip(ip2n(d)).split(".").map(Number)),
      ]),
    );
  if (o.hostname)
    opts.push(Buffer.from([12, o.hostname.length, ...Buffer.from(o.hostname, "ascii")]));
  if (o.requestedIp) opts.push(ipOpt(50, o.requestedIp));
  if (o.lease) {
    const l = Buffer.alloc(6);
    l[0] = 51;
    l[1] = 4;
    l.writeUInt32BE(o.lease >>> 0, 2);
    opts.push(l);
  }
  if (o.serverId) opts.push(ipOpt(54, o.serverId));
  opts.push(Buffer.from([255]));
  const body = Buffer.concat([b, ...opts]);
  return body.length < 300 ? Buffer.concat([body, Buffer.alloc(300 - body.length)]) : body;
};

export const decodeDhcp = (buf) => {
  need(buf.length >= 240 && buf.subarray(236, 240).equals(DHCP_COOKIE), "Not a DHCP message");
  const ip = (o) => n2ip(buf.readUInt32BE(o));
  const options = {};
  let msgType = 0;
  let p = 240;
  while (p < buf.length && buf[p] !== 255) {
    if (buf[p] === 0) {
      p++;
      continue;
    }
    const code = buf[p];
    const len = buf[p + 1];
    const v = buf.subarray(p + 2, p + 2 + len);
    if (code === 53) msgType = v[0];
    else if (code === 1) options.subnetMask = Array.from(v).join(".");
    else if (code === 3) options.router = Array.from(v.subarray(0, 4)).join(".");
    else if (code === 6)
      options.dns = Array.from({ length: len / 4 }, (_, i) =>
        Array.from(v.subarray(i * 4, i * 4 + 4)).join("."),
      );
    else if (code === 12) options.hostname = v.toString("ascii");
    else if (code === 50) options.requestedIp = Array.from(v).join(".");
    else if (code === 51) options.lease = v.readUInt32BE(0);
    else if (code === 54) options.serverId = Array.from(v).join(".");
    p += 2 + len;
  }
  return {
    kind: "dhcp",
    op: buf[0],
    xid: buf.readUInt32BE(4),
    broadcast: (buf.readUInt16BE(10) & 0x8000) !== 0,
    ciaddr: ip(12),
    yiaddr: ip(16),
    siaddr: ip(20),
    giaddr: ip(24),
    chaddr: bytesToMac(buf, 28),
    msgType,
    options,
  };
};

// ---------------------------------------------------------------- L4 / L3 / L2 encoding

const rawBytes = (size, fill = 0x61) => Buffer.alloc(Math.max(0, size), fill);

const encodeL4Payload = (data) => {
  if (!data) return Buffer.alloc(0);
  if (data.kind === "dhcp") return encodeDhcp(data);
  if (data.kind === "dns") return encodeDns(data);
  if (data.kind === "http") return Buffer.from(data.text, "ascii");
  return rawBytes(data.size ?? 0);
};

const encodeIcmp = (m) => {
  let body;
  if (m.type === ICMP.echoRequest || m.type === ICMP.echoReply) {
    body = Buffer.concat([Buffer.alloc(4), rawBytes(m.size ?? 56)]);
    body.writeUInt16BE(m.id & 0xffff, 0);
    body.writeUInt16BE(m.seq & 0xffff, 2);
  } else {
    const quoted = m.orig ? encodeIp(m.orig).subarray(0, 28) : Buffer.alloc(0);
    body = Buffer.concat([Buffer.alloc(4), quoted]);
  }
  const head = Buffer.from([m.type, m.code, 0, 0]);
  const msg = Buffer.concat([head, body]);
  msg.writeUInt16BE(inetChecksum(msg), 2);
  return msg;
};

const encodeUdp = (m, src, dst) => {
  const payload = encodeL4Payload(m.data);
  const h = Buffer.alloc(8);
  h.writeUInt16BE(m.sport, 0);
  h.writeUInt16BE(m.dport, 2);
  h.writeUInt16BE(8 + payload.length, 4);
  const seg = Buffer.concat([h, payload]);
  let c = inetChecksum(Buffer.concat([pseudoHeader(src, dst, 17, seg.length), seg]));
  if (c === 0) c = 0xffff;
  seg.writeUInt16BE(c, 6);
  return seg;
};

const encodeTcp = (m, src, dst) => {
  const payload = encodeL4Payload(m.data);
  const h = Buffer.alloc(20);
  h.writeUInt16BE(m.sport, 0);
  h.writeUInt16BE(m.dport, 2);
  h.writeUInt32BE(m.seq >>> 0, 4);
  h.writeUInt32BE(m.ack >>> 0, 8);
  const f = m.flags;
  h[12] = 5 << 4;
  h[13] = (f.fin ? 1 : 0) | (f.syn ? 2 : 0) | (f.rst ? 4 : 0) | (f.psh ? 8 : 0) | (f.ack ? 16 : 0);
  h.writeUInt16BE(m.win & 0xffff, 14);
  const seg = Buffer.concat([h, payload]);
  seg.writeUInt16BE(inetChecksum(Buffer.concat([pseudoHeader(src, dst, 6, seg.length), seg])), 16);
  return seg;
};

export const encodeIp = (p) => {
  let l4;
  const pl = p.payload;
  if (pl.kind === "icmp") l4 = encodeIcmp(pl);
  else if (pl.kind === "udp") l4 = encodeUdp(pl, p.src, p.dst);
  else if (pl.kind === "tcp") l4 = encodeTcp(pl, p.src, p.dst);
  else l4 = rawBytes(pl.size ?? 0);
  const h = Buffer.alloc(20);
  h[0] = 0x45;
  h[1] = p.tos || 0;
  h.writeUInt16BE(20 + l4.length, 2);
  h.writeUInt16BE(p.id & 0xffff, 4);
  h.writeUInt16BE((p.df ? 0x4000 : 0) | ((p.fragOffset || 0) >> 3) | (p.mf ? 0x2000 : 0), 6);
  h[8] = p.ttl;
  h[9] = p.proto;
  h.writeUInt32BE(ip2n(p.src), 12);
  h.writeUInt32BE(ip2n(p.dst), 16);
  h.writeUInt16BE(inetChecksum(h), 10);
  return Buffer.concat([h, l4]);
};

const encodeArp = (a) => {
  const b = Buffer.alloc(28);
  b.writeUInt16BE(1, 0);
  b.writeUInt16BE(ETHERTYPE.ipv4, 2);
  b[4] = 6;
  b[5] = 4;
  b.writeUInt16BE(a.op, 6);
  macToBytes(a.sha).copy(b, 8);
  b.writeUInt32BE(ip2n(a.spa), 14);
  macToBytes(a.tha).copy(b, 18);
  b.writeUInt32BE(ip2n(a.tpa), 24);
  return b;
};

// withFcs: append the 4-byte Ethernet FCS (CRC-32, little-endian as on the wire). Captures normally omit it.
export const encodeFrame = (f, { withFcs = false } = {}) => {
  const body = f.payload.kind === "arp" ? encodeArp(f.payload) : encodeIp(f.payload);
  const padded = body.length < 46 ? Buffer.concat([body, Buffer.alloc(46 - body.length)]) : body;
  const head = [macToBytes(f.dst), macToBytes(f.src)];
  if (f.vlan !== null && f.vlan !== undefined) {
    const tag = Buffer.alloc(4);
    tag.writeUInt16BE(ETHERTYPE.dot1q, 0);
    tag.writeUInt16BE(f.vlan & 0x0fff, 2);
    head.push(tag);
  }
  const et = Buffer.alloc(2);
  et.writeUInt16BE(f.etherType);
  const out = Buffer.concat([...head, et, padded]);
  if (!withFcs) return out;
  const fcs = Buffer.alloc(4);
  fcs.writeUInt32LE(crc32(out) >>> 0);
  return Buffer.concat([out, fcs]);
};

export const frameLength = (f) => encodeFrame(f).length + 4;

// ---------------------------------------------------------------- decoding

const decodeL4 = (proto, buf, src, dst) => {
  if (proto === 1) {
    const type = buf[0];
    const code = buf[1];
    const csumOk = inetChecksum(buf) === 0;
    if (type === ICMP.echoRequest || type === ICMP.echoReply)
      return {
        kind: "icmp",
        type,
        code,
        id: buf.readUInt16BE(4),
        seq: buf.readUInt16BE(6),
        size: buf.length - 8,
        checksumOk: csumOk,
      };
    return {
      kind: "icmp",
      type,
      code,
      id: 0,
      seq: 0,
      size: 0,
      quote: buf.subarray(8).toString("hex"),
      checksumOk: csumOk,
    };
  }
  if (proto === 17) {
    const sport = buf.readUInt16BE(0);
    const dport = buf.readUInt16BE(2);
    const len = buf.readUInt16BE(4);
    const payload = buf.subarray(8, len);
    const csumOk =
      buf.readUInt16BE(6) === 0 ||
      inetChecksum(Buffer.concat([pseudoHeader(src, dst, 17, buf.length), buf])) === 0;
    let data = { kind: "raw", size: payload.length };
    try {
      if (sport === 67 || sport === 68 || dport === 67 || dport === 68) data = decodeDhcp(payload);
      else if (sport === 53 || dport === 53) data = decodeDns(payload);
    } catch {
      /* keep raw */
    }
    return { kind: "udp", sport, dport, data, checksumOk: csumOk };
  }
  if (proto === 6) {
    const f = buf[13];
    const hdr = (buf[12] >> 4) * 4;
    return {
      kind: "tcp",
      sport: buf.readUInt16BE(0),
      dport: buf.readUInt16BE(2),
      seq: buf.readUInt32BE(4),
      ack: buf.readUInt32BE(8),
      flags: { fin: !!(f & 1), syn: !!(f & 2), rst: !!(f & 4), psh: !!(f & 8), ack: !!(f & 16) },
      win: buf.readUInt16BE(14),
      data: { kind: "raw", size: buf.length - hdr },
      checksumOk: inetChecksum(Buffer.concat([pseudoHeader(src, dst, 6, buf.length), buf])) === 0,
    };
  }
  return { kind: "raw", size: buf.length };
};

export const decodeIp = (buf) => {
  need(buf.length >= 20 && buf[0] >> 4 === 4, "Not an IPv4 packet");
  const ihl = (buf[0] & 15) * 4;
  const total = buf.readUInt16BE(2);
  const src = n2ip(buf.readUInt32BE(12));
  const dst = n2ip(buf.readUInt32BE(16));
  const proto = buf[9];
  const fl = buf.readUInt16BE(6);
  return {
    kind: "ip",
    src,
    dst,
    proto,
    ttl: buf[8],
    id: buf.readUInt16BE(4),
    df: !!(fl & 0x4000),
    mf: !!(fl & 0x2000),
    fragOffset: (fl & 0x1fff) * 8,
    tos: buf[1],
    headerChecksumOk: inetChecksum(buf.subarray(0, ihl)) === 0,
    totalLength: total,
    payload:
      fl & 0x3fff
        ? { kind: "raw", size: total - ihl }
        : decodeL4(proto, buf.subarray(ihl, total), src, dst),
  };
};

export const decodeFrame = (buf) => {
  need(buf.length >= 14, "Frame shorter than an Ethernet header");
  const dst = bytesToMac(buf, 0);
  const src = bytesToMac(buf, 6);
  let off = 12;
  let vlan = null;
  let et = buf.readUInt16BE(off);
  if (et === ETHERTYPE.dot1q) {
    vlan = buf.readUInt16BE(off + 2) & 0x0fff;
    off += 4;
    et = buf.readUInt16BE(off);
  }
  off += 2;
  const body = buf.subarray(off);
  let payload;
  if (et === ETHERTYPE.arp) {
    payload = {
      kind: "arp",
      op: body.readUInt16BE(6),
      sha: bytesToMac(body, 8),
      spa: n2ip(body.readUInt32BE(14)),
      tha: bytesToMac(body, 18),
      tpa: n2ip(body.readUInt32BE(24)),
    };
  } else if (et === ETHERTYPE.ipv4) {
    payload = decodeIp(body);
  } else {
    payload = { kind: "raw", size: body.length, etherType: et };
  }
  return { src, dst, vlan, etherType: et, payload };
};

// ---------------------------------------------------------------- summaries (what the trace and the capture viewer show)

const flagText = (f) =>
  ["syn", "ack", "fin", "rst", "psh"]
    .filter((k) => f[k])
    .map((k) => k.toUpperCase())
    .join(",") || "none";

export const describeL4 = (p) => {
  if (!p) return "";
  if (p.kind === "icmp") {
    if (p.type === ICMP.echoRequest) return `ICMP echo request id=${p.id} seq=${p.seq}`;
    if (p.type === ICMP.echoReply) return `ICMP echo reply id=${p.id} seq=${p.seq}`;
    if (p.type === ICMP.timeExceeded) return "ICMP time exceeded (TTL expired in transit)";
    if (p.type === ICMP.unreachable) {
      const why = Object.entries(ICMP_UNREACH).find(([, v]) => v === p.code)?.[0] ?? p.code;
      return `ICMP destination unreachable (${why})`;
    }
    return `ICMP type ${p.type} code ${p.code}`;
  }
  if (p.kind === "udp") {
    const d = p.data;
    if (d?.kind === "dhcp")
      return `DHCP ${Object.entries(DHCP_TYPES).find(([, v]) => v === d.msgType)?.[0] ?? "?"} xid=0x${(d.xid >>> 0).toString(16)}`;
    if (d?.kind === "dns") {
      const q = d.questions?.[0];
      return d.qr
        ? `DNS response ${q?.name ?? ""} ${d.answers?.length ?? 0} answer(s) rcode=${d.rcode}`
        : `DNS query ${q?.name ?? ""} type ${q?.type ?? ""}`;
    }
    return `UDP ${p.sport} -> ${p.dport}`;
  }
  if (p.kind === "tcp")
    return `TCP ${p.sport} -> ${p.dport} [${flagText(p.flags)}] seq=${p.seq}${p.flags.ack ? ` ack=${p.ack}` : ""}`;
  return "data";
};

export const describeFrame = (f) => {
  const pl = f.payload;
  if (pl.kind === "arp")
    return pl.op === 1 ? `ARP who-has ${pl.tpa} tell ${pl.spa}` : `ARP ${pl.spa} is-at ${pl.sha}`;
  if (pl.kind === "ip") return `${pl.src} -> ${pl.dst} ttl=${pl.ttl} ${describeL4(pl.payload)}`;
  return "frame";
};

export const protocolOf = (f) => {
  const pl = f.payload;
  if (pl.kind === "arp") return "ARP";
  if (pl.kind !== "ip") return "ETH";
  const l4 = pl.payload;
  if (l4.kind === "icmp") return "ICMP";
  if (l4.kind === "udp")
    return l4.data?.kind === "dhcp" ? "DHCP" : l4.data?.kind === "dns" ? "DNS" : "UDP";
  if (l4.kind === "tcp")
    return l4.dport === 80 || l4.sport === 80
      ? "HTTP"
      : l4.dport === 443 || l4.sport === 443
        ? "TLS"
        : "TCP";
  return "IPv4";
};

export const checkFrame = (f) => {
  if (!f?.src || !f?.dst) throw nerr("Frame without addresses");
  return true;
};
