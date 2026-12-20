// B9-102: several independent live classes run side by side; nothing from one may appear in another (LC-571, LC-559, LC-560).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall, quantile } from '../../../lib/b9.js';
export default drillSvc({
  id: 'independent-classes-isolation-drill',
  code: 'B9-102',
  order: 2102,
  path: '/api/v1/b9/proof/class-isolation',
  closes: {
    'LC-571': [
      'P',
      'Six simultaneous classes of four students each driven over HTTP in one process; real media and several machines are not tested',
    ],
    'LC-559': ['P', 'Capacity of many simultaneous independent sessions measured for the API layer only'],
    'LC-560': [
      'B',
      'Chat and seats of one class proved invisible to students of another under concurrent load',
    ],
  },
  name: 'Independent-classes isolation drill: six classes at once, nothing leaks between them',
  summary:
    'Creates six drill classes, each with its own students, and has all 24 students join and post a uniquely marked chat message at the same time. Afterwards each class must hold exactly its own students and messages, no marker may appear in any other class, a student asking for another class’s chat must be refused, and the 95th-percentile request time is reported against a 2-second budget.',
  async run(ctx, r, chk) {
    const ext = n => 'ST' + String(n).padStart(3, '0');
    const groups = [0, 1, 2, 3, 4, 5].map(i => [i + 1, i + 7, i + 13, i + 19].map(ext));
    const ds = groups.map((g, i) => drillLive(ctx, { students: [], title: 'DRILL isolation ' + i }));
    const toks = groups.map(g => g.map(e => tokenFor(ctx, e)));
    const times = [];
    try {
      const joins = [];
      ds.forEach((d, i) =>
        toks[i].forEach(t =>
          joins.push(
            selfCall(ctx, t, 'POST', `/api/v1/sessions/${d.session.id}/join`, { ackRecording: true }),
          ),
        ),
      );
      const jr = await Promise.all(joins);
      jr.forEach(x => times.push(x.ms));
      const joined = jr.filter(x => x.status === 200).length;
      chk('all 24 students admitted to their own class', 24, joined, joined === 24);
      const posts = [];
      ds.forEach((d, i) =>
        toks[i].forEach((t, k) =>
          posts.push(
            selfCall(ctx, t, 'POST', `/api/v1/sessions/${d.session.id}/chat`, { text: `marker-${i}-${k}` }),
          ),
        ),
      );
      const pr = await Promise.all(posts);
      pr.forEach(x => times.push(x.ms));
      chk(
        'all 24 chat posts accepted',
        24,
        pr.filter(x => x.status === 200).length,
        pr.every(x => x.status === 200),
      );
      ds.forEach((d, i) => {
        const seats = ctx.seats.occupied(d.session.id);
        chk(`class ${i}: seats (lead + 4)`, 5, seats, seats === 5);
        const msgs = ctx.db
          .t('chat')
          .where(c => c.sessionId === d.session.id && c.kind === 'msg')
          .map(c => c.text);
        const own = msgs.filter(m => m.startsWith(`marker-${i}-`)).length,
          foreign = msgs.filter(m => m.startsWith('marker-') && !m.startsWith(`marker-${i}-`)).length;
        chk(
          `class ${i}: own messages / foreign messages`,
          '4 / 0',
          `${own} / ${foreign}`,
          own === 4 && foreign === 0,
        );
      });
      const x = await selfCall(ctx, toks[0][0], 'GET', `/api/v1/sessions/${ds[3].session.id}/chat`);
      chk('a student of class 0 cannot read the chat of class 3', '403', x.status, x.status === 403);
      const p95 = quantile(times, 0.95);
      chk('95th-percentile request time (ms)', '< 2000', Math.round(p95), p95 < 2000);
    } finally {
      ds.forEach(d => drillEnd(ctx, d.session.id));
    }
  },
});
