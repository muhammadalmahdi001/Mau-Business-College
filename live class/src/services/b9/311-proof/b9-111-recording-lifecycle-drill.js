// B9-111: legal and illegal recording state transitions over HTTP (LC-598).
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
  id: 'recording-lifecycle-drill',
  code: 'B9-111',
  order: 2111,
  path: '/api/v1/b9/proof/recording-lifecycle',
  closes: {
    'LC-598': [
      'B',
      'Start, double start, stop, finalise, repeat finalise, verify, upload after completion and late failure are checked for the right answers',
    ],
  },
  name: 'Recording lifecycle drill: every legal and illegal step gets the right answer',
  summary:
    'One recording is walked through its life: start; a second start while recording (must be refused); stop twice (second refused); finalise with the right chunk count (complete, with a hash); finalise again (same hash, no change); verify (hash matches); a student trying to start or stop (refused); another upload after completion (refused); and a late failure report (refused). Each step must give the expected status.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL recording lifecycle' });
    const sid = d.session.id,
      tr = tokenFor(ctx, 'TR001'),
      st = tokenFor(ctx, 'ST004');
    const P = (t, p, b) => selfCall(ctx, t, 'POST', `/api/v1/sessions/${sid}${p}`, b);
    try {
      await diskGuardOff(ctx, async () => {
        await P(st, '/join', { ackRecording: true });
        const sx = await P(st, '/recording/start', { ackRecording: true });
        chk('a student cannot start a recording', '403', sx.status, sx.status === 403);
        const s1 = await P(tr, '/recording/start', { ackRecording: true });
        const rid = s1.body?.recording?.id;
        chk('lead starts a recording', 200, s1.status, s1.status === 200 && !!rid);
        const s2 = await P(tr, '/recording/start', { ackRecording: true });
        chk('second start while recording is refused', '409', s2.status, s2.status === 409);
        const u = await putChunk(ctx, tr, sid, rid, 0, Buffer.from('lifecycle-bytes'));
        chk('chunk upload while recording', 200, u.status, u.status === 200);
        const sy = await P(st, '/recording/stop', {});
        chk('a student cannot stop it', '403', sy.status, sy.status === 403);
        const p1 = await P(tr, '/recording/stop', {});
        chk('lead stops it', 200, p1.status, p1.status === 200);
        const p2 = await P(tr, '/recording/stop', {});
        chk('second stop is refused', '409', p2.status, p2.status === 409);
        const f1 = await P(tr, `/recordings/${rid}/finalize`, { totalChunks: 1, durationMs: 1000 });
        chk(
          'finalise with all chunks is complete',
          'complete',
          f1.body?.state,
          f1.body?.state === 'complete',
        );
        const f2 = await P(tr, `/recordings/${rid}/finalize`, { totalChunks: 1, durationMs: 1000 });
        chk(
          'repeat finalise keeps the same hash',
          f1.body?.sha256?.slice(0, 12),
          f2.body?.sha256?.slice(0, 12),
          f2.body?.sha256 === f1.body?.sha256,
        );
        const v = await P(tr, `/recordings/${rid}/verify`, {});
        chk('verification matches the stored hash', true, v.body?.ok, v.body?.ok === true);
        const late = await putChunk(ctx, tr, sid, rid, 1, Buffer.from('too-late'));
        chk('upload after completion is refused', '>= 400', late.status, late.status >= 400);
        const lf = await P(tr, `/recordings/${rid}/failure`, { reason: 'late (drill)' });
        chk('late failure report is refused', 409, lf.status, lf.status === 409);
        chk(
          'recording stays complete',
          'complete',
          ctx.db.t('recordings').get(rid).state,
          ctx.db.t('recordings').get(rid).state === 'complete',
        );
      });
    } finally {
      drillEnd(ctx, sid);
    }
  },
});
