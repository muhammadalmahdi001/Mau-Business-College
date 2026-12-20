// B4-100: builds the per-student quiz-result payload the college portal would ingest (equal-weight quizzes, optional drop-lowest, attendance %), with a content checksum for idempotent delivery.
import crypto from 'node:crypto';
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'grade-passback-payload',
  code: 'B4-100',
  group: 'integration2',
  order: 351,
  who: ['trainer', 'admin'],
  st: 'P',
  limit:
    'builds and checksums the payload only; delivery to the real portal and its grade schema are not verified',
  name: 'Grade passback payload: normalised quiz result and attendance per student with checksum',
  summary:
    'For a cohort: each student’s quiz percentages (all closed quizzes of its classes) averaged with equal weight after dropping the lowest N, plus attendance %. Output uses the portal external id, a schema tag and a SHA-256 of the canonical content so the portal can detect duplicates. Advisory marks only, staff review before sending.',
  actions: [
    get(
      'Build payload',
      '/api/v1/b4/integration/grade-payload',
      tbl(
        'students',
        'externalId|Portal id',
        'quizPct|Quiz %|pct',
        'counted|Quizzes counted',
        'dropped|Dropped',
        'attendancePct|Attendance|pct',
      ),
      { fields: [F.cohort({}), F.num('dropLowest', 'Drop lowest N quizzes', 0)], note: 'checksumNote' },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    const canon = o => JSON.stringify(o, Object.keys(o).sort());
    ctx.route(
      'GET',
      '/api/v1/b4/integration/grade-payload',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', dropLowest: 'int:0..10?' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const sids = new Set(M.sessions.map(s => s.id));
        const per = new Map();
        for (const a of ctx.db
          .t('quiz_attempts')
          .where(a => a.submittedAt && a.max > 0 && sids.has(a.sessionId))) {
          const q = ctx.db.t('quizzes').get(a.quizId);
          if (q?.status !== 'closed') continue;
          (per.get(a.userId) || per.set(a.userId, []).get(a.userId)).push((100 * a.score) / a.max);
        }
        const rows = D.students(b.cohortId)
          .map(u => {
            const v = [...(per.get(u) || [])].sort((x, y) => x - y);
            const drop = Math.min(b.dropLowest || 0, Math.max(0, v.length - 1));
            const keep = v.slice(drop);
            return {
              externalId: ctx.kit.user(u).externalId,
              quizPct: keep.length ? stats.round(stats.mean(keep), 1) : null,
              counted: keep.length,
              dropped: drop,
              attendancePct: M.rate(u).pct,
            };
          })
          .sort((a, c) => a.externalId.localeCompare(c.externalId));
        const body = {
          schema: 'measur.live.results.v1',
          cohortId: b.cohortId,
          dropLowest: b.dropLowest || 0,
          students: rows,
        };
        const sum = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
        ctx.kit.audit(
          'b4.grade_payload.built',
          { cohortId: b.cohortId, students: rows.length, sha256: sum },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return {
          students: rows,
          payload: { ...body, sha256: sum },
          checksumNote: `Payload SHA-256 ${sum.slice(0, 16)}… (same inputs give the same checksum).`,
        };
      },
    );
  },
});
