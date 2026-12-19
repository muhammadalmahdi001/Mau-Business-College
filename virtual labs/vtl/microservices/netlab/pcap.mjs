// libpcap (classic .pcap, link type Ethernet) writer and reader, plus a capture analyser that turns a list of decoded frames
// into what a learner needs from a trace: protocol hierarchy, conversations, ARP/DNS/DHCP summaries and a list of anomalies.
import { decodeFrame, encodeFrame, protocolOf, describeFrame, ICMP, DNS_TYPES } from "./packet.mjs";
import { nerr, need, round } from "./addr.mjs";

const MAGIC_USEC = 0xa1b2c3d4;
const MAGIC_USEC_SWAPPED = 0xd4c3b2a1;
const SNAPLEN = 65535;

// entries: [{ t: milliseconds (simulated clock, may be fractional), frame }]
export const writePcap = (entries, { epochSeconds = 1767225600 } = {}) => {
  const head = Buffer.alloc(24);
  head.writeUInt32LE(MAGIC_USEC, 0);
  head.writeUInt16LE(2, 4);
  head.writeUInt16LE(4, 6);
  head.writeInt32LE(0, 8);
  head.writeUInt32LE(0, 12);
  head.writeUInt32LE(SNAPLEN, 16);
  head.writeUInt32LE(1, 20); // LINKTYPE_ETHERNET
  const parts = [head];
  for (const e of entries) {
    const data = e.bytes || encodeFrame(e.frame);
    const usTotal = Math.round(e.t * 1000);
    const rec = Buffer.alloc(16);
    rec.writeUInt32LE(epochSeconds + Math.floor(usTotal / 1e6), 0);
    rec.writeUInt32LE(usTotal % 1e6, 4);
    rec.writeUInt32LE(data.length, 8);
    rec.writeUInt32LE(data.length, 12);
    parts.push(rec, data);
  }
  return Buffer.concat(parts);
};

export const readPcap = (buf, { maxPackets = 100000 } = {}) => {
  need(buf.length >= 24, "Not a pcap file: shorter than the global header");
  const magic = buf.readUInt32LE(0);
  need(
    magic === MAGIC_USEC || magic === MAGIC_USEC_SWAPPED,
    "Not a classic pcap file (pcapng is not supported; save as pcap)",
  );
  const le = magic === MAGIC_USEC;
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const link = u32(20);
  need(link === 1, `Unsupported link type ${link}; only Ethernet captures can be read`);
  const out = [];
  let p = 24;
  let t0 = null;
  let skipped = 0;
  while (p + 16 <= buf.length && out.length < maxPackets) {
    const sec = u32(p);
    const usec = u32(p + 4);
    const incl = u32(p + 8);
    p += 16;
    if (p + incl > buf.length) break;
    const bytes = buf.subarray(p, p + incl);
    p += incl;
    const ts = sec * 1000 + usec / 1000;
    if (t0 === null) t0 = ts;
    try {
      out.push({ t: ts - t0, bytes, frame: decodeFrame(bytes) });
    } catch {
      skipped++;
    }
  }
  return { packets: out, skipped, truncated: p < buf.length };
};

const flowKey = (f) => {
  const pl = f.payload;
  if (pl.kind === "arp") return `ARP ${pl.spa} <-> ${pl.tpa}`;
  if (pl.kind !== "ip") return `${f.src} <-> ${f.dst}`;
  const l4 = pl.payload;
  const a = l4.sport !== undefined ? `${pl.src}:${l4.sport}` : pl.src;
  const b = l4.dport !== undefined ? `${pl.dst}:${l4.dport}` : pl.dst;
  const [x, y] = [a, b].sort();
  return `${l4.kind.toUpperCase()} ${x} <-> ${y}`;
};

// packets: [{t, frame, bytes?}] ; returns a structured analysis (all numbers computed from the packets themselves).
export const analyseCapture = (packets) => {
  need(Array.isArray(packets), "packets must be an array");
  const hier = new Map();
  const flows = new Map();
  const arpSeen = new Map(); // ip -> Set(mac)
  const dnsQueries = [];
  const dhcp = [];
  const anomalies = [];
  const retrans = new Set();
  const synPending = new Map();
  let bytes = 0;
  let broadcast = 0;

  packets.forEach((e, idx) => {
    const f = e.frame;
    const len = e.bytes ? e.bytes.length : encodeFrame(f).length;
    bytes += len;
    const proto = protocolOf(f);
    const h = hier.get(proto) || { protocol: proto, packets: 0, bytes: 0 };
    h.packets++;
    h.bytes += len;
    hier.set(proto, h);
    if (f.dst === "ff:ff:ff:ff:ff:ff") broadcast++;

    const key = flowKey(f);
    const fl = flows.get(key) || {
      flow: key,
      packets: 0,
      bytes: 0,
      firstMs: e.t,
      lastMs: e.t,
      protocol: proto,
    };
    fl.packets++;
    fl.bytes += len;
    fl.lastMs = e.t;
    flows.set(key, fl);

    const pl = f.payload;
    if (pl.kind === "arp") {
      const set = arpSeen.get(pl.spa) || new Set();
      set.add(pl.sha);
      arpSeen.set(pl.spa, set);
    }
    if (pl.kind === "ip") {
      const l4 = pl.payload;
      if (pl.headerChecksumOk === false)
        anomalies.push({
          packet: idx + 1,
          severity: "error",
          type: "bad-ip-checksum",
          note: `IPv4 header checksum is wrong on ${pl.src} -> ${pl.dst}`,
        });
      if (l4.checksumOk === false)
        anomalies.push({
          packet: idx + 1,
          severity: "error",
          type: "bad-l4-checksum",
          note: `${l4.kind.toUpperCase()} checksum is wrong on ${pl.src} -> ${pl.dst}`,
        });
      if (pl.ttl <= 1 && l4.kind !== "icmp")
        anomalies.push({
          packet: idx + 1,
          severity: "info",
          type: "low-ttl",
          note: `TTL ${pl.ttl} on ${pl.src} -> ${pl.dst}: packet will expire at the next router`,
        });
      if (l4.kind === "icmp" && l4.type === ICMP.unreachable)
        anomalies.push({
          packet: idx + 1,
          severity: "warn",
          type: "icmp-unreachable",
          note: `Destination unreachable reported by ${pl.src}`,
        });
      if (l4.kind === "icmp" && l4.type === ICMP.timeExceeded)
        anomalies.push({
          packet: idx + 1,
          severity: "info",
          type: "icmp-ttl-exceeded",
          note: `TTL expired; reported by ${pl.src}`,
        });
      if (l4.kind === "tcp") {
        const k = `${pl.src}:${l4.sport}>${pl.dst}:${l4.dport}`;
        const id = `${k}#${l4.seq}#${l4.flags.syn}#${l4.flags.fin}`;
        if (l4.flags.syn && !l4.flags.ack) synPending.set(k, idx + 1);
        if (l4.flags.syn && l4.flags.ack)
          synPending.delete(`${pl.dst}:${l4.dport}>${pl.src}:${l4.sport}`);
        if ((l4.flags.syn || l4.data?.size > 0) && retrans.has(id))
          anomalies.push({
            packet: idx + 1,
            severity: "warn",
            type: "tcp-retransmission",
            note: `Retransmission of seq ${l4.seq} on ${k}`,
          });
        retrans.add(id);
        if (l4.flags.rst)
          anomalies.push({
            packet: idx + 1,
            severity: "warn",
            type: "tcp-reset",
            note: `Connection reset on ${k}`,
          });
      }
      if (l4.kind === "udp" && l4.data?.kind === "dns") {
        const d = l4.data;
        const q = d.questions[0];
        if (!d.qr)
          dnsQueries.push({
            id: d.id,
            name: q?.name,
            type: Object.entries(DNS_TYPES).find(([, v]) => v === q?.type)?.[0] ?? q?.type,
            at: e.t,
            answered: false,
          });
        else {
          const m = dnsQueries.find((x) => x.id === d.id && !x.answered);
          if (m) {
            m.answered = true;
            m.rcode = d.rcode;
            m.answers = d.answers.map((a) => a.data);
            m.rttMs = round(e.t - m.at, 3);
          }
          if (d.rcode === 3)
            anomalies.push({
              packet: idx + 1,
              severity: "warn",
              type: "dns-nxdomain",
              note: `Name ${q?.name} does not exist`,
            });
        }
      }
      if (l4.kind === "udp" && l4.data?.kind === "dhcp")
        dhcp.push({
          packet: idx + 1,
          at: e.t,
          msgType: l4.data.msgType,
          yiaddr: l4.data.yiaddr,
          chaddr: l4.data.chaddr,
          summary: describeFrame(f),
        });
    }
  });

  for (const [ip, macs] of arpSeen) {
    if (macs.size > 1)
      anomalies.push({
        packet: null,
        severity: "error",
        type: "arp-conflict",
        note: `${ip} is claimed by ${macs.size} MAC addresses (${[...macs].join(", ")}): duplicate IP or ARP spoofing`,
      });
  }
  for (const [k, n] of synPending)
    anomalies.push({
      packet: n,
      severity: "warn",
      type: "syn-unanswered",
      note: `SYN on ${k} never got a SYN/ACK`,
    });
  for (const q of dnsQueries)
    if (!q.answered)
      anomalies.push({
        packet: null,
        severity: "warn",
        type: "dns-no-response",
        note: `DNS query for ${q.name} was never answered`,
      });
  if (packets.length >= 20 && broadcast / packets.length > 0.5)
    anomalies.push({
      packet: null,
      severity: "warn",
      type: "broadcast-heavy",
      note: `${Math.round((100 * broadcast) / packets.length)}% of frames are broadcasts: look for a loop or a chatty protocol`,
    });

  const durationMs = packets.length ? packets[packets.length - 1].t - packets[0].t : 0;
  return {
    packets: packets.length,
    bytes,
    durationMs: round(durationMs, 3),
    averageRateKbps: durationMs > 0 ? round((bytes * 8) / durationMs, 2) : 0,
    broadcastFrames: broadcast,
    hierarchy: [...hier.values()]
      .sort((a, b) => b.bytes - a.bytes)
      .map((h) => ({ ...h, percentBytes: bytes ? round((100 * h.bytes) / bytes, 1) : 0 })),
    conversations: [...flows.values()]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 50)
      .map((x) => ({ ...x, firstMs: round(x.firstMs, 3), lastMs: round(x.lastMs, 3) })),
    arpTable: [...arpSeen.entries()].map(([ip, macs]) => ({ ip, macs: [...macs] })),
    dns: dnsQueries,
    dhcp,
    anomalies,
  };
};

// Simple display filter ("icmp", "arp", "ip.addr==10.0.0.1", "tcp.port==80", "!arp", "dns || dhcp").
export const makeFilter = (text) => {
  const src = String(text || "").trim();
  if (!src) return () => true;
  const ors = src.split(/\s*(?:\|\||\bor\b)\s*/i);
  const term = (raw) => {
    let t = raw.trim();
    let neg = false;
    while (t.startsWith("!") || /^not\s/i.test(t)) {
      neg = !neg;
      t = t.replace(/^(!|not\s+)/i, "").trim();
    }
    let fn;
    let m;
    if ((m = /^ip\.addr\s*==\s*([\d.]+)$/i.exec(t)))
      fn = (f) => f.payload.kind === "ip" && (f.payload.src === m[1] || f.payload.dst === m[1]);
    else if ((m = /^ip\.src\s*==\s*([\d.]+)$/i.exec(t)))
      fn = (f) => f.payload.kind === "ip" && f.payload.src === m[1];
    else if ((m = /^ip\.dst\s*==\s*([\d.]+)$/i.exec(t)))
      fn = (f) => f.payload.kind === "ip" && f.payload.dst === m[1];
    else if ((m = /^eth\.addr\s*==\s*([0-9a-f:]+)$/i.exec(t)))
      fn = (f) => f.src === m[1].toLowerCase() || f.dst === m[1].toLowerCase();
    else if ((m = /^(tcp|udp)\.port\s*==\s*(\d+)$/i.exec(t)))
      fn = (f) =>
        f.payload.kind === "ip" &&
        f.payload.payload.kind === m[1].toLowerCase() &&
        (f.payload.payload.sport === Number(m[2]) || f.payload.payload.dport === Number(m[2]));
    else if ((m = /^vlan\s*==\s*(\d+)$/i.exec(t))) fn = (f) => f.vlan === Number(m[1]);
    else if (/^(arp|icmp|tcp|udp|dns|dhcp|http|tls|ip|eth)$/i.test(t)) {
      const name = t.toUpperCase();
      fn = (f) =>
        name === "IP"
          ? f.payload.kind === "ip"
          : name === "ETH"
            ? true
            : name === "TCP"
              ? f.payload.kind === "ip" && f.payload.payload.kind === "tcp"
              : name === "UDP"
                ? f.payload.kind === "ip" && f.payload.payload.kind === "udp"
                : protocolOf(f) === name;
    } else
      throw nerr(
        `Unsupported filter term "${t}". Try: icmp, arp, dns, dhcp, tcp, udp, ip.addr==A.B.C.D, tcp.port==80, vlan==10, !arp, a || b`,
      );
    return neg ? (f) => !fn(f) : fn;
  };
  const groups = ors.map((g) => g.split(/\s*(?:&&|\band\b)\s*/i).map(term));
  return (f) => groups.some((all) => all.every((fn) => fn(f)));
};
