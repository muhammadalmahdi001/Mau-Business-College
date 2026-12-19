// Capacity planning. Given a list of traffic demands (A needs 300 Mb/s to B ...), find the path each one really takes through
// the simulated network (one probe packet is forwarded by the same code that forwards everything else, so VLANs, STP, ECMP
// and ACLs are all honoured), then share every link between the flows crossing it with max-min fairness (progressive filling,
// the classic water-filling algorithm). The result says who gets what, which link is the bottleneck and how long queues get.
import { n2ip, ip2n, need, round, isIp, clone } from "./addr.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { ICMP } from "./packet.mjs";
import { ipPacket, icmpEcho } from "./packet.mjs";
import { deviceByHostname } from "./topology.mjs";

const MAX_FLOWS = 200;
const PACKET_BITS = 1500 * 8;

const addrOf = (topo, ref) => {
  if (isIp(String(ref))) return String(ref);
  const d = topo.devices[ref] || deviceByHostname(topo, ref);
  need(d, `Unknown device or address "${ref}"`);
  const i = Object.values(d.interfaces).find((x) => x.ip !== null);
  need(i, `${d.id} has no IP address`);
  return n2ip(i.ip);
};

// The directed links a packet from `from` to `to` crosses, in order: [{link, from, to}].
export const flowPath = (topo, rt, from, to) => {
  const net = new Network(clone(topo), clone(rt || newRuntime()), { seed: 5 });
  const src = net.dev(from);
  const id = 4242;
  const probe = ipPacket({
    src: null,
    dst: addrOf(topo, to),
    proto: 1,
    ttl: 64,
    payload: icmpEcho({ id, seq: 1, size: 56 }),
  });
  const sent = net.originate(src, probe);
  if (!sent.ok) return { ok: false, reason: sent.reason, hops: [] };
  net.run();
  const idx = net.idx;
  const hops = [];
  const seen = new Set();
  let delivered = false;
  for (const e of net.trace) {
    if (e.kind === "local" && /ICMP echo request id=4242/.test(e.msg)) delivered = true;
    if (e.kind !== "tx" || !/ICMP echo request id=4242/.test(e.msg)) continue;
    const hit = idx.get(`${e.dev}|${e.ifc}`);
    if (!hit) continue;
    const key = `${hit.link.id}|${e.dev}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hops.push({ link: hit.link.id, from: e.dev, to: hit.peer.dev, fromIfc: e.ifc });
  }
  return {
    ok: delivered,
    reason: delivered
      ? null
      : "the probe never reached the destination (routing, VLAN or ACL problem)",
    hops,
  };
};

// Progressive filling. flows: [{id, demand, links:[directedLinkKey]}]; capacity: Map(directedLinkKey -> Mb/s).
export const maxMinFair = (flows, capacity) => {
  const rate = new Map(flows.map((f) => [f.id, 0]));
  const frozen = new Set();
  const remaining = new Map(capacity);
  const eps = 1e-9;
  for (let guard = 0; guard < flows.length + capacity.size + 5; guard++) {
    const active = flows.filter((f) => !frozen.has(f.id));
    if (!active.length) break;
    // largest equal increment every active flow can still take
    let inc = Infinity;
    for (const f of active) inc = Math.min(inc, f.demand - rate.get(f.id));
    const load = new Map();
    for (const f of active) for (const l of new Set(f.links)) load.set(l, (load.get(l) || 0) + 1);
    for (const [l, n] of load) inc = Math.min(inc, remaining.get(l) / n);
    if (!Number.isFinite(inc) || inc < 0) break;
    for (const f of active) rate.set(f.id, rate.get(f.id) + inc);
    for (const [l, n] of load) remaining.set(l, remaining.get(l) - inc * n);
    for (const f of active) {
      if (rate.get(f.id) >= f.demand - eps) frozen.add(f.id);
      else if (f.links.some((l) => remaining.get(l) <= eps)) frozen.add(f.id);
    }
    if (inc < eps && active.every((f) => frozen.has(f.id))) break;
  }
  return { rate, remaining };
};

export const trafficAnalysis = (topo, rt, flowSpecs) => {
  need(
    Array.isArray(flowSpecs) && flowSpecs.length >= 1 && flowSpecs.length <= MAX_FLOWS,
    `Give between 1 and ${MAX_FLOWS} flows: [{name, from, to, mbps}]`,
  );
  const flows = [];
  const problems = [];
  const capacity = new Map();
  const linkInfo = new Map();
  flowSpecs.forEach((spec, n) => {
    need(
      spec && typeof spec.from === "string" && spec.to !== undefined,
      `Flow ${n + 1} needs "from" and "to"`,
    );
    const mbps = Number(spec.mbps);
    need(
      Number.isFinite(mbps) && mbps > 0 && mbps <= 1e6,
      `Flow ${n + 1}: mbps must be a positive number`,
    );
    const p = flowPath(topo, rt, spec.from, spec.to);
    const id = spec.name || `${spec.from}->${spec.to}`;
    if (!p.ok) {
      problems.push({ flow: id, reason: p.reason });
      flows.push({ id, spec, demand: mbps, links: [], hops: p.hops, blocked: true });
      return;
    }
    const links = p.hops.map((h) => {
      const l = topo.links.find((x) => x.id === h.link);
      const key = `${h.link}:${h.from}`;
      capacity.set(key, l.bandwidthMbps);
      linkInfo.set(key, {
        link: h.link,
        from: h.from,
        to: h.to,
        capacityMbps: l.bandwidthMbps,
        delayMs: l.delayMs,
      });
      return key;
    });
    flows.push({ id, spec, demand: mbps, links, hops: p.hops, blocked: false });
  });
  const routable = flows.filter((f) => !f.blocked);
  const { rate } = maxMinFair(routable, capacity);
  const util = new Map();
  for (const f of routable)
    for (const l of f.links) util.set(l, (util.get(l) || 0) + rate.get(f.id));
  const offered = new Map();
  for (const f of routable)
    for (const l of f.links) offered.set(l, (offered.get(l) || 0) + f.demand);

  const linkRows = [...linkInfo.entries()]
    .map(([key, info]) => {
      const carried = util.get(key) || 0;
      const want = offered.get(key) || 0;
      const rho = Math.min(0.999, carried / info.capacityMbps);
      const service = PACKET_BITS / (info.capacityMbps * 1000); // ms to send one 1500-byte packet
      return {
        link: info.link,
        direction: `${info.from} -> ${info.to}`,
        capacityMbps: info.capacityMbps,
        offeredMbps: round(want, 3),
        carriedMbps: round(carried, 3),
        utilisationPct: round((100 * carried) / info.capacityMbps, 1),
        saturated: carried >= info.capacityMbps - 1e-6,
        oversubscribed: want > info.capacityMbps + 1e-6,
        queueDelayMs: round(service * (rho / (1 - rho)), 3),
      };
    })
    .sort((a, b) => b.utilisationPct - a.utilisationPct);
  const byKey = new Map(
    [...linkInfo.keys()].map((k, i) => [
      k,
      linkRows.find(
        (r) =>
          r.link === linkInfo.get(k).link &&
          r.direction === `${linkInfo.get(k).from} -> ${linkInfo.get(k).to}`,
      ) || linkRows[i],
    ]),
  );

  const flowRows = flows.map((f) => {
    if (f.blocked)
      return {
        flow: f.id,
        from: f.spec.from,
        to: f.spec.to,
        demandMbps: f.demand,
        achievedMbps: 0,
        lossPct: 100,
        blocked: true,
        path: [],
        bottleneck: null,
      };
    const got = rate.get(f.id);
    const sat = f.links.map((l) => byKey.get(l)).filter((r) => r && r.saturated);
    const latency = f.links.reduce(
      (s, l) =>
        s +
        linkInfo.get(l).delayMs +
        PACKET_BITS / (linkInfo.get(l).capacityMbps * 1000) +
        (byKey.get(l)?.queueDelayMs || 0),
      0,
    );
    return {
      flow: f.id,
      from: f.spec.from,
      to: f.spec.to,
      demandMbps: f.demand,
      achievedMbps: round(got, 3),
      lossPct: round(100 * (1 - got / f.demand), 1),
      path: f.hops.map((h) => `${h.from} -> ${h.to}`),
      bottleneck:
        got < f.demand - 1e-6 && sat.length
          ? `${sat[0].link} (${sat[0].direction}, ${sat[0].capacityMbps} Mb/s)`
          : null,
      latencyMs: round(latency, 3),
      blocked: false,
    };
  });
  const advice = [];
  for (const r of linkRows.filter((x) => x.oversubscribed))
    advice.push(
      `${r.link} ${r.direction} is oversubscribed: ${r.offeredMbps} Mb/s offered on ${r.capacityMbps} Mb/s. Upgrade the link, add a parallel path, or move traffic.`,
    );
  for (const r of linkRows.filter((x) => !x.oversubscribed && x.utilisationPct >= 80))
    advice.push(
      `${r.link} ${r.direction} runs at ${r.utilisationPct}%: queueing delay is ${r.queueDelayMs} ms and bursts will drop packets.`,
    );
  for (const p of problems) advice.push(`Flow ${p.flow} cannot be delivered: ${p.reason}`);
  return {
    flows: flowRows,
    links: linkRows,
    advice,
    totals: {
      demandMbps: round(
        flowRows.reduce((s, f) => s + f.demandMbps, 0),
        3,
      ),
      achievedMbps: round(
        flowRows.reduce((s, f) => s + f.achievedMbps, 0),
        3,
      ),
      blockedFlows: problems.length,
    },
    fairness: jain(flowRows.filter((f) => !f.blocked).map((f) => f.achievedMbps / f.demandMbps)),
  };
};

// Jain's fairness index over normalised throughput: 1 means everyone got what they asked, 1/n means one flow took everything.
export const jain = (xs) => {
  if (!xs.length) return 1;
  const s = xs.reduce((a, b) => a + b, 0);
  const q = xs.reduce((a, b) => a + b * b, 0);
  return q === 0 ? 1 : round((s * s) / (xs.length * q), 4);
};
