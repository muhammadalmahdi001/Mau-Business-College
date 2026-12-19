// B8-055: the live whiteboard is saved automatically when its content has changed, keeping only the newest automatic snapshots.
import { watched, clamp } from '../../../lib/b8.js';
import crypto from 'node:crypto';
export default watched({
  id: 'whiteboard-autosnapshot',
  code: 'B8-055',
  group: 'live8',
  order: 1313,
  path: '/api/v1/b8/live/wb-autosnapshot',
  name: 'Whiteboard auto-snapshot: changed boards saved every few minutes',
  summary:
    'For each live class whose board has drawing, the hash of the current page’s operations is compared with the last automatic snapshot; if different and the minimum gap (default 5 minutes) has passed, a snapshot is stored with the reason “auto”. Only the newest 20 automatic snapshots per class are kept; manual and pre-clear snapshots are never deleted.',
  fields: [
    { name: 'gapMin', label: 'Minimum gap (min)', type: 'number', default: 5, optional: true },
    { name: 'keep', label: 'Keep newest', type: 'number', default: 20, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'ops', label: 'Drawing ops' },
    { key: 'snapshots', label: 'Auto snapshots' },
    { key: 'saved', label: 'Saved now' },
  ],
  run(ctx, r) {
    const gap = clamp(r.query.gapMin, 5, 0, 120) * 60000,
      keep = clamp(r.query.keep, 20, 1, 200),
      now = Date.now();
    const T = ctx.db.t('wb_snapshots');
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const wb = ctx.sstate(s.id, 'wb', () => ({
        pages: [{ id: 'p1', ops: [] }],
        current: 'p1',
        version: 0,
      }));
      const page = wb.pages.find(p => p.id === wb.current) || wb.pages[0];
      if (!page?.ops.length) continue;
      const hash = crypto.createHash('sha256').update(JSON.stringify(page.ops)).digest('hex');
      const autos = T.where(x => x.sessionId === s.id && x.reason === 'auto').sort((a, b) => b.ts - a.ts);
      let saved = false;
      if (r.system && (!autos[0] || (autos[0].hash !== hash && now - autos[0].ts >= gap))) {
        T.insert({
          sessionId: s.id,
          page: page.id,
          ops: page.ops.slice(),
          version: wb.version,
          reason: 'auto',
          hash,
          ts: now,
        });
        saved = true;
        for (const old of T.where(x => x.sessionId === s.id && x.reason === 'auto')
          .sort((a, b) => b.ts - a.ts)
          .slice(keep))
          T.remove(old.id);
      }
      rows.push({
        title: ctx.kit.cls(s).title,
        ops: page.ops.length,
        snapshots: T.count(x => x.sessionId === s.id && x.reason === 'auto'),
        saved,
      });
    }
    return { rows, summary: `${rows.filter(x => x.saved).length} board(s) saved.` };
  },
});
