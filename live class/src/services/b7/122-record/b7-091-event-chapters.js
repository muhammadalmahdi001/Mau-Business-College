// B7-091: chapters for a replay built from what happened in the class — polls, quizzes, breaks — at their offsets from the recording start.
import { svc, get, tbl } from '../../../lib/b7.js';
export default svc({
  id: 'event-chapters',
  code: 'B7-091',
  group: 'record7',
  order: 962,
  scope: 'session',
  who: ['member'],
  name: 'Replay event chapters: polls, quizzes and breaks placed on the recording timeline',
  summary:
    'Offsets are measured from the recording’s start time. Polls and quizzes appear at the moment they were opened, breaks at pause and resume. Events before the recording began or after it ended are left out. Chapter titles come from the poll or quiz titles the trainer wrote.',
  actions: [
    get(
      'Chapters',
      '/api/v1/sessions/:sid/b7/recordings/:rid/event-chapters',
      tbl('chapters', 'at|At', 'kind|Kind', 'title|Title'),
      {
        auto: false,
        who: ['member'],
        fields: [{ name: 'rid', label: 'Recording', ref: 'recordings', optional: false }],
      },
    ),
  ],
  init(ctx) {
    const fmt = s => {
      const m = Math.floor(s / 60),
        x = s % 60;
      return `${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b7/recordings/:rid/event-chapters', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      const t0 = rec.startedAt,
        end = rec.startedAt + (rec.durationMs || 6 * 3600000);
      const ev = [];
      for (const p of ctx.db.t('polls').where(p => p.sessionId === r.session.id))
        ev.push({ t: p.openedAt || p.createdAt, kind: 'poll', title: p.title });
      for (const q of ctx.db
        .t('quizzes')
        .where(q => q.sessionId === r.session.id && q.status !== 'draft' && !q.drill))
        ev.push({ t: q.openedAt || q.createdAt, kind: 'quiz', title: q.title });
      for (const h of ctx.db
        .t('sm_history')
        .where(h => h.sessionId === r.session.id && ['paused', 'live'].includes(h.to) && h.from)) {
        if (h.to === 'paused') ev.push({ t: h.ts, kind: 'break', title: 'Class paused' });
        else if (h.from === 'paused') ev.push({ t: h.ts, kind: 'break', title: 'Class resumed' });
      }
      const chapters = ev
        .filter(e => e.t >= t0 && e.t <= end)
        .sort((a, b) => a.t - b.t)
        .map(e => ({
          offsetSec: Math.round((e.t - t0) / 1000),
          at: fmt(Math.round((e.t - t0) / 1000)),
          kind: e.kind,
          title: e.title,
        }));
      return { chapters };
    });
  },
});
