// B3-140: watches free space on the data volume; warns admins early, and below the critical level refuses to start new recordings (507) so a full disk cannot corrupt the ledger or the store.
import fs from 'node:fs';
import { autoUi } from '../../../core/kit.js';
const DEF = { warnPct: 15, criticalPct: 5, blockRecordings: true };
export default {
  id: 'disk-space-guard',
  order: 200.6,
  group: 'platform',
  codes: {
    'B3-140': ['B', 'Disk-space guard: early warning, and recording start refused at the critical level'],
  },
  ui: autoUi('disk-space-guard', {
    title: 'Disk space',
    summary:
      'Checks free space on the volume holding the data directory every minute. Warn level alerts admins; critical level alerts as high severity and (optionally) blocks starting new recordings, the biggest writer, while classes and the ledger keep working.',
    def: DEF,
    labels: {
      warnPct: 'Warn below free %',
      criticalPct: 'Critical below free %',
      blockRecordings: 'Block new recordings when critical',
    },
    who: ['admin'],
    rows: 'now',
    cols: [
      { key: 'freePct', label: 'Free %' },
      { key: 'freeMB', label: 'Free MB' },
      { key: 'level', label: 'Level' },
    ],
  }),
  init(ctx) {
    const cfg = ctx.kit.cfg('disk-space-guard', DEF);
    const probe = () => {
      const s = fs.statfsSync(ctx.cfg.dataDir);
      const free = (s.bavail / s.blocks) * 100;
      const c = cfg.get();
      return {
        freePct: ctx.kit.stats.round(free, 1),
        freeMB: Math.round((s.bavail * s.bsize) / 1048576),
        level: free < c.criticalPct ? 'critical' : free < c.warnPct ? 'warn' : 'ok',
      };
    };
    ctx.b3.disk = { probe };
    ctx.hooks.around.push(async (r, route, next) => {
      if (
        r.method === 'POST' &&
        route.p === '/api/v1/sessions/:sid/recording/start' &&
        cfg.get().blockRecordings
      ) {
        let p;
        try {
          p = probe();
        } catch {
          p = null;
        }
        if (p?.level === 'critical')
          throw new ctx.HttpError(507, 'disk_space_critical', { freePct: p.freePct });
      }
      return next();
    });
    ctx.kit.auto('disk-space-guard', DEF, {
      ranges: { warnPct: '2..90', criticalPct: '1..80' },
      title: 'Disk-space guard',
      every: [
        60000,
        () => {
          let p;
          try {
            p = probe();
          } catch (e) {
            return { error: e.code };
          }
          if (p.level !== 'ok')
            ctx.kit.alert({
              kind: 'platform.disk',
              key: 'disk:' + p.level,
              severity: p.level === 'critical' ? 'high' : 'warn',
              audience: ctx.kit.adminIds(),
              ttlMs: 3600000,
              text: `Disk free ${p.freePct}% (${p.freeMB} MB) on the data volume: ${p.level}.`,
            });
          return p;
        },
      ],
      extra: () => {
        try {
          return { now: [probe()] };
        } catch {
          return { now: [] };
        }
      },
    });
  },
};
