// B5-040: autonomous: builds a factual recap for each finished class (agenda, outcomes, polls, quizzes, answered questions, materials, recording) and tells the roster it is ready.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 5, withinHours: 12 };
export default {
  id: 'class-recap-publisher',
  order: 350,
  group: 'autopilot3',
  codes: { 'B5-040': ['B', 'Class recap publisher: factual recap per finished class, roster notified'] },
  ui: autoUi('class-recap-publisher', {
    title: 'Class recap publisher',
    summary:
      'Shortly after a class ends one recap record is built from what really happened: agenda items done, outcomes ticked, polls and quizzes run, questions answered, published materials and whether a complete recording exists. Students on the roster get one “recap ready” notification; they read it from the class page.',
    def: DEF,
    labels: { afterMin: 'Wait after end (min)', withinHours: 'Only classes ended within (h)' },
    rows: 'recent',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'at', label: 'Built', fmt: 'time' },
      { key: 'polls', label: 'Polls' },
      { key: 'quizzes', label: 'Quizzes' },
      { key: 'answered', label: 'Answered Qs' },
    ],
  }),
  init(ctx) {
    const R = () => ctx.db.t('b5_recaps');
    const T = n => ctx.db.t(n);
    const build = s => {
      const sid = s.id;
      const ag = T('sstate').get(sid + ':agenda')?.v?.items || [];
      const oc = T('sstate').get(sid + ':outcomes')?.v?.done || [];
      const rec = T('recordings').find(x => x.sessionId === sid && x.state === 'complete');
      return {
        sessionId: sid,
        title: ctx.kit.cls(s).title,
        endedAt: s.actualEnd,
        agendaDone: ag.filter(i => i.done).map(i => i.title),
        agendaOpen: ag.filter(i => !i.done).map(i => i.title),
        outcomes: oc.map(d => (typeof d === 'object' ? d.name || d.outcome : d)),
        polls: T('polls').count(p => p.sessionId === sid),
        quizzes: T('quizzes').count(q => q.sessionId === sid),
        answered: T('questions').count(q => q.sessionId === sid && q.status === 'answered'),
        materials: T('materials').count(m => m.sessionId === sid && m.status === 'published'),
        recording: !!rec,
        announcements: T('chat').count(m => m.sessionId === sid && m.kind === 'announce' && !m.deleted),
      };
    };
    ctx.kit.auto('class-recap-publisher', DEF, {
      ranges: { afterMin: '0..240', withinHours: '1..168' },
      title: 'Class recap publisher',
      every: [
        120000,
        c => {
          const now = Date.now();
          let made = 0,
            sent = 0;
          for (const s of ctx.kit.sessionsWhere(
            s =>
              s.status === 'ended' &&
              s.actualEnd &&
              now - s.actualEnd >= c.afterMin * 60000 &&
              now - s.actualEnd <= c.withinHours * 3600000,
          )) {
            if (R().find(x => x.sessionId === s.id)) continue;
            const rec = build(s);
            R().insert(rec);
            made++;
            sent += ctx.notify(
              ctx.kit.rosterOf(s).filter(u => T('users').get(u)?.role === 'student'),
              {
                type: 'b5.recap',
                title: 'Class recap ready',
                body: `Recap of ${rec.title}: ${rec.agendaDone.length} agenda items, ${rec.outcomes.length} outcomes covered${rec.recording ? ', recording available' : ''}.`,
                sessionId: s.id,
                dedupeKey: 'b5recap:' + s.id,
              },
            ).length;
          }
          return { made, sent };
        },
      ],
      extra: r => ({
        recent: R()
          .all()
          .sort((a, b) => b.createdAt - a.createdAt)
          .filter(x => ctx.kit.mineOrAdmin(r, T('sessions').get(x.sessionId)))
          .slice(0, 20)
          .map(x => ({
            title: x.title,
            at: x.createdAt,
            polls: x.polls,
            quizzes: x.quizzes,
            answered: x.answered,
          })),
      }),
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/recap', { need: 'any' }, r => {
      ctx.kit.need(r.access?.allowed, 403, 'forbidden');
      const x = R().find(y => y.sessionId === r.session.id);
      ctx.kit.need(x, 404, 'recap_not_ready');
      return { recap: x };
    });
  },
};
