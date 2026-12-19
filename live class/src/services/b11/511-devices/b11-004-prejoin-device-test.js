// B11-004: pre-join device test: the page measures, the server judges and records, the trainer sees who is not ready (LC-094).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { prejoinVerdict, mediaSupport } from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'prejoin-device-test',
  code: 'B11-004',
  group: 'devices11',
  order: 4104,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-prejoin-test.js',
  limit:
    'TEST IN BROWSER: run the full pre-join test on a laptop and a phone: microphone meter moves, camera preview shows, tone is heard, verdict appears and is saved.',
  closes: {
    'LC-094': [
      'K',
      'Pre-join test combines microphone, camera, speaker and network results into one verdict that is stored; the measurement needs real devices',
    ],
  },
  name: 'Pre-join device test: one verdict from microphone, camera, speaker and network',
  summary:
    'Combines the four measurements into ready / not ready with plain reasons and a recommendation to join with audio only when the camera or network is the problem. Results are stored so the trainer can see who is not ready before the class starts.',
  actions: [
    sget(
      'Who is not ready',
      '/api/v1/sessions/:sid/b11/prejoin-status',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'ready', label: 'Ready' },
          { key: 'issues', label: 'Problems' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/sessions/:sid/b11/prejoin-test', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        mic: 'obj?',
        camera: 'obj?',
        speaker: 'obj?',
        network: 'obj?',
        caps: 'obj?',
      });
      const verdict = prejoinVerdict({
        mic: b.mic,
        camera: b.camera,
        speaker: b.speaker,
        network: b.network,
        support: b.caps ? mediaSupport(b.caps) : undefined,
      });
      const rows = T('prejoin_tests');
      const prev = rows.find(x => x.sid === r.session.id && x.userId === r.user.id);
      const rec = {
        sid: r.session.id,
        userId: r.user.id,
        ready: verdict.ready,
        issues: verdict.issues.map(i => i.code),
        warnings: verdict.warnings.map(i => i.code),
        ts: Date.now(),
      };
      if (prev) rows.update(prev.id, rec);
      else rows.insert(rec);
      return { result: verdict };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/prejoin-status', { need: 'staff' }, r => {
      const have = new Map(
        T('prejoin_tests')
          .where(x => x.sid === r.session.id)
          .map(x => [x.userId, x]),
      );
      const ids = ctx.kit
        .cohortUserIds(r.cls.cohortId)
        .filter(id => ctx.db.t('users').get(id)?.role === 'student');
      return {
        result: {
          rows: ids.map(id => {
            const t = have.get(id);
            return {
              userId: id,
              name: ctx.kit.userName(id),
              tested: !!t,
              ready: t ? t.ready : null,
              issues: t ? t.issues.join(', ') : 'not tested',
            };
          }),
        },
      };
    });
  },
});
