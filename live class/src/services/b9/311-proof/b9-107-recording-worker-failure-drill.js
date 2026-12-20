// B9-107: the browser’s recorder dies part-way: the recording is marked failed or incomplete, never complete, and the failure is in the ledger (LC-577).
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
  id: 'recording-worker-failure-drill',
  code: 'B9-107',
  order: 2107,
  path: '/api/v1/b9/proof/recording-failure',
  closes: {
    'LC-577': [
      'P',
      'Recorder death simulated through the failure and finalise APIs; a real MediaRecorder crash is not driven',
    ],
  },
  name: 'Recording-worker failure drill: a half-recorded class is never called complete',
  summary:
    'Recording A uploads chunk 0 of 3 and then the recorder reports failure. Recording B uploads chunk 0 of 3 and the lead finalises with 3 expected: the server must see the two missing chunks. Neither may end as “complete”; the failure of A must be in the ledger; a failure report after a genuinely complete recording must be refused (409) so a late error cannot overwrite good evidence.',
  async run(ctx, r, chk) {
    const dA = drillLive(ctx, { students: [], title: 'DRILL recorder A' }),
      dB = drillLive(ctx, { students: [], title: 'DRILL recorder B' });
    const tr = tokenFor(ctx, 'TR001');
    try {
      await diskGuardOff(ctx, async () => {
        const run = async d => {
          const sid = d.session.id;
          const s = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/start`, {
            ackRecording: true,
          });
          const rid = s.body?.recording?.id;
          await putChunk(ctx, tr, sid, rid, 0, Buffer.from('only-chunk'));
          return { sid, rid };
        };
        const A = await run(dA);
        const n0 = ctx.audit.read().length;
        const fa = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${A.sid}/recordings/${A.rid}/failure`, {
          reason: 'recorder crashed (drill)',
        });
        chk('failure report accepted', 200, fa.status, fa.status === 200);
        chk(
          'recording A is failed',
          'failed',
          ctx.db.t('recordings').get(A.rid).state,
          ctx.db.t('recordings').get(A.rid).state === 'failed',
        );
        chk(
          'failure is in the ledger',
          'recording.failed',
          ctx.audit
            .read()
            .slice(n0)
            .map(e => e.type)
            .find(t => t === 'recording.failed') || 'missing',
          ctx.audit
            .read()
            .slice(n0)
            .some(e => e.type === 'recording.failed'),
        );
        const B = await run(dB);
        await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${B.sid}/recording/stop`, {});
        const fb = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${B.sid}/recordings/${B.rid}/finalize`, {
          totalChunks: 3,
          durationMs: 3000,
        });
        chk(
          'recording B with missing chunks is not complete',
          'incomplete',
          fb.body?.state,
          fb.body?.state !== 'complete',
        );
        chk(
          'the two missing chunks are named',
          '[1,2]',
          JSON.stringify(fb.body?.missing),
          JSON.stringify(fb.body?.missing) === '[1,2]',
        );
        const C = await run(dA);
        await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${C.sid}/recording/stop`, {});
        const fc = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${C.sid}/recordings/${C.rid}/finalize`, {
          totalChunks: 1,
          durationMs: 1000,
        });
        chk('control recording completes', 'complete', fc.body?.state, fc.body?.state === 'complete');
        const late = await selfCall(
          ctx,
          tr,
          'POST',
          `/api/v1/sessions/${C.sid}/recordings/${C.rid}/failure`,
          { reason: 'late error (drill)' },
        );
        chk('late failure report after completion is refused', 409, late.status, late.status === 409);
        chk(
          'completed recording still complete',
          'complete',
          ctx.db.t('recordings').get(C.rid).state,
          ctx.db.t('recordings').get(C.rid).state === 'complete',
        );
      });
    } finally {
      drillEnd(ctx, dA.session.id);
      drillEnd(ctx, dB.session.id);
    }
  },
});
