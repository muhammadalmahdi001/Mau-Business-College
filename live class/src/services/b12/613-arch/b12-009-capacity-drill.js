// The simulated portal has 25 ICT and 15 business students, so the last five classes use the business cohort and its trainer.
// B12-009 (LC-559): many independent classes at once, with real event-stream sockets. Thirty classes (the 30 simulated students, one per class, each with the same lead trainer) run together: every student opens the live event stream, every trainer posts a marked chat message at the same moment, and the drill measures how long each student takes to receive its own message, that nobody receives another class’s message, event-loop delay and memory growth. A planning model turns class counts into media bandwidth, server cores and recording storage; that part rests on stated assumptions because real media is not exercised here.
import http from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall, quantile } from '../../../lib/b10.js';
export const model = ({
  classes = 30,
  perClass = 21,
  publisherKbps = 1500,
  viewerKbps = 800,
  recordingKbps = 1200,
  gbpsPerCore = 0.5,
  hoursPerDay = 6,
} = {}) => {
  const pubs = classes;
  const ingressMbps = (pubs * publisherKbps) / 1000;
  const egress = (classes * (perClass - 1) * viewerKbps) / 1000;
  const cores = Math.ceil(egress / 1000 / gbpsPerCore);
  const recGbPerHour = (classes * recordingKbps * 3600) / 8 / 1e6;
  return {
    classes,
    perClass,
    people: classes * perClass,
    publishers: pubs,
    ingressMbps: Math.round(ingressMbps),
    egressMbps: Math.round(egress),
    mediaCores: cores,
    recordingGbPerHour: Math.round(recGbPerHour * 10) / 10,
    recordingGbPerDay: Math.round(recGbPerHour * hoursPerDay),
    assumptions: {
      publisherKbps,
      viewerKbps,
      recordingKbps,
      gbpsPerCore,
      note: 'Only the lead trainer publishes video; each viewer receives the lead plus one active speaker at viewerKbps total. Replace the numbers with measurements from your media server.',
    },
  };
};
const open = (port, sid, tok, sink) =>
  new Promise((ok, no) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: `/api/v1/sessions/${sid}/events`,
        method: 'GET',
        headers: { authorization: 'Bearer ' + tok, accept: 'text/event-stream' },
      },
      res => {
        if (res.statusCode !== 200) return no(new Error('sse_' + res.statusCode));
        res.setEncoding('utf8');
        res.on('data', d => sink(d));
        ok({ close: () => req.destroy() });
      },
    );
    req.on('error', no);
    req.end();
  });
export default drillSvc({
  id: 'capacity-drill',
  code: 'B12-009',
  group: 'arch12',
  order: 6009,
  st: 'K',
  path: '/api/v1/b12/arch/capacity-drill',
  label: 'Run the many-classes capacity drill',
  confirm:
    'Create 30 synthetic classes with 30 live event streams and post one message in each at the same moment?',
  closes: {
    'LC-559': [
      'K',
      'Thirty classes at once over real event-stream sockets: fan-out latency, cross-class isolation, event-loop delay and memory measured, plus a media bandwidth / cores / storage planning model; real media on a real server and several machines are not exercised here',
    ],
  },
  name: 'Capacity drill: thirty classes at once with live streams',
  limit:
    'The application layer is measured with real sockets in one process. Real audio and video, and a second machine, are black box; the planning model uses stated assumptions.',
  summary:
    'Starts thirty independent live classes, connects each student’s live event stream, then has every trainer post a marked message simultaneously. For each student it times the arrival of its own message and checks that no stream received a message from another class. Reports the 50th, 95th and slowest delivery times, the worst event-loop delay and the memory growth, against budgets.',
  init(ctx) {
    ctx.route('GET', '/api/v1/b12/arch/capacity-model', { need: 'admin' }, r => {
      const q = r.query;
      const n = (k, d) => (Number.isFinite(+q[k]) && +q[k] > 0 ? +q[k] : d);
      return {
        result: model({
          classes: n('classes', 30),
          perClass: Math.min(21, n('perClass', 21)),
          publisherKbps: n('publisherKbps', 1500),
          viewerKbps: n('viewerKbps', 800),
          recordingKbps: n('recordingKbps', 1200),
          gbpsPerCore: n('gbpsPerCore', 0.5),
          hoursPerDay: n('hoursPerDay', 6),
        }),
      };
    });
  },
  async run(ctx, r, chk) {
    const N = 30;
    const ext = i => 'ST' + String(i + 1).padStart(3, '0');
    const ds = [];
    const streams = [];
    const got = Array.from({ length: N }, () => '');
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    const rss0 = process.memoryUsage().rss;
    try {
      for (let i = 0; i < N; i++)
        ds.push(
          drillLive(ctx, {
            students: [],
            title: 'DRILL capacity ' + i,
            ...(i < 25 ? {} : { cohortId: 'C2026-BUS', lead: 'TR002' }),
          }),
        );
      const leads = { TR001: tokenFor(ctx, 'TR001'), TR002: tokenFor(ctx, 'TR002') };
      const toks = Array.from({ length: N }, (_, i) => tokenFor(ctx, ext(i)));
      const jr = await Promise.all(
        ds.map((d, i) =>
          selfCall(ctx, toks[i], 'POST', `/api/v1/sessions/${d.session.id}/join`, { ackRecording: true }),
        ),
      );
      chk(
        'thirty students admitted, one to each of thirty classes',
        30,
        jr.filter(x => x.status === 200).length,
        jr.every(x => x.status === 200),
      );
      for (let i = 0; i < N; i++)
        streams.push(
          await open(ctx.port, ds[i].session.id, toks[i], d => {
            got[i] += d;
          }),
        );
      chk('thirty live event streams connected', 30, streams.length, streams.length === N);
      await new Promise(x => setTimeout(x, 150));
      const t0 = Date.now();
      const arrive = new Array(N).fill(null);
      const posts = ds.map((d, i) =>
        selfCall(ctx, i < 25 ? leads.TR001 : leads.TR002, 'POST', `/api/v1/sessions/${d.session.id}/chat`, {
          text: `capmark-${i}-${t0}`,
        }),
      );
      const watch = setInterval(() => {
        for (let i = 0; i < N; i++)
          if (arrive[i] === null && got[i].includes(`capmark-${i}-${t0}`)) arrive[i] = Date.now() - t0;
      }, 2);
      const pr = await Promise.all(posts);
      chk(
        'all thirty trainer messages accepted',
        30,
        pr.filter(x => x.status === 200).length,
        pr.every(x => x.status === 200),
      );
      for (let w = 0; w < 100 && arrive.some(a => a === null); w++) await new Promise(x => setTimeout(x, 50));
      clearInterval(watch);
      const delivered = arrive.filter(a => a !== null);
      chk('every student received its own class’s message', 30, delivered.length, delivered.length === N);
      const p50 = quantile(delivered, 0.5),
        p95 = quantile(delivered, 0.95),
        mx = Math.max(...delivered, 0);
      chk('delivery time p95 (ms)', '< 1500', Math.round(p95), p95 < 1500);
      chk('slowest delivery (ms)', '< 3000', mx, mx < 3000);
      const leaks = got.reduce(
        (s, g, i) => s + (g.match(/capmark-(\d+)-/g) || []).filter(m => m !== `capmark-${i}-`).length,
        0,
      );
      chk('no student received another class’s message', 0, leaks, leaks === 0);
      h.disable();
      const lagMs = Math.round(h.max / 1e6);
      chk('worst event-loop delay (ms)', '< 1000', lagMs, lagMs < 1000);
      const growth = Math.round((process.memoryUsage().rss - rss0) / 1048576);
      chk('memory growth for thirty classes (MB)', '< 150', growth, growth < 150);
      const m = model();
      chk(
        'planning model: 30 classes of 21 people',
        '630 people',
        m.people +
          ' people, ' +
          m.egressMbps +
          ' Mbps out, ' +
          m.mediaCores +
          ' cores, ' +
          m.recordingGbPerDay +
          ' GB/day',
        m.people === 630 && m.egressMbps > 0 && m.mediaCores >= 1,
      );
      ctx.b12 = Object.assign(ctx.b12 || {}, {
        lastCapacity: { p50, p95: Math.round(p95), max: mx, lagMs, growthMb: growth, at: Date.now() },
      });
    } finally {
      h.disable();
      streams.forEach(s => s.close());
      ds.forEach(d => drillEnd(ctx, d.session.id));
    }
  },
});
