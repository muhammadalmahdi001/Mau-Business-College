// B9-106: recording storage becomes unwritable: uploads fail with a clean error, the server stays healthy, and uploads work again when storage returns (LC-578).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  id: 'storage-unavailable-drill',
  code: 'B9-106',
  order: 2106,
  path: '/api/v1/b9/proof/storage-unavailable',
  closes: {
    'LC-578': [
      'P',
      'Unwritable storage simulated by putting a plain file where the recording folder must be; a real full or unmounted disk is not exercised',
    ],
  },
  name: 'Storage-unavailable drill: a broken recording disk must not break the server',
  summary:
    'A recording is started, then the recording’s storage folder is replaced by a regular file of the same name (so every write fails). A chunk upload must answer with an error status (not hang, not succeed), the health probe must still answer 200, and after the blocking file is removed the same chunk must upload with 200 and the recording must finalise. The blocker is always removed.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL storage unavailable' });
    const sid = d.session.id,
      tr = tokenFor(ctx, 'TR001');
    const orig = ctx.recDir;
    const blocker = path.join(os.tmpdir(), 'lc-b9-106-' + Date.now());
    fs.writeFileSync(blocker, 'x');
    try {
      await diskGuardOff(ctx, async () => {
        const s = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/start`, {
          ackRecording: true,
        });
        const rid = s.body?.recording?.id;
        chk('recording started', 200, s.status, s.status === 200 && !!rid);
        if (!rid) return;
        fs.rmSync(ctx.recDir(rid), { recursive: true, force: true });
        fs.writeFileSync(ctx.recDir(rid), 'blocker');
        const bad = await putChunk(ctx, tr, sid, rid, 0, Buffer.from('chunk-zero'));
        const txt = await bad.text();
        chk('upload to broken storage is refused', '>= 400', bad.status, bad.status >= 400);
        chk(
          'the error is JSON, not a crash page',
          'JSON',
          /^\s*\{/.test(txt) ? 'JSON' : txt.slice(0, 40),
          /^\s*\{/.test(txt),
        );
        const h = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/healthz`);
        chk('health probe still answers', 200, h.status, h.status === 200);
        fs.rmSync(ctx.recDir(rid), { force: true });
        const ok = await putChunk(ctx, tr, sid, rid, 0, Buffer.from('chunk-zero'));
        chk('same chunk uploads after storage returns', 200, ok.status, ok.status === 200);
        await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/stop`, {});
        const f = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recordings/${rid}/finalize`, {
          totalChunks: 1,
          durationMs: 1000,
        });
        chk('recording finalises complete', 'complete', f.body?.state, f.body?.state === 'complete');
      });
    } finally {
      ctx.recDir = orig;
      fs.rmSync(blocker, { force: true });
      drillEnd(ctx, sid);
    }
  },
});
