// B3-071: picks students to call on with probability that favours those who have participated least; the seed and weights are recorded so the draw is auditable and cannot be accused of favouritism.
import crypto from 'node:crypto';
export default {
  id: 'cold-call-picker',
  order: 143,
  group: 'engagement',
  codes: { 'B3-071': ['B', 'Cold-call picker: fairness-weighted, seeded, recorded draw'] },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Fair cold-call',
    summary:
      'Weight = 1 ÷ (1 + 2 × times already called + interactions ÷ 5). Only students currently in the room are eligible. Seed, weights and result are stored.',
    actions: [
      {
        id: 'pick',
        label: 'Pick student(s)',
        method: 'POST',
        path: '/api/v1/sessions/:sid/cold-call',
        fields: [{ name: 'count', label: 'How many', type: 'number', default: 1 }],
        render: {
          type: 'table',
          rows: 'picked',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'chancePct', label: 'Chance', fmt: 'pct' },
          ],
        },
        note: 'seedNote',
      },
      {
        id: 'log',
        label: 'Past draws',
        method: 'GET',
        path: '/api/v1/sessions/:sid/cold-call',
        fields: [],
        render: {
          type: 'table',
          rows: 'draws',
          cols: [
            { key: 'ts', label: 'When', fmt: 'time' },
            { key: 'picked', label: 'Picked', fmt: 'json' },
            { key: 'seed', label: 'Seed' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_coldcalls');
    const prng = seed => {
      let h = parseInt(seed.slice(0, 8), 16) >>> 0;
      return () => {
        h = (h + 0x6d2b79f5) >>> 0;
        let t = h;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    ctx.route('POST', '/api/v1/sessions/:sid/cold-call', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { count: 'int:1..5?' });
      const sid = r.session.id;
      const calls = new Map();
      for (const d of T().where(x => x.sessionId === sid))
        for (const u of d.pickedIds) calls.set(u, (calls.get(u) || 0) + 1);
      const el = ctx.kit.membersOf(sid, m => m.role === 'student' && m.state === 'active');
      if (!el.length) throw new ctx.HttpError(409, 'no_students_in_room');
      const w = el.map(m => {
        const a = ctx.b3.activity?.of(sid, m.userId) || {};
        const i =
          (a.reactions || 0) +
          (a.hands || 0) +
          ctx.db.t('chat').count(c => c.sessionId === sid && c.userId === m.userId) +
          ctx.db.t('poll_responses').count(x => x.sessionId === sid && x.userId === m.userId);
        return { userId: m.userId, name: m.displayName, w: 1 / (1 + 2 * (calls.get(m.userId) || 0) + i / 5) };
      });
      const seed = crypto.randomBytes(16).toString('hex'),
        rnd = prng(seed),
        pool = [...w],
        picked = [];
      const total0 = pool.reduce((a, x) => a + x.w, 0);
      for (let k = 0; k < Math.min(b.count || 1, pool.length); k++) {
        const t = pool.reduce((a, x) => a + x.w, 0);
        let u = rnd() * t,
          i = 0;
        while (i < pool.length - 1 && u >= pool[i].w) {
          u -= pool[i].w;
          i++;
        }
        picked.push({ ...pool[i], chancePct: Math.round((1000 * pool[i].w) / t) / 10 });
        pool.splice(i, 1);
      }
      T().insert({
        sessionId: sid,
        seed,
        pickedIds: picked.map(x => x.userId),
        picked: picked.map(x => x.name),
        weights: w.map(x => ({ id: x.userId, w: Math.round(x.w * 1000) / 1000 })),
        by: r.user.id,
      });
      ctx.log.audit(r, 'coldcall.drawn', { count: picked.length, seed });
      ctx.rt.publish(
        sid,
        'coldcall.picked',
        { userIds: picked.map(x => x.userId) },
        { to: [...picked.map(x => x.userId), ...ctx.kit.staffIdsOf(r.session)] },
      );
      return {
        picked: picked.map(({ w: _w, ...x }) => x),
        seedNote: `Seed ${seed}. Total weight ${Math.round(total0 * 100) / 100} over ${el.length} students.`,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/cold-call', { need: 'staff' }, r => ({
      draws: T()
        .where(x => x.sessionId === r.session.id)
        .map(x => ({ ts: x.createdAt, picked: x.picked, seed: x.seed })),
    }));
  },
};
