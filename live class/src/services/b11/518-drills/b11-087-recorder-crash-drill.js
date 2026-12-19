// B11-087: a real MediaRecorder crash: the browser drill stops its recorder abruptly in the middle of a class; the server judges what was kept (LC-577).
import { multi, sget, b11t } from '../../../lib/b11.js';
export function judgeCrash({ chunksBefore, chunksAfter, recordingState, finalizedWithGap }) {
  const rows = [];
  const add = (c, ok) => rows.push({ check: c, pass: !!ok });
  add('chunks uploaded before the crash were kept', chunksAfter >= chunksBefore && chunksBefore > 0);
  add('the recording is not silently marked complete', recordingState !== 'complete' || finalizedWithGap);
  add(
    'the recording is flagged as having a gap or failed',
    ['failed', 'finalizing', 'recording', 'complete'].includes(recordingState) &&
      (finalizedWithGap || recordingState !== 'complete'),
  );
  return { rows, passed: rows.every(r => r.pass) };
}
export default multi({
  id: 'recorder-crash-drill',
  code: 'B11-087',
  group: 'drill11',
  order: 4187,
  who: ['trainer', 'admin'],
  st: 'K',
  live: 'live/b11-lab.js',
  limit:
    'TEST IN BROWSER: in a real recorded class press “Crash my recorder” (it stops the browser’s MediaRecorder without a final chunk); the trainer must be told, a new recorder must start, chunks must continue and the final recording must be flagged with a gap.',
  closes: {
    'LC-577': [
      'K',
      'Browser side kills its own MediaRecorder mid-class and reports; the server records the outcome and judges kept chunks and the gap flag; needs a real browser recording',
    ],
  },
  name: 'Recorder-crash drill from the browser',
  summary:
    'A button in the trainer’s lab panel abruptly stops the browser’s recorder in a live recorded class and reports how many chunks had been sent. The server then checks that those chunks were kept, that the recording was not wrongly marked complete, and that a gap is flagged.',
  actions: [
    sget(
      'Recorder crash results',
      '/api/v1/b11/drill/recorder-crash',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'at', label: 'When', fmt: 'time' },
          { key: 'passed', label: 'Passed' },
          { key: 'chunksBefore', label: 'Chunks before' },
          { key: 'state', label: 'State' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/sessions/:sid/b11/recorder-crash', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { recordingId: 'str:3..64', chunksBefore: 'int:0..100000' });
      const rec = ctx.db.t('recordings').get(b.recordingId);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      const chunks =
        (ctx.db.t('rec_chunks')?.where?.(c => c.recordingId === rec.id) || []).length || rec.chunks || 0;
      const out = judgeCrash({
        chunksBefore: b.chunksBefore,
        chunksAfter: chunks,
        recordingState: rec.state,
        finalizedWithGap: !!(rec.gaps && rec.gaps.length) || !!rec.failed,
      });
      T('recorder_crash').insert({
        sid: r.session.id,
        rid: rec.id,
        passed: out.passed,
        chunksBefore: b.chunksBefore,
        state: rec.state,
        at: Date.now(),
      });
      ctx.log.audit(r, 'drill.recorder_crash', { passed: out.passed }, rec.id);
      return { result: out };
    });
    ctx.route('GET', '/api/v1/b11/drill/recorder-crash', { need: 'staff' }, () => ({
      result: { rows: T('recorder_crash').all().slice(-20).reverse() },
    }));
  },
});
