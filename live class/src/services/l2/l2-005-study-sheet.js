// L2-005: a study sheet for one class, built only from what the learner is already allowed to see:
// the learning outcomes and which ones were covered, the agenda, the shared notes, definitions found in the
// shared notes, the learner's own attendance and quiz marks, and the recordings that can be played.
import { learnerService, needSessionView } from '../../lib/l2.js';

const DEFINE = /^(.{2,70}?)\s+(?:is|are|means|refers to|is defined as|are defined as)\s+(.{8,300})$/i;
const COLON = /^([^:]{2,60}):\s+(.{8,300})$/;
const DASH = /^([^-–—]{2,60})\s[-–—]\s(.{8,300})$/;

// Pull "term: definition" style lines and "X is Y" sentences out of shared notes. Pure, so it can be tested.
export function extractDefinitions(text, limit = 40) {
  const seen = new Set();
  const out = [];
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => l.replace(/^[\s>*#\d.)-]+/, '').trim())
    .filter(Boolean);
  const candidates = [];
  for (const line of lines) {
    const hard = COLON.exec(line) || DASH.exec(line);
    if (hard) candidates.push({ term: hard[1], definition: hard[2], strong: true });
    else for (const s of line.match(/[^.!?]+[.!?]?/g) || []) candidates.push({ s: s.trim() });
  }
  for (const c of candidates) {
    let term = c.term;
    let definition = c.definition;
    if (!term) {
      const m = DEFINE.exec(c.s || '');
      if (!m) continue;
      term = m[1];
      definition = m[2];
      if (
        term.split(/\s+/).length > 6 ||
        /^(this|that|it|there|which|who|what|he|she|they|we|you|i)\b/i.test(term)
      )
        continue;
    }
    term = term
      .replace(/^(the|a|an)\s+/i, '')
      .replace(/[*_`]/g, '')
      .trim();
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    out.push({
      term: term[0].toUpperCase() + term.slice(1),
      definition: definition.replace(/[*_`]/g, '').replace(/[.]*$/, '.').trim(),
    });
    if (out.length >= limit) break;
  }
  return out.sort((a, b) => a.term.localeCompare(b.term));
}

export default learnerService({
  id: 'l2-study-sheet',
  code: 'L2-005',
  order: 7005,
  text: 'Study sheet per class: outcomes covered, agenda, shared notes, definitions, own attendance and quiz marks, playable recordings',
  routes(ctx) {
    ctx.route('GET', '/api/v1/learner/sessions/:sid/study', { need: 'any', roles: ['student'] }, r => {
      const view = needSessionView(ctx, r.user, r.params.sid);
      const session = ctx.db.t('sessions').get(view.id);
      const cls = ctx.db.t('classes').get(session.classId);
      const sstate = key => ctx.db.t('sstate').get(`${view.id}:${key}`)?.v;
      const done = new Set(sstate('outcomes')?.done || []);
      const shared = sstate('sharednotes') || { text: '', version: 0 };
      const agenda = sstate('agenda') || { items: [] };
      const ended = ['ended', 'archived'].includes(session.status);

      const att = ctx.db.t('attendance').find(a => a.sessionId === view.id && a.userId === r.user.id);
      const quizzes = ctx.db
        .t('quizzes')
        .where(q => q.sessionId === view.id && q.status !== 'draft')
        .map(q => {
          const a = ctx.db.t('quiz_attempts').find(x => x.quizId === q.id && x.userId === r.user.id);
          return {
            id: q.id,
            title: q.title,
            status: q.status,
            attempted: !!a?.submittedAt,
            score: a?.submittedAt ? (a.score ?? null) : null,
            max: a?.submittedAt ? (a.max ?? null) : null,
          };
        });
      const recordings = ctx.db
        .t('recordings')
        .where(x => x.sessionId === view.id && x.state === 'complete')
        .map(x => ({
          id: x.id,
          durationSec: x.durationMs ? Math.round(x.durationMs / 1000) : null,
          playable: !!ctx.replay?.allowed?.(session, cls, r.user, { relation: view.relation || 'student' })
            .ok,
        }));

      return {
        session: {
          id: view.id,
          title: view.title,
          cohortId: view.cohortId,
          plannedStart: view.plannedStart,
          status: session.status,
          ended,
        },
        outcomes: (cls.outcomes || []).map((text, index) => ({ index, text, covered: done.has(index) })),
        agenda: (agenda.items || []).map(i => ({
          id: i.id,
          title: i.title,
          minutes: i.minutes ?? null,
          done: !!(i.done || i.doneAt),
        })),
        sharedNotes: { text: shared.text || '', version: shared.version || 0 },
        glossary: extractDefinitions(shared.text),
        attendance: att
          ? {
              status: ctx.kit.statusOf(att),
              attendedMin: Math.round((att.computed?.attendedMs || 0) / 60000),
            }
          : null,
        quizzes,
        recordings,
      };
    });
  },
});
