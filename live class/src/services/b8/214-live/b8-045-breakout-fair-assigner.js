// B8-045: splits the active students of a live class into groups that repeat as few earlier pairings as possible (greedy placement plus swap improvement).
import { multi, sget, act } from '../../../lib/b8.js';
export const fairGroups = (ids, k, past) => {
  const pair = (a, b) => past.get(a < b ? a + '|' + b : b + '|' + a) || 0;
  const cap = Math.ceil(ids.length / k);
  const G = Array.from({ length: k }, () => []);
  const order = [...ids].sort();
  for (const u of order) {
    let best = -1,
      bc = Infinity;
    G.forEach((g, i) => {
      if (g.length >= cap) return;
      const c = g.reduce((s, m) => s + pair(u, m), 0) * 100 + g.length;
      if (c < bc) {
        bc = c;
        best = i;
      }
    });
    G[best].push(u);
  }
  const cost = () =>
    G.reduce((s, g) => {
      let c = 0;
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) c += pair(g[i], g[j]);
      return s + c;
    }, 0);
  let cur = cost(),
    improved = true,
    n = 0;
  while (improved && n++ < 20) {
    improved = false;
    for (let a = 0; a < k; a++)
      for (let b = a + 1; b < k; b++)
        for (let i = 0; i < G[a].length; i++)
          for (let j = 0; j < G[b].length; j++) {
            [G[a][i], G[b][j]] = [G[b][j], G[a][i]];
            const c = cost();
            if (c < cur) {
              cur = c;
              improved = true;
            } else [G[a][i], G[b][j]] = [G[b][j], G[a][i]];
          }
  }
  return { groups: G, repeats: cur };
};
const build = (ctx, r, sid, k) => {
  const s = ctx.kit.session(sid);
  const cid = s.classId;
  const past = new Map();
  const by = new Map();
  for (const h of ctx.db.t('breakout_history').where(h => h.type === 'assigned')) {
    const hs = ctx.db.t('sessions').get(h.sessionId);
    if (hs?.classId !== cid) continue;
    const key = h.sessionId + '|' + h.room;
    (by.get(key) || by.set(key, []).get(key)).push(h.userId);
  }
  for (const l of by.values())
    for (let i = 0; i < l.length; i++)
      for (let j = i + 1; j < l.length; j++) {
        const k2 = l[i] < l[j] ? l[i] + '|' + l[j] : l[j] + '|' + l[i];
        past.set(k2, (past.get(k2) || 0) + 1);
      }
  const ids = ctx.kit.membersOf(sid, m => m.role === 'student' && m.state === 'active').map(m => m.userId);
  if (ids.length < 2) throw new ctx.HttpError(409, 'need_2_active_students');
  if (k < 2 || k > Math.min(10, ids.length)) throw new ctx.HttpError(400, 'groups_out_of_range');
  return { s, ids, ...fairGroups(ids, k, past) };
};
export default multi({
  id: 'breakout-fair-assigner',
  code: 'B8-045',
  group: 'live8',
  order: 1303,
  scope: 'session',
  who: ['teaching'],
  name: 'Fair breakout assigner: new groupings that avoid repeating earlier pairs',
  summary:
    'Counts how often each pair of students shared a breakout room in earlier sessions of the same class, places students greedily where they have met least, then swaps members between groups while the number of repeated pairs falls. Sizes differ by at most one. Preview shows the groups; Apply opens the rooms the same way the breakout panel does.',
  actions: [
    sget(
      'Preview groups',
      '/api/v1/sessions/:sid/b8/breakout-groups',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'room', label: 'Room' },
          { key: 'members', label: 'Members' },
        ],
        note: 'summary',
      },
      {
        auto: false,
        who: ['teaching'],
        fields: [{ name: 'groups', label: 'Number of groups', type: 'number', default: 4 }],
      },
    ),
    act(
      'apply',
      'Open these rooms',
      'POST',
      '/api/v1/sessions/:sid/b8/breakout-groups',
      { type: 'kv', path: 'result' },
      {
        who: ['teaching'],
        fields: [{ name: 'groups', label: 'Number of groups', type: 'number', default: 4 }],
        confirm: 'Open breakout rooms now?',
      },
    ),
  ],
  routes(ctx) {
    const rows = g =>
      g.groups.map((m, i) => ({
        room: 'Room ' + (i + 1),
        members: m.map(u => ctx.kit.userName(u)).join(', '),
      }));
    ctx.route('GET', '/api/v1/sessions/:sid/b8/breakout-groups', { need: 'teaching' }, r => {
      const g = build(ctx, r, r.session.id, Math.round(Number(r.query.groups) || 4));
      return {
        rows: rows(g),
        repeatedPairs: g.repeats,
        summary: `${g.groups.length} groups, ${g.repeats} repeated pairing(s).`,
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b8/breakout-groups', { need: 'teaching' }, r => {
      const g = build(ctx, r, r.session.id, Math.round(Number(r.body?.groups) || 4));
      const st = ctx.sstate(r.session.id, 'breakouts', { rooms: [] });
      st.rooms = g.groups.map((members, i) => ({ id: 'room' + (i + 1), name: 'Room ' + (i + 1), members }));
      ctx.save();
      for (const room of st.rooms)
        for (const u of room.members) {
          ctx.db.t('breakout_history').insert({
            sessionId: r.session.id,
            type: 'assigned',
            ts: Date.now(),
            userId: u,
            room: room.id,
            actor: r.user.id,
          });
          ctx.rt.publish(
            r.session.id,
            'breakout.assigned',
            { room: room.id, name: room.name, members: room.members },
            { to: [u] },
          );
        }
      ctx.rt.publish(r.session.id, 'breakout.state', { active: true });
      ctx.log.audit(r, 'breakout.started', { rooms: st.rooms.length, by: 'B8-045' });
      return { result: { rooms: st.rooms.length, repeatedPairs: g.repeats } };
    });
  },
});
