// B9-112: recordings, captions, transcripts and chapters must not be readable by anonymous callers or students of another cohort (LC-602, LC-610).
import {
  drillSvc,
  drillLive,
  drillEnd,
  tokenFor,
  selfCall,
  diskGuardOff,
  putChunk,
} from '../../../lib/b9.js';
export default drillSvc({
  id: 'recording-access-probe',
  code: 'B9-112',
  order: 2112,
  path: '/api/v1/b9/proof/recording-access',
  closes: {
    'LC-602': [
      'B',
      'Every recording read route refused to anonymous callers and to a student from another cohort',
    ],
    'LC-610': ['B', 'Caption, transcript and chapter routes included in the same probe'],
  },
  name: 'Recording access probe: outsiders get nothing from any recording route',
  summary:
    'A complete recording is created in a drill class. Every GET route under the session’s recordings (list, captions, transcript, chapters, marks and any others found in the route table) is called three ways: without a token, with a student who is not enrolled in the class’s cohort, and with the class’s own staff as a control. Anonymous must get 401, the outsider must get 403 or 404, and the control must not get a server error.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL recording access' });
    const sid = d.session.id,
      tr = tokenFor(ctx, 'TR001');
    const outsiderExt = [
      ...ctx.portal.cohort('C2026-BUS').members,
      ...ctx.portal.cohort('C2026-ICT').members,
    ].find(e => !ctx.portal.isEnrolled(e, d.cls.cohortId));
    const outsider = tokenFor(ctx, outsiderExt);
    if (!outsiderExt) throw new Error('no student outside the drill class cohort exists');
    try {
      await diskGuardOff(ctx, async () => {
        const s = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/start`, {
          ackRecording: true,
        });
        const rid = s.body?.recording?.id;
        await putChunk(ctx, tr, sid, rid, 0, Buffer.from('access-probe'));
        await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/stop`, {});
        await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recordings/${rid}/finalize`, {
          totalChunks: 1,
          durationMs: 1000,
        });
        const routes = ctx.routeTable.filter(
          x =>
            x.method === 'GET' &&
            /^\/api\/v1\/sessions\/:sid\/recordings/.test(x.p) &&
            x.keys.every(k => ['sid', 'rid'].includes(k.name || k)),
        );
        chk('recording read routes found', '>= 4', routes.length, routes.length >= 4);
        for (const x of routes) {
          const p = x.p.replace(':sid', sid).replace(':rid', rid);
          const anon = await fetch(`http://127.0.0.1:${ctx.port}${p}`);
          await anon.arrayBuffer();
          chk(`${x.p}: anonymous`, 401, anon.status, anon.status === 401);
          const o = await selfCall(ctx, outsider, 'GET', p);
          chk(`${x.p}: student of another cohort`, '403 or 404', o.status, [403, 404].includes(o.status));
          const c = await selfCall(ctx, tr, 'GET', p);
          chk(`${x.p}: class staff (control)`, '< 500', c.status, c.status < 500);
        }
      });
    } finally {
      drillEnd(ctx, sid);
    }
  },
});
