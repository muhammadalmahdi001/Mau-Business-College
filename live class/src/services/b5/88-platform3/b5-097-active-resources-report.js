// B5-097: what the Node process is currently holding open (timers, sockets, files) next to registered timers and automations, to spot leaks.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'active-resources-report',
  code: 'B5-097',
  group: 'platform3',
  order: 463,
  who: ['admin'],
  name: 'Active resources: open handles, timers and heap',
  summary:
    'Counts active Node resources by type (TCPSocketWrap, Timeout, FSReqCallback…), the number of registered interval timers, automations, open real-time clients and heap size. A count that only grows between readings is a leak.',
  actions: [
    get('Inspect', '/api/v1/b5/platform/resources', tbl('rows', 'name|Resource', 'count|Count'), {
      auto: true,
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/platform/resources', { need: 'admin' }, r => {
      const by = {};
      for (const n of process.getActiveResourcesInfo()) by[n] = (by[n] || 0) + 1;
      const m = process.memoryUsage();
      const rows = [
        ...Object.entries(by).map(([name, count]) => ({ name, count })),
        { name: 'registered interval timers (ctx.timers)', count: ctx.timers.length },
        { name: 'automations', count: ctx.kit.automations.size },
        { name: 'real-time clients', count: ctx.rt?.clients?.size ?? 0 },
        { name: 'heap used (MB)', count: Math.round(m.heapUsed / 104857.6) / 10 },
        { name: 'rss (MB)', count: Math.round(m.rss / 104857.6) / 10 },
      ].sort((a, b) => b.count - a.count);
      return { rows, uptimeMin: Math.round(process.uptime() / 60) };
    });
  },
});
