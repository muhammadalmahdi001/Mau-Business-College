// B8-058: a person’s non-critical notifications beyond a daily cap are held back and delivered next day as one digest.
import { asvc, b8t, lp } from '../../../lib/b8.js';
const CRIT = /digest\.held|cancel|critical|security|urgent|incident|exam|dispute|dsr|resched|alert/;
export default asvc({
  id: 'daily-cap-guard',
  code: 'B8-058',
  group: 'comms8',
  order: 1402,
  name: 'Daily cap guard: notification fatigue limit with critical messages exempt',
  who: ['admin'],
  everyMs: 1800000,
  summary:
    'Counts the notifications a person has already received today (Nairobi). Above the cap (default 60) any further non-critical notification is not delivered; it is remembered and sent the next morning as a single digest per person with counts per type. The digest itself, cancellations, rescheduling, security, exam, dispute and alert notices always pass. Admins can set the cap.',
  def: { cap: 60, enabled: true },
  labels: { cap: 'Notifications per person per day', enabled: 'Guard on' },
  ranges: { cap: '5..1000' },
  rows: 'held',
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'people', label: 'People' },
    { key: 'held', label: 'Notifications held' },
    { key: 'released', label: 'Released' },
  ],
  init(ctx) {
    const H = b8t(ctx)('held_notifications');
    const orig = ctx.notify;
    ctx.notify = (ids, n) => {
      const cfg = ctx.kit.cfg('daily-cap-guard', { cap: 60, enabled: true }).get();
      if (!cfg.enabled || CRIT.test(n.type || '')) return orig(ids, n);
      const day = lp(Date.now()).key,
        since = Date.now() - lp(Date.now()).min * 60000;
      const pass = [];
      for (const u of new Set(ids)) {
        const today = ctx.db.t('notifications').count(x => x.userId === u && x.createdAt >= since);
        if (today >= cfg.cap) {
          H.insert({ userId: u, type: n.type, title: n.title || n.type, day, released: false });
        } else pass.push(u);
      }
      return pass.length ? orig(pass, n) : [];
    };
    ctx.b8 = ctx.b8 || {};
    ctx.b8.heldCount = () => H.count(x => !x.released);
  },
  run(ctx) {
    const H = b8t(ctx)('held_notifications');
    const today = lp(Date.now()).key;
    const by = new Map();
    for (const h of H.where(h => !h.released && h.day < today))
      (by.get(h.userId) || by.set(h.userId, []).get(h.userId)).push(h);
    let sent = 0;
    for (const [u, list] of by) {
      const c = {};
      for (const h of list) c[h.type] = (c[h.type] || 0) + 1;
      ctx.notify([u], {
        type: 'digest.held',
        title: 'Notifications held yesterday',
        body: Object.entries(c)
          .map(([k, v]) => `${v} × ${k}`)
          .join(', '),
        dedupeKey: 'b8held:' + u + ':' + today,
      });
      list.forEach(h => H.update(h.id, { released: true }));
      sent++;
    }
    return { digests: sent };
  },
  extra: ctx => {
    const H = b8t(ctx)('held_notifications');
    const m = new Map();
    for (const h of H.all()) {
      const x = m.get(h.day) || { day: h.day, ppl: new Set(), held: 0, released: 0 };
      x.ppl.add(h.userId);
      x.held++;
      if (h.released) x.released++;
      m.set(h.day, x);
    }
    return {
      held: [...m.values()]
        .map(x => ({ day: x.day, people: x.ppl.size, held: x.held, released: x.released }))
        .sort((a, b) => b.day.localeCompare(a.day)),
    };
  },
});
