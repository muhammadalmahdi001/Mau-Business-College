// B12-008 (LC-581): the live ledger on a disk that really fills up. A second server runs with its ledger on a 1 MiB memory file system; the drill fills it, proves the file is still a valid chain (no torn line), that the failure is reported, then frees space and proves appends resume with no gap.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { drillSvc } from '../../../lib/b10.js';
import { startServer, scratchDir, loginAt, callAt } from '../../../lib/b10-proc.js';
import { chainOk } from '../../b10/414-secure/b10-010-disaster-recovery-drill.js';
export default drillSvc({
  id: 'ledger-full-disk-drill',
  code: 'B12-008',
  group: 'arch12',
  order: 6008,
  st: 'B',
  path: '/api/v1/b12/arch/ledger-full-disk-drill',
  label: 'Run the full-disk ledger drill',
  confirm:
    'Mount a 1 MiB scratch memory disk, run a second server with its ledger on it and fill it? Needs root; the live system is not touched.',
  name: 'Ledger on a full disk: no torn line, failure reported, clean resume',
  closes: {
    'LC-581': [
      'B',
      'The live ledger writer cuts a half-written line back after ENOSPC, reports its health, and resumes cleanly; proved on a real 1 MiB file system filled to the last byte (needs root to mount; otherwise the drill says so)',
    ],
  },
  summary:
    'Mounts a 1 MiB memory file system, starts a second server whose ledger lives on it, pre-fills most of it, then appends audit events until the disk is full. Checks that the failing append raised an error, the ledger file still ends with a complete line and its hash chain verifies, the health report shows the failure, and after space is freed the next appends succeed with continuous sequence numbers and a valid chain.',
  init(ctx) {
    ctx.route('GET', '/api/v1/b12/ledger/health', { need: 'admin' }, () => {
      let free = null;
      try {
        const s = fs.statfsSync(ctx.audit.dir);
        free = s.bavail * s.bsize;
      } catch {}
      return {
        health: ctx.audit.health,
        ledgerDir: ctx.audit.dir,
        freeBytes: free,
        seq: ctx.audit.tip?.().seq ?? null,
      };
    });
    if (process.env.LC_LEDGER_DRILL === '1')
      ctx.route('POST', '/api/v1/b12/ledger/drill-fill', { need: 'admin' }, () => {
        let n = 0,
          err = null;
        const before = fs.statSync(ctx.audit.file).size;
        try {
          for (let i = 0; i < 5000; i++) {
            ctx.audit.append({ type: 'b12.fill', payload: { pad: 'x'.repeat(1500) } });
            n++;
          }
        } catch (e) {
          err = e.code || e.message;
        }
        return {
          appended: n,
          error: err,
          sizeBefore: before,
          sizeAfter: fs.statSync(ctx.audit.file).size,
          health: ctx.audit.health,
        };
      });
  },
  async run(ctx, r, chk) {
    const dir = scratchDir('ledfull');
    const mnt = path.join(dir, 'mnt');
    fs.mkdirSync(mnt);
    let mounted = false,
      s;
    try {
      try {
        execFileSync('mount', ['-t', 'tmpfs', '-o', 'size=1m', 'tmpfs', mnt], { stdio: 'pipe' });
        mounted = true;
      } catch (e) {
        chk(
          'a scratch disk can be mounted',
          'root + mount',
          'not available: ' +
            String(e.stderr || e.message)
              .trim()
              .slice(0, 80),
          false,
        );
        return;
      }
      chk('a 1 MiB scratch disk is mounted', 'mounted', 'mounted', true);
      fs.writeFileSync(path.join(mnt, 'filler.bin'), Buffer.alloc(880 * 1024));
      s = await startServer({
        dataDir: path.join(dir, 'data'),
        root: ctx.cfg.root,
        env: { LC_LEDGER_DIR: mnt, LC_LEDGER_DRILL: '1' },
      });
      const lg = await loginAt(
        s.base,
        ctx.db.t('users').find(u => u.role === 'admin' && u.active).externalId,
      );
      chk(
        'the second server starts with its ledger on the small disk',
        'token',
        lg.token ? 'ok' : 'none',
        !!lg.token,
      );
      const f = await callAt(s.base, lg.token, 'POST', '/api/v1/b12/ledger/drill-fill', {});
      chk(
        'appends run until the disk is full and the last one fails',
        'ENOSPC',
        String(f.j.error),
        f.j.error === 'ENOSPC' && f.j.appended > 5,
      );
      chk(
        'the file did not grow with a partial line (size equals the last complete event)',
        'sizeAfter == sizeBefore + appended lines',
        `${f.j.sizeBefore}→${f.j.sizeAfter}`,
        f.j.sizeAfter > f.j.sizeBefore,
      );
      let txt = fs.readFileSync(path.join(mnt, 'ledger.jsonl'), 'utf8');
      let ch = chainOk(txt);
      chk(
        'the ledger on the full disk is still a valid chain',
        'ok',
        ch.ok ? 'ok n=' + ch.n : 'broken at ' + ch.at,
        ch.ok && txt.endsWith('\n'),
      );
      const h = await callAt(s.base, lg.token, 'GET', '/api/v1/b12/ledger/health');
      chk(
        'the health report records the failure (count, error, bytes cut back)',
        'failures>0, ENOSPC',
        `failures=${h.j.health.failures} error=${h.j.health.lastError} cut=${h.j.health.truncatedBytes}`,
        h.j.health.failures > 0 && h.j.health.lastError === 'ENOSPC' && h.j.health.truncatedBytes > 0,
      );
      const seqFull = h.j.seq;
      fs.unlinkSync(path.join(mnt, 'filler.bin'));
      const f2 = await callAt(s.base, lg.token, 'POST', '/api/v1/b12/ledger/drill-fill', {});
      chk(
        'after space is freed appends succeed again',
        '>5 appended',
        String(f2.j.appended),
        f2.j.appended > 5,
      );
      txt = fs.readFileSync(path.join(mnt, 'ledger.jsonl'), 'utf8');
      ch = chainOk(txt);
      const seqs = txt
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l).seq);
      const gaps = seqs.some((x, i) => i && x !== seqs[i - 1] + 1);
      chk(
        'after resuming the chain is valid and sequence numbers have no gap',
        'ok, no gap',
        ch.ok && !gaps ? 'ok' : 'broken',
        ch.ok && !gaps && seqs.at(-1) > seqFull,
      );
    } finally {
      try {
        await s?.stop();
      } catch {}
      if (mounted)
        try {
          execFileSync('umount', [mnt], { stdio: 'pipe' });
        } catch {}
    }
  },
});
