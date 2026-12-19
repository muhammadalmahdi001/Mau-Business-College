// B4-055: for a student, the classes they missed with replay availability, materials, outcomes covered and an estimated catch-up time.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'catch-up-plan',
  code: 'B4-055',
  group: 'support',
  order: 280,
  who: ['student'],
  name: 'Catch-up plan: missed classes with replay, materials and estimated minutes',
  summary:
    'Lists your classes marked absent (oldest first) with whether a complete recording you may watch exists, how many materials are published, the outcomes the trainer ticked as covered, and an estimate: recording length + 10 minutes per material. Only your own data.',
  actions: [
    get(
      'My catch-up plan',
      '/api/v1/b4/support/catch-up',
      tbl(
        'items',
        'at|Class date|time',
        'title|Class',
        'replay|Replay|bool',
        'materials|Materials',
        'covered|Outcomes covered',
        'estMin|Est. minutes',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/b4/support/catch-up', { need: 'any', roles: ['student'] }, r => {
      const items = [];
      for (const v of ctx.kit.visibleSessions(r.user)) {
        const s = T('sessions').get(v.id);
        if (!s || s.status !== 'ended') continue;
        const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === r.user.id);
        if (!a || ctx.kit.statusOf(a) !== 'absent') continue;
        const cls = ctx.kit.cls(s);
        const rec = T('recordings').find(x => x.sessionId === s.id && x.state === 'complete');
        let ok = false;
        if (rec) {
          try {
            ok = !!ctx.replay.allowed(s, cls, r.user, ctx.authz.resolve(r.user, s, cls)).ok;
          } catch {
            ok = false;
          }
        }
        const mats = T('materials').count(m => m.sessionId === s.id && m.status === 'published');
        const done = T('sstate').get(s.id + ':outcomes')?.v?.done || [];
        items.push({
          at: s.actualStart || s.plannedStart,
          title: cls.title,
          replay: ok,
          materials: mats,
          covered: done.length
            ? done.map(d => (typeof d === 'object' ? d.name || d.outcome : d)).join(', ')
            : '—',
          estMin: Math.round((ok ? (rec.durationMs || 0) / 60000 : 0) + 10 * mats),
        });
      }
      items.sort((a, c) => a.at - c.at);
      return { items, totalMin: items.reduce((x, i) => x + i.estMin, 0) };
    });
  },
});
