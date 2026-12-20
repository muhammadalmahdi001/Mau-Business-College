// B5-029: one merged, time-ordered event timeline for a class: joins, admissions, polls, quizzes, announcements, questions and screen shares.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'session-timeline',
  code: 'B5-029',
  group: 'live2',
  scope: 'session',
  order: 334,
  who: ['staff'],
  name: 'Session timeline: merged event log of everything that happened',
  summary:
    'Merges membership events, polls, quizzes, announcements, student questions and screen-share ledger rows into a single chronological list (latest 300) with a count per kind. Optionally filter by kind.',
  actions: [
    get(
      'Timeline',
      '/api/v1/sessions/:sid/b5/timeline',
      tbl('rows', 'ts|When|time', 'kind|Kind', 'what|What'),
      { auto: true, fields: [{ name: 'kind', label: 'Kind (optional)', type: 'text', optional: true }] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/timeline', { need: 'staff' }, r => {
      const sid = r.session.id;
      const T = n => ctx.db.t(n);
      const ev = [];
      for (const e of T('mevents').where(e => e.sessionId === sid))
        ev.push({ ts: e.ts, kind: 'member', what: `${ctx.kit.userName(e.userId)} — ${e.type}` });
      for (const p of T('polls').where(p => p.sessionId === sid))
        ev.push({ ts: p.createdAt, kind: 'poll', what: `Poll “${p.title}” (${p.status})` });
      for (const q of T('quizzes').where(q => q.sessionId === sid))
        ev.push({ ts: q.createdAt, kind: 'quiz', what: `Quiz “${q.title}” (${q.status})` });
      for (const c of T('chat').where(c => c.sessionId === sid && c.kind === 'announce' && !c.deleted))
        ev.push({ ts: c.ts, kind: 'announcement', what: String(c.text).slice(0, 100) });
      for (const q of T('questions').where(q => q.sessionId === sid))
        ev.push({ ts: q.createdAt, kind: 'question', what: `${q.name}: ${String(q.text).slice(0, 80)}` });
      for (const x of T('b5_share_ledger').where(x => x.sessionId === sid))
        ev.push({
          ts: x.startedAt,
          kind: 'screen share',
          what: `${ctx.kit.userName(x.userId)} started sharing`,
        });
      const counts = {};
      for (const e of ev) counts[e.kind] = (counts[e.kind] || 0) + 1;
      const f = r.query.kind ? ev.filter(e => e.kind === r.query.kind) : ev;
      const rows = f
        .filter(e => e.ts)
        .sort((a, b) => a.ts - b.ts)
        .slice(-300);
      return { counts, total: ev.length, rows };
    });
  },
});
