// The packet-level simulator. A Network is built from a topology (and the persistent runtime state of the lab) and then
// driven by operations (ping, traceroute, TCP, DNS, DHCP ...). Everything that happens is a timed event: frames are
// transmitted with the link's delay and serialisation time, switches learn and flood, routers look up their RIB, resolve
// next hops with ARP, apply ACLs and NAT, decrement TTL, fragment, and generate ICMP errors. Every decision is written to a
// trace so a learner can follow one packet hop by hop.
import {
  n2ip,
  ip2n,
  networkOf,
  broadcastOf,
  inSubnet,
  BROADCAST_MAC,
  isMulticastMac,
  makeRng,
  round,
  need,
  nerr,
  clone,
} from "./addr.mjs";
import { isHost, isSwitch, linkIndex, ifaceUp, portCarriesVlan, ifaceStatus } from "./topology.mjs";
import { computeStp, stpState, findForwardingLoops } from "./l2.mjs";
import { computeRouting, participatesInRouting } from "./routing.mjs";
import { computeFhrp } from "./fhrp.mjs";
import {
  frame as mkFrame,
  arpRequest,
  arpReply,
  ipPacket,
  icmpError,
  icmpEcho,
  udpDatagram,
  tcpSegment,
  describeFrame,
  describeL4,
  encodeFrame,
  frameLength,
  encodeIp,
  ICMP,
  ICMP_UNREACH,
  DHCP_TYPES,
  DNS_RCODE,
  DNS_TYPES,
  protocolOf,
} from "./packet.mjs";
import { evaluateAcl, ruleText } from "./acl.mjs";
import {
  flowOf,
  natOutbound,
  natInbound,
  sessionMatch,
  sessionCreate,
  dhcpHandle,
  dnsAnswer,
  natState,
} from "./services.mjs";

export const newRuntime = () => ({
  clock: 0,
  mac: {},
  arp: {},
  nat: {},
  dhcp: {},
  sessions: {},
  counters: {},
  aclHits: {},
  snooping: {},
  fhrpActive: {},
  logs: {},
  seq: 0,
});

const ARP_TTL_MS = 240000;
const MAC_AGING_MS = 300000;
const ARP_RETRY_MS = 1000;
const ARP_TRIES = 3;
const DEFAULT_MAX_EVENTS = 20000;

class EventQueue {
  constructor() {
    this.h = [];
    this.n = 0;
  }

  get size() {
    return this.h.length;
  }

  push(t, fn, label) {
    const e = { t, n: this.n++, fn, label };
    const h = this.h;
    h.push(e);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p].t < e.t || (h[p].t === e.t && h[p].n < e.n)) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = e;
  }

  pop() {
    const h = this.h;
    const top = h[0];
    const last = h.pop();
    if (h.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= h.length) break;
        if (
          c + 1 < h.length &&
          (h[c + 1].t < h[c].t || (h[c + 1].t === h[c].t && h[c + 1].n < h[c].n))
        )
          c++;
        if (last.t < h[c].t || (last.t === h[c].t && last.n < h[c].n)) break;
        h[i] = h[c];
        i = c;
      }
      h[i] = last;
    }
    return top;
  }
}

const flowHash = (pkt) => {
  const l4 = pkt.payload;
  const s = `${pkt.src}|${pkt.dst}|${pkt.proto}|${l4.sport ?? l4.id ?? 0}|${l4.dport ?? 0}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
};

export class Network {
  constructor(topo, rt = newRuntime(), opts = {}) {
    this.topo = topo;
    this.rt = rt;
    this.opts = {
      seed: 1,
      maxEvents: DEFAULT_MAX_EVENTS,
      traceLimit: 6000,
      captureLimit: 3000,
      capture: [],
      ...opts,
    };
    this.rng = makeRng(this.opts.seed);
    this.idx = linkIndex(topo);
    this.queue = new EventQueue();
    this.now = rt.clock || 0;
    this.trace = [];
    this.traceDropped = 0;
    this.captures = new Map();
    this.captureAll = this.opts.capture.includes("*");
    this.captureSet = new Set(this.opts.capture.filter((c) => c !== "*"));
    this.listeners = [];
    this.pendingArp = new Map();
    this.eventCount = 0;
    this.aborted = null;
    this.dirty = false;
    this.ephemeralPorts = new Map();
    this.reassembly = new Map();
    this.dnsPending = new Map();
    this.relayPending = new Map();
    this.stats = { framesSent: 0, framesDropped: 0, floods: 0, arpRequests: 0, icmpErrors: 0 };
    this._stp = null;
    this._control = null;
    this._fhrp = null;
    this.fhrpTakeovers = [];
    this._fhrpFlushed = false;
  }

  // ---------------------------------------------------------------- control plane (lazy, cached per Network)

  get stp() {
    return (this._stp ||= computeStp(this.topo));
  }

  get control() {
    return (this._control ||= computeRouting(this.topo, this.stp));
  }

  // First-hop redundancy state; remembers the active router per group in the runtime so "no preempt" and takeovers are real.
  get fhrp() {
    if (!this._fhrp) {
      const prev = this.rt.fhrpActive || {};
      this._fhrp = computeFhrp(this.topo, this.stp, prev);
      this.fhrpTakeovers = Object.entries(this._fhrp.active)
        .filter(([k, v]) => prev[k] && prev[k] !== v)
        .map(([, v]) => v);
      this.rt.fhrpActive = { ...prev, ...this._fhrp.active };
    }
    return this._fhrp;
  }

  fhrpRole(dev, ifc) {
    return ifc.fhrp ? this.fhrp.roles.get(`${dev.id}|${ifc.name}`) || null : null;
  }

  rib(devId) {
    return this.control.ribs.get(devId);
  }

  invalidate() {
    this._stp = null;
    this._control = null;
    this._fhrp = null;
    this.idx = linkIndex(this.topo);
  }

  dev(id) {
    const d = this.topo.devices[id];
    if (!d) throw nerr(`Unknown device "${id}"`, { devices: Object.keys(this.topo.devices) }, 404);
    return d;
  }

  // ---------------------------------------------------------------- time and trace

  schedule(delayMs, fn, label = "") {
    this.queue.push(this.now + Math.max(0, delayMs), fn, label);
  }

  // A router that has just taken over a virtual gateway announces the virtual MAC so switches and hosts relearn it at once.
  flushFhrp() {
    if (this._fhrpFlushed) return;
    this._fhrpFlushed = true;
    void this.fhrp;
    for (const k of this.fhrpTakeovers) {
      const [devId, ifn] = k.split("|");
      const d = this.topo.devices[devId];
      const i = d.interfaces[ifn];
      const role = this.fhrp.roles.get(k);
      this.log(
        devId,
        ifn,
        "fhrp",
        `${devId} is now active for virtual IP ${n2ip(role.vip)}: gratuitous ARP for ${role.vmac}`,
      );
      this.schedule(
        0,
        () =>
          this.emitFrame(
            d,
            i,
            mkFrame({
              src: role.vmac,
              dst: BROADCAST_MAC,
              payload: arpReply(role.vmac, n2ip(role.vip), BROADCAST_MAC, n2ip(role.vip)),
            }),
          ),
        "fhrp-garp",
      );
    }
  }

  run({ untilMs = Infinity } = {}) {
    this.flushFhrp();
    while (this.queue.size) {
      const e = this.queue.pop();
      if (e.t > untilMs) {
        this.queue.push(e.t, e.fn, e.label);
        this.now = untilMs;
        break;
      }
      this.now = Math.max(this.now, e.t);
      if (++this.eventCount > this.opts.maxEvents) {
        this.aborted = {
          reason: "event-budget",
          message: `Stopped after ${this.opts.maxEvents} events. A frame is probably circulating forever (a layer 2 loop with spanning tree off is a broadcast storm).`,
        };
        this.log(null, null, "abort", this.aborted.message);
        this.queue = new EventQueue();
        break;
      }
      e.fn();
    }
    this.rt.clock = Math.max(this.rt.clock || 0, this.now);
    return this;
  }

  log(dev, ifc, kind, msg, extra = {}) {
    if (this.trace.length >= this.opts.traceLimit) {
      this.traceDropped++;
      return;
    }
    this.trace.push({ t: round(this.now, 3), dev, ifc, kind, msg, ...extra });
  }

  count(devId, ifc, field, n = 1) {
    const c = ((this.rt.counters[devId] ||= {})[ifc] ||= {
      rxPackets: 0,
      txPackets: 0,
      rxBytes: 0,
      txBytes: 0,
      drops: 0,
      errors: 0,
      broadcasts: 0,
    });
    c[field] += n;
  }

  capture(devId, ifc, dir, frame) {
    if (!this.captureAll && !this.captureSet.has(`${devId}|${ifc}`) && !this.captureSet.has(devId))
      return;
    const key = `${devId}|${ifc}`;
    const arr = this.captures.get(key) || [];
    if (arr.length >= this.opts.captureLimit) return;
    arr.push({ t: this.now, dir, frame: structuredClone(frame) });
    this.captures.set(key, arr);
  }

  ephemeral(devId) {
    const n = (this.ephemeralPorts.get(devId) ?? 49151) + 1;
    this.ephemeralPorts.set(devId, n > 65000 ? 49152 : n);
    return this.ephemeralPorts.get(devId);
  }

  // ---------------------------------------------------------------- listeners (operations wait for replies through these)

  listen(devId, pred, cb, { once = false } = {}) {
    const l = { devId, pred, cb, once, live: true };
    this.listeners.push(l);
    return () => {
      l.live = false;
      this.listeners = this.listeners.filter((x) => x !== l);
    };
  }

  notify(devId, pkt, ctx) {
    let handled = false;
    for (const l of [...this.listeners]) {
      if (!l.live || l.devId !== devId) continue;
      let m = false;
      try {
        m = l.pred(pkt, ctx);
      } catch {
        m = false;
      }
      if (!m) continue;
      handled = true;
      if (l.once) {
        l.live = false;
        this.listeners = this.listeners.filter((x) => x !== l);
      }
      l.cb(pkt, ctx);
    }
    return handled;
  }

  // ---------------------------------------------------------------- physical transmit and receive

  txPhysical(dev, ifcName, frame) {
    const port = dev.interfaces[ifcName];
    const st = ifaceStatus(this.topo, dev, port, this.idx);
    if (st.line !== "up") {
      this.log(
        dev.id,
        ifcName,
        "drop",
        `cannot transmit on ${ifcName}: interface ${st.admin === "up" ? "has no live link" : st.admin}`,
      );
      this.count(dev.id, ifcName, "drops");
      this.stats.framesDropped++;
      return false;
    }
    const hit = this.idx.get(`${dev.id}|${ifcName}`);
    const link = hit.link;
    this.capture(dev.id, ifcName, "tx", frame);
    this.count(dev.id, ifcName, "txPackets");
    const len = frameLength(frame);
    this.count(dev.id, ifcName, "txBytes", len);
    this.stats.framesSent++;
    if (link.lossPct > 0 && this.rng() * 100 < link.lossPct) {
      this.log(
        dev.id,
        ifcName,
        "drop",
        `frame lost on link ${link.id} (${link.lossPct}% loss): ${describeFrame(frame)}`,
      );
      this.stats.framesDropped++;
      return false;
    }
    const delay = link.delayMs + (len * 8) / (link.bandwidthMbps * 1000);
    const copy = structuredClone(frame);
    this.log(dev.id, ifcName, "tx", describeFrame(frame), {
      proto: protocolOf(frame),
      vlan: frame.vlan,
      linkDelayMs: round(delay, 3),
    });
    this.queue.push(this.now + delay, () => this.receive(hit.peer.dev, hit.peer.ifc, copy), "rx");
    return true;
  }

  receive(devId, ifcName, frame) {
    const dev = this.topo.devices[devId];
    const port = dev?.interfaces[ifcName];
    if (!dev || !port) return;
    if (port.shutdown || port.errDisabled) return;
    this.capture(devId, ifcName, "rx", frame);
    this.count(devId, ifcName, "rxPackets");
    this.count(devId, ifcName, "rxBytes", frameLength(frame));
    if (frame.dst === BROADCAST_MAC) this.count(devId, ifcName, "broadcasts");
    if (isSwitch(dev) && port.mode !== "routed") return this.switchReceive(dev, port, frame);
    return this.l3Receive(dev, port, frame);
  }

  // ---------------------------------------------------------------- layer 2: switching

  macTable(sw) {
    return (this.rt.mac[sw.id] ||= {});
  }

  macLookup(sw, vlan, mac) {
    const st = sw.macStatic.find((e) => e.mac === mac && e.vlan === vlan);
    if (st) return { ifc: st.ifc, static: true };
    const e = this.macTable(sw)[`${vlan}`]?.[mac];
    if (!e) return null;
    if (this.now - e.at > MAC_AGING_MS) {
      delete this.macTable(sw)[`${vlan}`][mac];
      return null;
    }
    return e;
  }

  macLearn(sw, vlan, mac, ifc) {
    const t = (this.macTable(sw)[`${vlan}`] ||= {});
    const cur = t[mac];
    if (cur && cur.ifc !== ifc)
      this.log(sw.id, ifc, "learn", `MAC ${mac} moved from ${cur.ifc} to ${ifc} in VLAN ${vlan}`, {
        flap: true,
      });
    else if (!cur) this.log(sw.id, ifc, "learn", `learned ${mac} on ${ifc} (VLAN ${vlan})`);
    t[mac] = { ifc, at: this.now };
  }

  portSecurityViolation(sw, port, frame) {
    const ps = port.portSecurity;
    if (!ps.enabled || port.mode !== "access") return false;
    if (ps.macs.includes(frame.src)) return false;
    if (ps.macs.length < ps.max) {
      ps.macs.push(frame.src);
      this.dirty = true;
      this.log(
        sw.id,
        port.name,
        "learn",
        `port security: secure MAC ${frame.src} added on ${port.name} (${ps.macs.length}/${ps.max})`,
      );
      return false;
    }
    const msg = `port security violation on ${port.name}: ${frame.src} is not one of the ${ps.macs.length} secure address(es) (${ps.violation})`;
    this.log(sw.id, port.name, "security", msg, { violation: true });
    this.count(sw.id, port.name, "errors");
    if (ps.violation === "shutdown") {
      port.errDisabled = true;
      this.dirty = true;
      this.invalidate();
      this.log(sw.id, port.name, "security", `${port.name} is now err-disabled`);
    }
    return true;
  }

  vlanOnIngress(sw, port, frame) {
    if (port.mode === "access") {
      if (frame.vlan !== null)
        return { drop: `tagged frame (VLAN ${frame.vlan}) received on access port ${port.name}` };
      return { vlan: port.accessVlan };
    }
    if (port.mode === "trunk") {
      const v = frame.vlan === null ? port.nativeVlan : frame.vlan;
      if (!portCarriesVlan(port, v))
        return { drop: `VLAN ${v} is not allowed on trunk ${port.name}` };
      return { vlan: v };
    }
    return { drop: `${port.name} is not a switch port` };
  }

  snoopOk(sw, port, vlan, frame) {
    const sec = sw.security;
    if (!sec) return true;
    const pl = frame.payload;
    const snoopOn = sec.snoopingVlans.includes(vlan);
    const daiOn = sec.dai.includes(vlan);
    if (
      snoopOn &&
      pl.kind === "ip" &&
      pl.payload.kind === "udp" &&
      pl.payload.data?.kind === "dhcp" &&
      !port.trust
    ) {
      const m = pl.payload.data;
      if (m.op === 2) {
        this.log(
          sw.id,
          port.name,
          "security",
          `DHCP snooping: server message (${describeL4(pl.payload)}) from untrusted port ${port.name} dropped`,
          { violation: true },
        );
        return false;
      }
    }
    if (daiOn && pl.kind === "arp" && !port.trust) {
      const bound =
        sec.bindings.find((b) => b.ip === pl.spa && b.mac === pl.sha && b.vlan === vlan) ||
        (this.rt.snooping[sw.id] || []).find(
          (b) => b.ip === pl.spa && b.mac === pl.sha && b.vlan === vlan,
        );
      if (!bound) {
        this.log(
          sw.id,
          port.name,
          "security",
          `dynamic ARP inspection: ${pl.spa} is-at ${pl.sha} on untrusted ${port.name} does not match any DHCP-snooping binding: dropped`,
          { violation: true },
        );
        return false;
      }
    }
    return true;
  }

  snoopLearn(sw, vlan, port, frame) {
    const sec = sw.security;
    if (!sec || !sec.snoopingVlans.includes(vlan)) return;
    const pl = frame.payload;
    if (
      pl.kind === "ip" &&
      pl.payload.kind === "udp" &&
      pl.payload.data?.kind === "dhcp" &&
      pl.payload.data.msgType === DHCP_TYPES.ack &&
      port.trust !== undefined
    ) {
      const m = pl.payload.data;
      const list = (this.rt.snooping[sw.id] ||= []);
      list.push({
        mac: m.chaddr,
        ip: m.yiaddr,
        vlan,
        expires: this.now + (m.options?.lease ?? 3600) * 1000,
      });
      this.log(
        sw.id,
        port.name,
        "learn",
        `DHCP snooping binding ${m.chaddr} = ${m.yiaddr} (VLAN ${vlan})`,
      );
    }
  }

  switchReceive(sw, port, frame) {
    const v = this.vlanOnIngress(sw, port, frame);
    if (v.drop) {
      this.log(sw.id, port.name, "drop", v.drop);
      this.count(sw.id, port.name, "drops");
      this.stats.framesDropped++;
      return;
    }
    const vlan = v.vlan;
    if (!sw.vlans[vlan]) {
      this.log(sw.id, port.name, "drop", `VLAN ${vlan} does not exist on ${sw.id}: frame dropped`);
      this.count(sw.id, port.name, "drops");
      this.stats.framesDropped++;
      return;
    }
    const st = stpState(this.stp, sw.id, port.name, vlan);
    if (st === "blocking") {
      this.log(
        sw.id,
        port.name,
        "drop",
        `${port.name} is blocking in VLAN ${vlan} (spanning tree): frame dropped`,
      );
      this.count(sw.id, port.name, "drops");
      return;
    }
    if (this.portSecurityViolation(sw, port, frame)) {
      this.stats.framesDropped++;
      return;
    }
    if (!this.snoopOk(sw, port, vlan, frame)) {
      this.count(sw.id, port.name, "drops");
      this.stats.framesDropped++;
      return;
    }
    this.snoopLearn(sw, vlan, port, frame);
    if (frame.src !== BROADCAST_MAC && !isMulticastMac(frame.src))
      this.macLearn(sw, vlan, frame.src, port.name);
    this.switchForward(sw, vlan, frame, port.name);
  }

  // Forward a frame inside one VLAN of one switch. `inPort` is null for frames from the switch's own SVI.
  switchForward(sw, vlan, frame, inPort) {
    const sviName = `Vlan${vlan}`;
    const svi = sw.interfaces[sviName];
    const sviUp = svi && ifaceUp(this.topo, sw, svi, this.idx);
    const toSvi =
      sviUp &&
      inPort !== null &&
      (frame.dst === svi.mac || frame.dst === BROADCAST_MAC || isMulticastMac(frame.dst));
    const known =
      frame.dst !== BROADCAST_MAC && !isMulticastMac(frame.dst)
        ? this.macLookup(sw, vlan, frame.dst)
        : null;

    if (sviUp && frame.dst === svi.mac && inPort !== null) {
      this.schedule(
        0,
        () => this.l3Receive(sw, svi, { ...structuredClone(frame), vlan: null }),
        "svi-rx",
      );
      return;
    }
    if (toSvi)
      this.schedule(
        0,
        () => this.l3Receive(sw, svi, { ...structuredClone(frame), vlan: null }),
        "svi-rx",
      );

    const egress = (name) => {
      const p = sw.interfaces[name];
      const out = structuredClone(frame);
      out.vlan = p.mode === "trunk" && vlan !== p.nativeVlan ? vlan : null;
      this.txPhysical(sw, name, out);
    };

    if (known) {
      if (known.ifc === inPort) {
        this.log(
          sw.id,
          inPort,
          "drop",
          `destination ${frame.dst} is on the ingress port: filtered`,
        );
        return;
      }
      const p = sw.interfaces[known.ifc];
      if (
        !p ||
        !portCarriesVlan(p, vlan) ||
        stpState(this.stp, sw.id, known.ifc, vlan) === "blocking"
      ) {
        this.log(sw.id, known.ifc, "drop", `egress ${known.ifc} cannot forward VLAN ${vlan}`);
        return;
      }
      this.log(sw.id, known.ifc, "forward", `unicast ${frame.dst} -> ${known.ifc} (VLAN ${vlan})`);
      egress(known.ifc);
      return;
    }
    // broadcast, multicast or unknown unicast: flood within the VLAN
    this.stats.floods++;
    const targets = [];
    for (const p of Object.values(sw.interfaces)) {
      if (/^(Vlan|Loopback)/.test(p.name) || (p.mode === "routed" && p.ip === null)) continue;
      if (p.name === inPort || !portCarriesVlan(p, vlan)) continue;
      if (!ifaceUp(this.topo, sw, p, this.idx)) continue;
      if (stpState(this.stp, sw.id, p.name, vlan) === "blocking") continue;
      targets.push(p.name);
    }
    this.log(
      sw.id,
      inPort,
      "forward",
      `${frame.dst === BROADCAST_MAC ? "broadcast" : isMulticastMac(frame.dst) ? "multicast" : `unknown unicast ${frame.dst}`}: flooding VLAN ${vlan} out of ${targets.length} port(s)${targets.length ? ` (${targets.join(", ")})` : ""}`,
    );
    for (const t of targets) egress(t);
  }

  // ---------------------------------------------------------------- layer 3: interface selection and ARP

  logicalInterface(dev, port, frame) {
    if (/^Vlan/.test(port.name)) return port;
    if (frame.vlan !== null && frame.vlan !== undefined) {
      const sub = Object.values(dev.interfaces).find(
        (i) => i.name.startsWith(`${port.name}.`) && i.encap === frame.vlan,
      );
      return sub || null;
    }
    return port;
  }

  arpCache(devId) {
    return (this.rt.arp[devId] ||= {});
  }

  arpLookup(devId, ip) {
    const e = this.arpCache(devId)[ip];
    if (!e) return null;
    if (this.now - e.at > ARP_TTL_MS) {
      delete this.arpCache(devId)[ip];
      return null;
    }
    return e;
  }

  arpLearn(dev, ifc, ip, mac) {
    const c = this.arpCache(dev.id);
    const old = c[ip];
    c[ip] = { mac, ifc: ifc.name, at: this.now };
    if (!old) this.log(dev.id, ifc.name, "arp", `ARP cache: ${n2ip(ip)} is-at ${mac}`);
    else if (old.mac !== mac)
      this.log(
        dev.id,
        ifc.name,
        "arp",
        `ARP cache CHANGED: ${n2ip(ip)} was ${old.mac}, now ${mac}`,
        { changed: true },
      );
  }

  l3Receive(dev, port, frame) {
    const ifc = this.logicalInterface(dev, port, frame);
    if (!ifc) {
      this.log(
        dev.id,
        port.name,
        "drop",
        `no sub-interface for VLAN ${frame.vlan} on ${port.name}`,
      );
      this.count(dev.id, port.name, "drops");
      return;
    }
    const role = this.fhrpRole(dev, ifc);
    const toVirtual = !!role && role.role === "active" && frame.dst === role.vmac;
    if (
      frame.dst !== ifc.mac &&
      !toVirtual &&
      frame.dst !== BROADCAST_MAC &&
      !isMulticastMac(frame.dst)
    ) {
      this.log(
        dev.id,
        ifc.name,
        "drop",
        `frame for ${frame.dst} is not addressed to ${ifc.name} (${ifc.mac})${role && frame.dst === role.vmac ? ": this router is not the active gateway" : ""}`,
      );
      return;
    }
    const pl = frame.payload;
    if (pl.kind === "arp") return this.handleArp(dev, ifc, frame);
    if (pl.kind === "ip") {
      if (ifc.ip === null && !this.hasDhcpClientPending(dev)) {
        this.log(dev.id, ifc.name, "drop", `${ifc.name} has no IP address: packet ignored`);
        return;
      }
      return this.handleIp(dev, ifc, frame, pl);
    }
    return undefined;
  }

  hasDhcpClientPending(dev) {
    return isHost(dev) && this.listeners.some((l) => l.devId === dev.id && l.dhcp);
  }

  handleArp(dev, ifc, frame) {
    const a = frame.payload;
    if (ifc.ip === null) return;
    const spa = ip2n(a.spa);
    const tpa = ip2n(a.tpa);
    if (spa === ifc.ip && a.sha !== ifc.mac && spa !== 0) {
      this.log(
        dev.id,
        ifc.name,
        "conflict",
        `duplicate IP address ${a.spa}: also claimed by ${a.sha}`,
        { duplicate: true },
      );
      dev.dupIp = { ip: a.spa, mac: a.sha };
    }
    const gratuitous = spa === tpa;
    const known = this.arpCache(dev.id)[spa];
    if (tpa === ifc.ip || known || (gratuitous && known)) {
      if (spa !== 0 && (tpa === ifc.ip || known)) this.arpLearn(dev, ifc, spa, a.sha);
    }
    const vrole = this.fhrpRole(dev, ifc);
    if (a.op === 1 && vrole && vrole.role === "active" && tpa === vrole.vip) {
      this.log(
        dev.id,
        ifc.name,
        "arp",
        `ARP request for virtual IP ${a.tpa}: replying ${vrole.vmac} (active gateway)`,
      );
      this.emitFrame(
        dev,
        ifc,
        mkFrame({
          src: vrole.vmac,
          dst: a.sha,
          payload: arpReply(vrole.vmac, a.tpa, a.sha, a.spa),
        }),
      );
      return;
    }
    if (a.op === 1 && (tpa === ifc.ip || this.proxyArp(dev, ifc, tpa))) {
      this.log(dev.id, ifc.name, "arp", `ARP request for ${a.tpa}: replying ${ifc.mac}`);
      const reply = mkFrame({
        src: ifc.mac,
        dst: a.sha,
        payload: arpReply(ifc.mac, n2ip(ifc.ip), a.sha, a.spa),
      });
      this.emitFrame(dev, ifc, reply);
    } else if (a.op === 2 && tpa === ifc.ip) {
      this.resolvePending(dev, spa, ifc);
    }
  }

  proxyArp(dev, ifc, target) {
    if (!ifc.proxyArp || !participatesInRouting(dev)) return false;
    const r = this.rib(dev.id).lookup(target);
    return !!r && r.code !== "C" && r.code !== "L" && !r.hops.some((h) => h.ifc === ifc.name);
  }

  // Put a frame on the wire from a logical interface (handles sub-interface tagging and SVIs).
  emitFrame(dev, ifc, frame) {
    if (/^Vlan/.test(ifc.name)) {
      const vlan = Number(ifc.name.slice(4));
      this.macLearn(dev, vlan, frame.src, "CPU");
      this.switchForward(dev, vlan, { ...frame, vlan: null }, null);
      return;
    }
    const phys = ifc.name.includes(".") ? dev.interfaces[ifc.name.split(".")[0]] : ifc;
    const out = { ...frame, vlan: ifc.encap ?? null };
    // a switch's routed port is a plain physical port
    this.txPhysical(dev, phys.name, out);
  }

  // Resolve the next hop's MAC (ARP) and send. `origin` describes who to tell when resolution fails.
  resolveAndSend(dev, ifc, nextHop, pkt, origin = null) {
    const hit = this.arpLookup(dev.id, nextHop);
    if (hit && hit.ifc === ifc.name) {
      this.sendIpFrame(dev, ifc, hit.mac, pkt);
      return;
    }
    const key = `${dev.id}|${ifc.name}|${nextHop}`;
    let p = this.pendingArp.get(key);
    if (p) {
      p.queue.push({ pkt, origin });
      return;
    }
    p = { queue: [{ pkt, origin }], tries: 0 };
    this.pendingArp.set(key, p);
    const attempt = () => {
      if (!this.pendingArp.has(key)) return;
      if (p.tries >= ARP_TRIES) {
        this.pendingArp.delete(key);
        this.log(
          dev.id,
          ifc.name,
          "drop",
          `ARP failed for ${n2ip(nextHop)} on ${ifc.name} after ${ARP_TRIES} tries: host unreachable`,
          { arpFailed: true },
        );
        for (const q of p.queue)
          if (q.origin)
            this.icmpUnreachable(dev, q.origin.ingress, q.origin.pkt, ICMP_UNREACH.host);
        return;
      }
      p.tries++;
      this.stats.arpRequests++;
      this.log(dev.id, ifc.name, "arp", `who-has ${n2ip(nextHop)}? (try ${p.tries})`);
      const req = mkFrame({
        src: ifc.mac,
        dst: BROADCAST_MAC,
        payload: arpRequest(ifc.mac, n2ip(ifc.ip), n2ip(nextHop)),
      });
      this.emitFrame(dev, ifc, req);
      this.schedule(ARP_RETRY_MS, attempt, "arp-retry");
    };
    attempt();
  }

  resolvePending(dev, ip, ifc) {
    const key = `${dev.id}|${ifc.name}|${ip}`;
    const p = this.pendingArp.get(key);
    if (!p) return;
    this.pendingArp.delete(key);
    const mac = this.arpCache(dev.id)[ip]?.mac;
    if (!mac) return;
    for (const q of p.queue) this.sendIpFrame(dev, ifc, mac, q.pkt);
  }

  sendIpFrame(dev, ifc, dstMac, pkt) {
    const mtu = ifc.mtu || 1500;
    const total = encodeIp(pkt).length;
    if (total > mtu) {
      if (pkt.df) {
        this.log(
          dev.id,
          ifc.name,
          "drop",
          `packet of ${total} bytes exceeds MTU ${mtu} and DF is set`,
        );
        return false;
      }
      const frags = this.fragment(pkt, mtu);
      this.log(
        dev.id,
        ifc.name,
        "frag",
        `fragmenting ${total}-byte packet into ${frags.length} fragments for MTU ${mtu}`,
      );
      for (const f of frags)
        this.emitFrame(dev, ifc, mkFrame({ src: ifc.mac, dst: dstMac, payload: f }));
      return true;
    }
    this.emitFrame(dev, ifc, mkFrame({ src: ifc.mac, dst: dstMac, payload: pkt }));
    return true;
  }

  fragment(pkt, mtu) {
    const whole = encodeIp(pkt);
    const data = whole.length - 20;
    const per = Math.floor((mtu - 20) / 8) * 8;
    const out = [];
    for (let off = 0; off < data; off += per) {
      const len = Math.min(per, data - off);
      const last = off + len >= data;
      out.push({
        ...pkt,
        mf: !last,
        fragOffset: (pkt.fragOffset || 0) + off,
        payload: {
          kind: "raw",
          size: len,
          whole: off === 0 ? pkt.payload : undefined,
          totalData: data,
        },
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- layer 3: IP input

  localAddress(dev, ip) {
    for (const i of Object.values(dev.interfaces))
      if (i.ip === ip && ifaceUp(this.topo, dev, i, this.idx)) return i;
    for (const i of Object.values(dev.interfaces)) {
      if (!i.fhrp || i.fhrp.vip !== ip || !ifaceUp(this.topo, dev, i, this.idx)) continue;
      if (this.fhrpRole(dev, i)?.role === "active") return i;
    }
    return null;
  }

  isBroadcastFor(dev, ifc, ip) {
    if (ip === 0xffffffff) return true;
    if (ifc.ip !== null && ifc.len !== null && ifc.len < 31 && ip === broadcastOf(ifc.ip, ifc.len))
      return true;
    return false;
  }

  handleIp(dev, ifc, frame, pkt) {
    // Return traffic for a NAT/PAT translation is addressed to the router's own outside address: undo the translation first.
    if (
      ifc.natRole === "outside" &&
      dev.nat.rules.length &&
      frame.dst === ifc.mac &&
      this.canForward(dev)
    ) {
      const probe = structuredClone(pkt);
      const nat = natInbound(dev, this.rt, probe, { now: this.now });
      if (nat.translated) {
        this.log(dev.id, ifc.name, "nat", `NAT inbound: ${nat.note}`);
        return this.forward(dev, ifc, probe, { natDone: true });
      }
    }
    const dst = ip2n(pkt.dst);
    const mine = this.localAddress(dev, dst);
    const bcast = this.isBroadcastFor(dev, ifc, dst);
    const multicast = dst >>> 28 === 0xe;
    if (pkt.fragOffset || pkt.mf) {
      if (mine || bcast) return this.reassemble(dev, ifc, frame, pkt);
    }
    if (mine || bcast || multicast)
      return this.deliverLocal(dev, ifc, frame, pkt, { bcast: bcast || multicast, mine });
    if (!this.canForward(dev)) {
      this.log(
        dev.id,
        ifc.name,
        "drop",
        `${dev.id} is not a router: packet for ${pkt.dst} ignored`,
      );
      return undefined;
    }
    const vr = this.fhrpRole(dev, ifc);
    if (frame.dst !== ifc.mac && !(vr && vr.role === "active" && frame.dst === vr.vmac)) {
      this.log(dev.id, ifc.name, "drop", "routed packet was not unicast to this router");
      return undefined;
    }
    return this.forward(dev, ifc, pkt);
  }

  canForward(dev) {
    return participatesInRouting(dev);
  }

  reassemble(dev, ifc, frame, pkt) {
    const key = `${dev.id}|${pkt.src}|${pkt.dst}|${pkt.id}|${pkt.proto}`;
    const st = this.reassembly.get(key) || { got: [], total: null, whole: null };
    st.got.push({ off: pkt.fragOffset || 0, len: pkt.payload.size });
    if (pkt.payload.whole) st.whole = pkt.payload.whole;
    if (!pkt.mf) st.total = (pkt.fragOffset || 0) + pkt.payload.size;
    this.reassembly.set(key, st);
    this.log(
      dev.id,
      ifc.name,
      "frag",
      `fragment offset ${pkt.fragOffset || 0} len ${pkt.payload.size}${pkt.mf ? " (more fragments)" : " (last)"}`,
    );
    if (st.total === null) return undefined;
    const covered = st.got.sort((a, b) => a.off - b.off);
    let pos = 0;
    for (const g of covered) {
      if (g.off > pos) return undefined;
      pos = Math.max(pos, g.off + g.len);
    }
    if (pos < st.total || !st.whole) return undefined;
    this.reassembly.delete(key);
    this.log(
      dev.id,
      ifc.name,
      "frag",
      `reassembled ${st.total}-byte payload from ${covered.length} fragments`,
    );
    const whole = { ...pkt, mf: false, fragOffset: 0, payload: st.whole };
    return this.deliverLocal(dev, ifc, frame, whole, { bcast: false, mine: true });
  }

  // ---------------------------------------------------------------- layer 3: forwarding (routers, firewalls, L3 switches)

  aclCount(devId, acl, index) {
    const m = ((this.rt.aclHits[devId] ||= {})[acl] ||= {});
    m[index] = (m[index] || 0) + 1;
  }

  checkAcl(dev, ifc, direction, pkt) {
    const name = direction === "in" ? ifc.aclIn : ifc.aclOut;
    if (!name) {
      // a stateful firewall remembers every flow it lets in, so replies are permitted even where an ACL guards the way back
      if (dev.stateful && direction === "in") {
        const f0 = flowOf(pkt);
        if (f0.proto !== 6 || (f0.tcpFlags && f0.tcpFlags.syn))
          sessionCreate(this.rt, dev.id, f0, this.now);
      }
      return { ok: true };
    }
    const acl = dev.acls[name];
    if (!acl) return { ok: true, note: `ACL ${name} is not defined: traffic permitted` };
    const f = flowOf(pkt);
    if (dev.stateful && direction === "in") {
      const s = sessionMatch(this.rt, dev.id, f, this.now);
      if (s)
        return {
          ok: true,
          note: `stateful firewall: matches an established session (${n2ip(s.src)} -> ${n2ip(s.dst)})`,
          session: true,
        };
    }
    const r = evaluateAcl(acl, f);
    if (r.index >= 0) this.aclCount(dev.id, name, r.index);
    if (r.action === "permit") {
      if (dev.stateful && direction === "in" && (f.proto !== 6 || (f.tcpFlags && f.tcpFlags.syn)))
        sessionCreate(this.rt, dev.id, f, this.now);
      return { ok: true, note: `ACL ${name} ${direction}: permit (${r.rule})` };
    }
    return {
      ok: false,
      why: `ACL ${name} ${direction} on ${ifc.name}: deny (${r.rule})`,
      rule: r.rule,
    };
  }

  chooseHop(route, pkt) {
    const hops = route.hops;
    if (hops.length === 1) return hops[0];
    return hops[flowHash(pkt) % hops.length];
  }

  icmpUnreachable(dev, ingress, orig, code) {
    this.sendIcmpError(dev, ingress, orig, ICMP.unreachable, code);
  }

  sendIcmpError(dev, ingress, orig, type, code, extra = {}) {
    const l4 = orig.payload;
    if (l4.kind === "icmp" && (l4.type === ICMP.unreachable || l4.type === ICMP.timeExceeded))
      return; // never answer an error with an error
    if (orig.fragOffset) return;
    const dst = ip2n(orig.src);
    if (dst === 0 || dst === 0xffffffff) return;
    const srcIfc =
      ingress && ingress.ip !== null
        ? ingress
        : Object.values(dev.interfaces).find(
            (i) => i.ip !== null && ifaceUp(this.topo, dev, i, this.idx),
          );
    if (!srcIfc) return;
    this.stats.icmpErrors++;
    const err = icmpError({ type, code, orig });
    if (extra.nextHopMtu) err.nextHopMtu = extra.nextHopMtu;
    const p = ipPacket({ src: n2ip(srcIfc.ip), dst: orig.src, proto: 1, ttl: 255, payload: err });
    this.log(dev.id, srcIfc.name, "icmp", `sending ${describeL4(err)} to ${orig.src}`);
    this.originate(dev, p);
  }

  forward(dev, ingress, pkt0, { natDone = false } = {}) {
    const pkt = structuredClone(pkt0);
    const note = (msg, extra) => this.log(dev.id, ingress.name, "forward", msg, extra);
    // 1. inbound ACL
    const a = this.checkAcl(dev, ingress, "in", pkt);
    if (!a.ok) {
      this.log(dev.id, ingress.name, "acl", a.why, { denied: true });
      this.count(dev.id, ingress.name, "drops");
      this.icmpUnreachable(dev, ingress, pkt0, ICMP_UNREACH.adminProhibited);
      return;
    }
    if (a.note) note(a.note);

    // 2. NAT for traffic arriving from the outside
    if (ingress.natRole === "outside" && dev.nat.rules.length && !natDone) {
      const nat = natInbound(dev, this.rt, pkt, { now: this.now });
      if (nat.translated) this.log(dev.id, ingress.name, "nat", `NAT inbound: ${nat.note}`);
    }

    // 3. routing decision
    const dst = ip2n(pkt.dst);
    const rib = this.rib(dev.id);
    const route = rib.lookup(dst);
    if (!route || route.code === "L") {
      if (route && route.code === "L")
        return this.deliverLocal(dev, ingress, null, pkt, { bcast: false, mine: true });
      this.log(dev.id, ingress.name, "drop", `no route to ${pkt.dst}: network unreachable`, {
        noRoute: true,
      });
      this.count(dev.id, ingress.name, "drops");
      this.icmpUnreachable(dev, ingress, pkt0, ICMP_UNREACH.net);
      return;
    }
    const hop = this.chooseHop(route, pkt);
    const egress = dev.interfaces[hop.ifc];
    if (!egress || !ifaceUp(this.topo, dev, egress, this.idx)) {
      this.log(
        dev.id,
        ingress.name,
        "drop",
        `route to ${pkt.dst} points out of ${hop.ifc}, which is down`,
      );
      this.icmpUnreachable(dev, ingress, pkt0, ICMP_UNREACH.net);
      return;
    }
    note(
      `route ${route.code} ${n2ip(route.net)}/${route.len} -> ${hop.ip !== null && hop.ip !== undefined ? `via ${n2ip(hop.ip)} ` : ""}out ${hop.ifc}${route.hops.length > 1 ? ` (ECMP: ${route.hops.length} equal paths)` : ""}`,
    );

    // 4. TTL
    if (pkt.ttl <= 1) {
      this.log(
        dev.id,
        ingress.name,
        "drop",
        `TTL expired in transit for ${pkt.src} -> ${pkt.dst}`,
        { ttlExpired: true },
      );
      this.count(dev.id, ingress.name, "drops");
      this.sendIcmpError(dev, ingress, pkt0, ICMP.timeExceeded, 0);
      return;
    }
    pkt.ttl--;

    // 5. NAT for traffic leaving the inside
    if (ingress.natRole === "inside" && egress.natRole === "outside" && dev.nat.rules.length) {
      const nat = natOutbound(dev, this.rt, pkt, { egressIp: egress.ip, now: this.now });
      if (nat.translated)
        this.log(dev.id, egress.name, "nat", `NAT outbound: ${nat.note} (${nat.entry.rule})`);
      else this.log(dev.id, egress.name, "nat", `not translated: ${nat.reason}`);
    }

    // 6. outbound ACL
    const o = this.checkAcl(dev, egress, "out", pkt);
    if (!o.ok) {
      this.log(dev.id, egress.name, "acl", o.why, { denied: true });
      this.count(dev.id, egress.name, "drops");
      this.icmpUnreachable(dev, ingress, pkt0, ICMP_UNREACH.adminProhibited);
      return;
    }

    // 7. MTU
    const size = encodeIp(pkt).length;
    if (size > (egress.mtu || 1500) && pkt.df) {
      this.log(
        dev.id,
        egress.name,
        "drop",
        `${size}-byte packet exceeds MTU ${egress.mtu} on ${egress.name} and DF is set`,
        { mtuExceeded: true },
      );
      this.sendIcmpError(dev, ingress, pkt0, ICMP.unreachable, ICMP_UNREACH.fragNeeded, {
        nextHopMtu: egress.mtu,
      });
      return;
    }

    // 8. next-hop resolution and transmit
    const nextHop = hop.ip !== null && hop.ip !== undefined ? hop.ip : dst;
    this.count(dev.id, egress.name, "txPackets", 0);
    if (
      egress.ip !== null &&
      egress.len !== null &&
      egress.len < 31 &&
      dst === broadcastOf(egress.ip, egress.len)
    ) {
      this.sendIpFrame(dev, egress, BROADCAST_MAC, pkt);
      return;
    }
    this.resolveAndSend(dev, egress, nextHop, pkt, { ingress, pkt: pkt0 });
  }

  // ---------------------------------------------------------------- originating packets (host or router generated)

  // Send an IP packet created by `dev` itself. Returns {ok, reason}.
  originate(dev, pkt, { viaIfc = null, nextHop = null } = {}) {
    const dst = ip2n(pkt.dst);
    const rib = this.rib(dev.id);
    if (this.localAddress(dev, dst)) {
      const ifc = this.localAddress(dev, dst);
      this.log(dev.id, ifc.name, "local", `loopback delivery of ${describeL4(pkt.payload)}`);
      this.schedule(
        0.01,
        () => this.deliverLocal(dev, ifc, null, structuredClone(pkt), { bcast: false, mine: true }),
        "loopback",
      );
      return { ok: true };
    }
    let egress = viaIfc ? dev.interfaces[viaIfc] : null;
    let hop = null;
    if (!egress) {
      if (dst === 0xffffffff) {
        egress = Object.values(dev.interfaces).find(
          (i) => i.ip !== null && ifaceUp(this.topo, dev, i, this.idx),
        );
      } else {
        const route = rib.lookup(dst);
        if (!route) {
          this.log(dev.id, null, "drop", `no route to ${pkt.dst}: network is unreachable`, {
            noRoute: true,
          });
          return { ok: false, reason: "Network is unreachable" };
        }
        hop = this.chooseHop(route, pkt);
        egress = dev.interfaces[hop.ifc];
      }
    }
    if (!egress || !ifaceUp(this.topo, dev, egress, this.idx)) {
      this.log(
        dev.id,
        egress?.name ?? null,
        "drop",
        `cannot send: ${egress ? egress.name : "no interface"} is down`,
      );
      return { ok: false, reason: "Network is down" };
    }
    if (egress.ip === null) return { ok: false, reason: "Interface has no address" };
    if (!pkt.src || pkt.src === "0.0.0.0") pkt.src = n2ip(egress.ip);
    // outbound ACL on router-originated traffic is not applied (as on real devices), NAT is not applied either
    if (dst === 0xffffffff || (egress.len < 31 && dst === broadcastOf(egress.ip, egress.len))) {
      this.sendIpFrame(dev, egress, BROADCAST_MAC, pkt);
      return { ok: true };
    }
    const nh =
      nextHop !== null ? nextHop : hop && hop.ip !== null && hop.ip !== undefined ? hop.ip : dst;
    this.resolveAndSend(dev, egress, nh, pkt, null);
    return { ok: true };
  }

  // ---------------------------------------------------------------- local delivery: ICMP, UDP services, TCP services

  serviceFor(dev, proto, port) {
    return dev.services.find((s) => s.proto === proto && s.port === port && s.enabled);
  }

  deliverLocal(dev, ifc, frame, pkt, { bcast, mine }) {
    const l4 = pkt.payload;
    this.log(dev.id, ifc.name, "local", `${pkt.src} -> ${pkt.dst}: ${describeL4(l4)}`, {
      proto: protocolOf({ payload: pkt }),
    });
    // inbound ACL also applies to traffic addressed to the device
    if (ifc.aclIn && participatesInRouting(dev) && !this.isOriginatedLocally(pkt)) {
      const a = this.checkAcl(dev, ifc, "in", pkt);
      if (!a.ok) {
        this.log(dev.id, ifc.name, "acl", a.why, { denied: true });
        this.icmpUnreachable(dev, ifc, pkt, ICMP_UNREACH.adminProhibited);
        return;
      }
    }
    if (this.notify(dev.id, pkt, { ifc, frame })) {
      // an operation was waiting for this; echo requests are still answered below
      if (!(l4.kind === "icmp" && l4.type === ICMP.echoRequest)) return;
    }
    if (l4.kind === "icmp") return this.deliverIcmp(dev, ifc, pkt, bcast);
    if (l4.kind === "udp") return this.deliverUdp(dev, ifc, frame, pkt, { bcast });
    if (l4.kind === "tcp") return this.deliverTcp(dev, ifc, pkt);
    return undefined;
  }

  isOriginatedLocally() {
    return false;
  }

  deliverIcmp(dev, ifc, pkt, bcast) {
    const m = pkt.payload;
    if (m.type === ICMP.echoRequest) {
      if (bcast) return;
      const reply = ipPacket({
        src: pkt.dst,
        dst: pkt.src,
        proto: 1,
        ttl: isHost(dev) ? 64 : 255,
        payload: icmpEcho({ type: ICMP.echoReply, id: m.id, seq: m.seq, size: m.size }),
      });
      reply.df = pkt.df;
      this.log(dev.id, ifc.name, "icmp", `echo request from ${pkt.src}: replying`);
      this.originate(dev, reply);
    }
    return undefined;
  }

  deliverUdp(dev, ifc, frame, pkt, { bcast }) {
    const u = pkt.payload;
    const d = u.data;
    if (u.dport === 67 && d?.kind === "dhcp" && d.op === 1)
      return this.dhcpServerOrRelay(dev, ifc, pkt, d);
    if (u.dport === 67 && d?.kind === "dhcp" && d.op === 2) return this.dhcpRelayReply(dev, pkt, d);
    if (u.dport === 53 && d?.kind === "dns" && !d.qr && dev.dnsServer.enabled)
      return this.dnsServe(dev, ifc, pkt, d);
    const svc = this.serviceFor(dev, "udp", u.dport);
    if (svc) {
      this.log(
        dev.id,
        ifc.name,
        "local",
        `UDP service ${svc.name || u.dport} received ${describeL4(u)}`,
      );
      return undefined;
    }
    if (bcast || d?.kind === "dhcp" || (d?.kind === "dns" && d.qr)) return undefined;
    this.log(dev.id, ifc.name, "icmp", `no UDP listener on port ${u.dport}: port unreachable`);
    this.sendIcmpError(dev, ifc, pkt, ICMP.unreachable, ICMP_UNREACH.port);
    return undefined;
  }

  // ---------------------------------------------------------------- TCP server side (client side lives in ops.mjs)

  deliverTcp(dev, ifc, pkt) {
    const t = pkt.payload;
    const reply = (flags, extra = {}) => {
      const seg = tcpSegment({ sport: t.dport, dport: t.sport, flags, ...extra });
      this.originate(
        dev,
        ipPacket({
          src: pkt.dst,
          dst: pkt.src,
          proto: 6,
          ttl: isHost(dev) ? 64 : 255,
          payload: seg,
        }),
      );
    };
    const svc = this.serviceFor(dev, "tcp", t.dport);
    if (t.flags.syn && !t.flags.ack) {
      if (!svc) {
        this.log(dev.id, ifc.name, "local", `no TCP listener on port ${t.dport}: sending RST`);
        reply({ rst: true, ack: true }, { seq: 0, ack: (t.seq + 1) >>> 0 });
        return;
      }
      const iss = (Math.floor(this.rng() * 0xffffff) + 1000) >>> 0;
      this.log(
        dev.id,
        ifc.name,
        "local",
        `${svc.name || `port ${t.dport}`} accepts connection from ${pkt.src}:${t.sport}`,
      );
      reply({ syn: true, ack: true }, { seq: iss, ack: (t.seq + 1) >>> 0 });
      return;
    }
    if (t.flags.rst || !svc) return;
    if (t.flags.fin) {
      reply({ fin: true, ack: true }, { seq: t.ack, ack: (t.seq + 1) >>> 0 });
      return;
    }
    if (t.data?.kind === "http" && /^(GET|HEAD|POST) /.test(t.data.text)) {
      const body =
        svc.body ||
        `<html><body><h1>${dev.hostname}</h1><p>Served by NETLAB simulated ${svc.name || "http"} service.</p></body></html>`;
      const text = `HTTP/1.1 200 OK\r\nServer: netlab/1.0\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\n\r\n${body}`;
      this.log(
        dev.id,
        ifc.name,
        "local",
        `HTTP ${t.data.text.split(" ")[0]} ${t.data.text.split(" ")[1]} -> 200 (${body.length} bytes)`,
      );
      reply(
        { ack: true, psh: true },
        {
          seq: t.ack,
          ack: (t.seq + (t.data.text.length || 1)) >>> 0,
          data: { kind: "http", text },
        },
      );
    }
  }

  // ---------------------------------------------------------------- DHCP server / relay

  dhcpServerOrRelay(dev, ifc, pkt, msg) {
    if (Object.keys(dev.dhcp.pools).length) {
      const out = dhcpHandle(dev, this.rt, msg, { ifaceIp: ifc.ip, now: this.now });
      this.log(dev.id, ifc.name, "dhcp", out.log || "DHCP request handled");
      if (!out.reply) return;
      this.sendDhcpReply(dev, ifc, pkt, out.reply, msg);
      return;
    }
    if (ifc.dhcpHelper.length && participatesInRouting(dev) && msg.giaddr === "0.0.0.0") {
      for (const server of ifc.dhcpHelper) {
        const relay = structuredClone(msg);
        relay.giaddr = n2ip(ifc.ip);
        const p = ipPacket({
          src: n2ip(ifc.ip),
          dst: n2ip(server),
          proto: 17,
          ttl: 64,
          payload: udpDatagram({ sport: 67, dport: 67, data: relay }),
        });
        this.log(
          dev.id,
          ifc.name,
          "dhcp",
          `relaying ${describeL4(p.payload)} to ${n2ip(server)} (giaddr ${p.src})`,
        );
        this.originate(dev, p);
      }
      return;
    }
    this.log(
      dev.id,
      ifc.name,
      "dhcp",
      "DHCP request ignored: this device is neither a DHCP server nor a relay on this interface",
    );
  }

  // Relay agent: the server answered to our giaddr; hand the reply to the client on the interface that owns that address.
  dhcpRelayReply(dev, pkt, msg) {
    const out = Object.values(dev.interfaces).find(
      (i) => i.ip !== null && n2ip(i.ip) === msg.giaddr,
    );
    if (!out) {
      this.log(dev.id, null, "dhcp", `relay reply for unknown giaddr ${msg.giaddr}`);
      return;
    }
    this.log(
      dev.id,
      out.name,
      "dhcp",
      `relaying ${describeL4(pkt.payload)} to client ${msg.chaddr} on ${out.name}`,
    );
    const p = ipPacket({
      src: n2ip(out.ip),
      dst: "255.255.255.255",
      proto: 17,
      ttl: 64,
      payload: udpDatagram({ sport: 67, dport: 68, data: msg }),
    });
    this.sendIpFrame(dev, out, BROADCAST_MAC, p);
  }

  sendDhcpReply(dev, ifc, pkt, reply, request) {
    const relayed = request.giaddr && request.giaddr !== "0.0.0.0";
    const dest = relayed
      ? request.giaddr
      : request.broadcast || reply.yiaddr === "0.0.0.0"
        ? "255.255.255.255"
        : reply.yiaddr;
    const p = ipPacket({
      src: n2ip(ifc.ip),
      dst: dest,
      proto: 17,
      ttl: 64,
      payload: udpDatagram({ sport: 67, dport: relayed ? 67 : 68, data: reply }),
    });
    if (relayed) {
      this.originate(dev, p);
      return;
    }
    // reply straight to the client's MAC on the arrival interface (the client has no address yet)
    const mac = request.chaddr;
    this.sendIpFrame(dev, ifc, request.broadcast ? BROADCAST_MAC : mac, p);
  }

  // ---------------------------------------------------------------- DNS server

  dnsServe(dev, ifc, pkt, q) {
    const question = q.questions[0];
    const local = dnsAnswer(dev, question);
    const respond = (rcode, answers) => {
      const resp = {
        kind: "dns",
        id: q.id,
        qr: 1,
        aa: local.authoritative ? 1 : 0,
        rd: q.rd,
        ra: dev.dnsServer.forwarders.length ? 1 : 0,
        rcode,
        questions: q.questions,
        answers,
      };
      const p = ipPacket({
        src: pkt.dst,
        dst: pkt.src,
        proto: 17,
        ttl: 64,
        payload: udpDatagram({ sport: 53, dport: pkt.payload.sport, data: resp }),
      });
      this.originate(dev, p);
    };
    if (
      local.answers.length ||
      (local.rcode === DNS_RCODE.ok &&
        !local.answers.length &&
        local.authoritative &&
        dev.dnsServer.records.some((r) => r.name.toLowerCase() === question.name.toLowerCase()))
    ) {
      this.log(
        dev.id,
        ifc.name,
        "dns",
        `answering ${question.name}: ${local.answers.map((a) => (typeof a.data === "string" ? a.data : a.data.host)).join(", ") || "no data"}`,
      );
      respond(local.rcode, local.answers);
      return;
    }
    if (dev.dnsServer.forwarders.length) {
      const fwd = dev.dnsServer.forwarders[0];
      const nid = (q.id + 1 + Math.floor(this.rng() * 60000)) & 0xffff;
      const sport = this.ephemeral(dev.id);
      this.log(
        dev.id,
        ifc.name,
        "dns",
        `${question.name} not found locally: forwarding to ${n2ip(fwd)}`,
      );
      const stop = this.listen(
        dev.id,
        (p) =>
          p.payload.kind === "udp" &&
          p.payload.data?.kind === "dns" &&
          p.payload.data.qr &&
          p.payload.data.id === nid &&
          p.payload.dport === sport,
        (p) => {
          const r = p.payload.data;
          this.log(
            dev.id,
            ifc.name,
            "dns",
            `upstream answered ${r.rcode === 0 ? `${r.answers.length} record(s)` : `rcode ${r.rcode}`}`,
          );
          respond(r.rcode, r.answers);
        },
        { once: true },
      );
      this.originate(
        dev,
        ipPacket({
          src: null,
          dst: n2ip(fwd),
          proto: 17,
          ttl: 64,
          payload: udpDatagram({ sport, dport: 53, data: { ...q, id: nid } }),
        }),
      );
      this.schedule(3000, () => stop(), "dns-forward-timeout");
      return;
    }
    this.log(dev.id, ifc.name, "dns", `${question.name}: NXDOMAIN`);
    respond(local.rcode === DNS_RCODE.ok ? DNS_RCODE.ok : DNS_RCODE.nxdomain, []);
  }

  // ---------------------------------------------------------------- reporting helpers

  summary() {
    const byKind = {};
    for (const e of this.trace) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    return {
      events: this.eventCount,
      simulatedMs: round(this.now, 3),
      framesSent: this.stats.framesSent,
      framesDropped: this.stats.framesDropped,
      floods: this.stats.floods,
      arpRequests: this.stats.arpRequests,
      icmpErrors: this.stats.icmpErrors,
      traceKinds: byKind,
      traceDropped: this.traceDropped,
      aborted: this.aborted,
      loops: this.aborted ? findForwardingLoops(this.topo, this.stp) : [],
    };
  }
}

export const simulate = (topo, rt, opts) => new Network(topo, rt, opts);

export const assertDevice = (net, id) => {
  need(net.topo.devices[id], `Unknown device "${id}"`);
  return net.topo.devices[id];
};
