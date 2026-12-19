// B7-001: every start of the server is recorded; a burst of restarts inside a window raises one critical alert to administrators.
import { autoSvc, b7t, MINUTE } from '../../../lib/b7.js';
export default autoSvc({
  id: 'restart-loop-detector',
  code: 'B7-001',
  group: 'ops7',
  order: 800,
  name: 'Restart-loop detector: boots recorded, a burst of restarts raises one alert',
  who: ['admin'],
  summary:
    'Each boot is written to a table (time, process id, Node version, environment). Every minute the number of boots inside the window is counted; at or above the limit one critical alert goes to administrators and stays quiet for the rest of the window.',
  def: { windowMin: 30, maxBoots: 3 },
  labels: { windowMin: 'Window (minutes)', maxBoots: 'Boots that count as a loop' },
  ranges: { windowMin: '1..1440', maxBoots: '2..50' },
  everyMs: 60000,
  rows: 'boots',
  cols: [
    { key: 'at', label: 'Booted', fmt: 'time' },
    { key: 'pid', label: 'Process' },
    { key: 'node', label: 'Node' },
    { key: 'env', label: 'Environment' },
  ],
  init(ctx) {
    const T = b7t(ctx)('boots');
    T.insert({ at: Date.now(), pid: process.pid, node: process.version, env: ctx.cfg.env });
    const rows = T.all().sort((a, b) => b.at - a.at);
    for (const x of rows.slice(200)) T.remove(x.id);
  },
  run(ctx, cfg) {
    const n = b7t(ctx)('boots').where(b => Date.now() - b.at < cfg.windowMin * MINUTE).length;
    const loop = n >= cfg.maxBoots;
    if (loop)
      ctx.kit.alert({
        kind: 'ops.restart_loop',
        severity: 'critical',
        key: 'restart-loop',
        text: `${n} restarts in the last ${cfg.windowMin} minutes`,
        audience: 'admins',
        ttlMs: cfg.windowMin * MINUTE,
      });
    return { boots: n, loop };
  },
  extra: ctx => ({
    boots: b7t(ctx)('boots')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 30),
  }),
});
