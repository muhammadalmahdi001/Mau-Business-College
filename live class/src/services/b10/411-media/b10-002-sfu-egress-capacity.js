// B10-002: how much outgoing bandwidth, CPU and how many relay servers a media server needs for the real timetable (LC-557).
import { rpt, q, sessionsIn, round, nowOf } from '../../../lib/b10.js';
export const sizing = ({
  publishers,
  viewers,
  pubKbps = 800,
  layers = 3,
  audioKbps = 40,
  nicMbps = 1000,
  headroom = 0.6,
}) => {
  const subs = publishers * viewers;
  const ingressMbps = round((publishers * (pubKbps * (layers === 1 ? 1 : 1.7) + audioKbps)) / 1000, 2);
  const egressMbps = round((subs * (pubKbps * 0.55 + audioKbps)) / 1000, 2);
  const usable = nicMbps * headroom;
  const servers = Math.max(1, Math.ceil(egressMbps / usable));
  return {
    subscriptions: subs,
    ingressMbps,
    egressMbps,
    servers,
    nicUtilisationPct: round((100 * egressMbps) / (servers * nicMbps), 1),
  };
};
export default rpt({
  id: 'sfu-egress-capacity',
  code: 'B10-002',
  group: 'media10',
  order: 4002,
  who: ['admin'],
  path: '/api/v1/b10/media/egress-capacity',
  name: 'Media-server egress planner: bandwidth and servers needed for the busiest planned classes',
  closes: {
    'LC-557': [
      'B',
      'Server egress for a relay is modelled from the planned timetable (subscriptions, ingress, egress, servers needed at 60% NIC use)',
    ],
  },
  summary:
    "Takes the planned classes in a window, counts the people on each roster (viewers) and the staff who publish, and applies the bandwidth model of a selective-forwarding server (each viewer receives one adapted layer, about 55% of a publisher's top layer; the publisher uploads about 1.7 times its top layer when it sends three simulcast layers). It reports the egress and ingress per class, how many servers with the given network card are needed to stay under 60% use, and the busiest overlap of simultaneous classes.",
  fields: [
    { name: 'days', label: 'Days ahead', type: 'number', default: 14, optional: true },
    { name: 'kbps', label: 'Top video layer (kbps)', type: 'number', default: 800, optional: true },
    { name: 'nicMbps', label: 'Server network card (Mbps)', type: 'number', default: 1000, optional: true },
  ],
  cols: [
    { key: 'class', label: 'Class' },
    { key: 'start', label: 'Start' },
    { key: 'viewers', label: 'Viewers' },
    { key: 'egressMbps', label: 'Egress Mbps' },
    { key: 'ingressMbps', label: 'Ingress Mbps' },
    { key: 'servers', label: 'Servers' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      days = q(r, 'days', 14, 1, 90),
      kbps = q(r, 'kbps', 800, 100, 6000),
      nic = q(r, 'nicMbps', 1000, 100, 100000);
    const list = sessionsIn(ctx, now, now + days * 86400000);
    const rows = list.map(s => {
      const c = ctx.kit.cls(s);
      const staff = ctx.kit.staffIdsOf(s).length;
      const viewers = Math.max(0, ctx.kit.rosterOf(s).length - staff);
      return {
        s,
        c,
        staff,
        viewers,
        ...sizing({ publishers: Math.max(1, staff), viewers, pubKbps: kbps, nicMbps: nic }),
      };
    });
    let peak = { egressMbps: 0, at: null, classes: 0 };
    for (const a of rows) {
      const over = rows.filter(b => b.s.plannedStart < a.s.plannedEnd && b.s.plannedEnd > a.s.plannedStart);
      const e = round(
        over.reduce((x, b) => x + b.egressMbps, 0),
        2,
      );
      if (e > peak.egressMbps)
        peak = { egressMbps: e, at: new Date(a.s.plannedStart).toISOString(), classes: over.length };
    }
    return {
      rows: rows.slice(0, 200).map(x => ({
        class: x.c.title,
        start: new Date(x.s.plannedStart).toISOString().slice(0, 16),
        viewers: x.viewers,
        egressMbps: x.egressMbps,
        ingressMbps: x.ingressMbps,
        servers: x.servers,
      })),
      peak,
      summary: rows.length
        ? `${rows.length} planned class(es). Busiest overlap: ${peak.classes} at once needing ${peak.egressMbps} Mbps egress (${Math.max(1, Math.ceil(peak.egressMbps / (nic * 0.6)))} server(s) at ${nic} Mbps).`
        : 'No planned classes in the window.',
    };
  },
});
