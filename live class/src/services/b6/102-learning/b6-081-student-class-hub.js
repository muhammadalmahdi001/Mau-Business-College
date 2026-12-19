// B6-081: one page of answers for a student about one class: when it is, whether it is live, what to read first, which polls and quizzes they have answered and which recordings and transcripts they may open.
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'student-class-hub',
  code: 'B6-081',
  group: 'learn6',
  order: 740,
  scope: 'session',
  who: ['member'],
  name: 'Student class hub: schedule, materials, my answers and replays in one view',
  closes: {
    'LC-473': [
      'P',
      'One-view class hub for the student built on existing data; no new pages beyond this view',
    ],
    'LC-477': ['P', 'Hub lists the student’s own answers and available replays'],
  },
  st: 'P',
  limit:
    'Aggregates data the system already holds. Homework, grades and lessons that live in the main portal are not included until the portal integration provides them.',
  summary:
    'Returns only what the signed-in person may see: published materials for their audience, polls with their own answered state, recordings that the access policy lets them replay and transcript languages available. Staff see the same view for the whole class.',
  actions: [get('Class hub', '/api/v1/sessions/:sid/b6/hub', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b6/hub', { need: 'member' }, r => {
      const s = r.session,
        c = ctx.db.t('classes').get(s.classId) || {};
      const staff = ctx.rbac.isStaff(r);
      const mats = ctx.db
        .t('materials')
        .where(
          m =>
            m.sessionId === s.id &&
            m.status === 'published' &&
            (staff || m.audience === 'all' || m.audience === r.member.role),
        )
        .map(m => ({
          id: m.id,
          title: m.title,
          version: m.currentVersion,
          updatedAt: m.versions[m.versions.length - 1]?.at,
        }));
      const polls = ctx.db
        .t('polls')
        .where(p => p.sessionId === s.id && (staff || p.status !== 'draft'))
        .map(p => ({
          id: p.id,
          title: p.title,
          status: p.status,
          answered: !!ctx.db
            .t('poll_responses')
            .find(x => x.pollId === p.id && (x.userId === r.user.id || x.anonKey === r.user.id)),
        }));
      const recs = ctx.db
        .t('recordings')
        .where(x => x.sessionId === s.id && x.state === 'complete')
        .filter(x => staff || ctx.kit.canReplay?.(r.user, x) !== false)
        .map(x => ({
          id: x.id,
          durationMs: x.durationMs,
          transcripts: ctx.db
            .t('captions')
            .where(k => k.recordingId === x.id && !k.disposed)
            .map(k => k.lang),
        }));
      return {
        class: {
          title: c.title,
          status: s.status,
          plannedStart: s.plannedStart,
          plannedEnd: s.plannedEnd,
          lead: ctx.kit.userName(s.substituteLeadId || c.leadId),
        },
        materials: mats,
        polls,
        recordings: recs,
        answered: polls.filter(p => p.answered).length,
        role: r.member.role,
      };
    });
  },
});
