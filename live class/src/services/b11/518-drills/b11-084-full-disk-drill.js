// B11-084: a real full disk under the recording folder: a size-limited memory filesystem is mounted over it and filled, then a chunk is uploaded (LC-578).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  drillSvc,
  drillLive,
  drillEnd,
  tokenFor,
  selfCall,
  diskGuardOff,
  putChunk,
} from '../../../lib/b11.js';
export default drillSvc({
  id: 'full-disk-drill',
  code: 'B11-084',
  group: 'drill11',
  order: 4184,
  path: '/api/v1/b11/drill/full-disk',
  st: 'B',
  limit:
    'Needs permission to mount (root). The ledger file is not drilled: its folder holds the live open file.',
  closes: {
    'LC-578': [
      'B',
      'A real full disk under the recording folder is exercised (a 64 KiB filesystem mounted over it and filled): the upload is refused with a JSON error, the health probe stays up, and after space returns the same chunk uploads and the recording finalises',
    ],
  },
  name: 'Full-disk drill under the recording folder',
  summary:
    'Starts a recording, mounts a tiny in-memory filesystem over its folder, fills it until no space is left, then uploads a chunk. The upload must fail with a JSON error and the server must stay healthy. The filesystem is unmounted, the same chunk is uploaded again and must succeed.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL full disk' });
    const sid = d.session.id,
      tr = tokenFor(ctx, 'TR001');
    let mounted = null;
    try {
      await diskGuardOff(ctx, async () => {
        const s = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/start`, {
          ackRecording: true,
        });
        const rid = s.body?.recording?.id;
        chk('recording started', 200, s.status, s.status === 200 && !!rid);
        if (!rid) return;
        const dir = ctx.recDir(rid);
        fs.mkdirSync(dir, { recursive: true });
        const m = spawnSync('mount', ['-t', 'tmpfs', '-o', 'size=64k,mode=0700', 'tmpfs', dir], {
          encoding: 'utf8',
        });
        if (m.status !== 0) {
          chk(
            'a size-limited filesystem could be mounted (needs root)',
            'mounted',
            'refused: ' + (m.stderr || m.error?.message || '').trim().slice(0, 60),
            false,
          );
          return;
        }
        mounted = dir;
        try {
          const fd = fs.openSync(dir + '/filler', 'w');
          const blk = Buffer.alloc(4096, 1);
          for (let i = 0; i < 64; i++) {
            try {
              fs.writeSync(fd, blk);
            } catch {
              break;
            }
          }
          fs.closeSync(fd);
        } catch {}
        const bad = await putChunk(ctx, tr, sid, rid, 0, Buffer.alloc(40000, 7));
        const txt = await bad.text();
        chk('upload to a full disk is refused', '>= 400', bad.status, bad.status >= 400);
        chk(
          'the error is JSON, not a crash page',
          'JSON',
          /^\s*\{/.test(txt) ? 'JSON' : txt.slice(0, 40),
          /^\s*\{/.test(txt),
        );
        const h = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/healthz`);
        chk('health probe still answers', 200, h.status, h.status === 200);
        spawnSync('umount', [dir]);
        mounted = null;
        const ok = await putChunk(ctx, tr, sid, rid, 0, Buffer.alloc(40000, 7));
        chk('the same chunk uploads after space returns', 200, ok.status, ok.status === 200);
        const fin = await selfCall(ctx, tr, 'POST', `/api/v1/sessions/${sid}/recording/stop`, {});
        chk('the recording can be stopped normally', 200, fin.status, fin.status === 200);
      });
    } finally {
      if (mounted) spawnSync('umount', ['-l', mounted]);
      drillEnd(ctx, sid);
    }
  },
});
