// B10-009: sets and checks the operating-system "append-only" flag on the ledger and evidence files, so that even the application account cannot truncate or rewrite them (LC-302, LC-308).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { multi, sget, act } from '../../../lib/b10.js';
const sh = (cmd, args) =>
  new Promise(ok =>
    execFile(cmd, args, { timeout: 8000 }, (e, so, se) =>
      ok({ ok: !e, out: String(so || '').trim(), err: String(se || e?.message || '').trim() }),
    ),
  );
export const flagsOf = async f => {
  const r = await sh('lsattr', ['-d', f]);
  return r.ok
    ? { supported: true, append: /^[-a-zA-Z]*a[-a-zA-Z]*\s/.test(r.out.split(' ')[0] + ' ') }
    : { supported: false, why: r.err.slice(0, 120) };
};
export default multi({
  id: 'append-only-lock',
  code: 'B10-009',
  group: 'secure10',
  order: 4009,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-302': [
      'P',
      'The OS append-only flag can be applied to the ledger and checkpoint files and is checked on every run; it needs a host that grants the capability',
    ],
    'LC-308': [
      'P',
      'Append-only flag is read, set and verified; it is proved on a scratch file when the host allows it',
    ],
  },
  limit: undefined,
  name: 'Append-only lock: operating-system flag on ledger and evidence files',
  summary:
    'Lists the ledger file, the checkpoint file and the witness file with their flags (read through lsattr). “Lock” sets chattr +a on each: after that the files can only be appended to, never truncated, rewritten or deleted, even by the application account. Needs the host to give the service the capability to run chattr (root or CAP_LINUX_IMMUTABLE) and a file system that supports it (ext4, xfs, btrfs); otherwise the status says exactly why it is not possible. “Unlock” is for maintenance only and is ledgered.',
  actions: [
    sget(
      'Status',
      '/api/v1/b10/sec/append-only',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'exists', label: 'Exists' },
          { key: 'appendOnly', label: 'Append-only' },
          { key: 'note', label: 'Note' },
        ],
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'lock',
      'Lock files',
      'POST',
      '/api/v1/b10/sec/append-only/lock',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'result', label: 'Result' },
        ],
      },
      {
        who: ['admin'],
        confirm:
          'Set the append-only flag on the ledger files? Ledger repair and rotation will be refused until you unlock.',
      },
    ),
    act(
      'unlock',
      'Unlock files',
      'POST',
      '/api/v1/b10/sec/append-only/unlock',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'result', label: 'Result' },
        ],
      },
      { who: ['admin'], confirm: 'Remove the append-only flag? Do this only for maintenance.' },
    ),
  ],
  routes(ctx) {
    const files = () =>
      [ctx.audit?.file, ctx.checkpoints?.file, path.join(ctx.cfg.dataDir, 'ledger', 'witness.jsonl')]
        .filter(Boolean)
        .map(f => ({ f, name: path.relative(ctx.cfg.dataDir, f) }));
    const scratch = () => path.join(ctx.cfg.dataDir, 'ledger', '.append-probe');
    ctx.route(
      'GET',
      '/api/v1/b10/sec/append-only',
      { need: 'any', roles: ['admin', 'auditor'] },
      async () => {
        const rows = [];
        for (const { f, name } of files()) {
          const ex = fs.existsSync(f);
          const fl = ex ? await flagsOf(f) : null;
          rows.push({
            file: name,
            exists: ex ? 'yes' : 'no',
            appendOnly: fl ? (fl.supported ? (fl.append ? 'yes' : 'no') : 'unknown') : '-',
            note: fl && !fl.supported ? fl.why : '',
          });
        }
        return { rows };
      },
    );
    const apply = flag => async r => {
      const out = [];
      for (const { f, name } of files()) {
        if (!fs.existsSync(f)) {
          out.push({ file: name, result: 'missing' });
          continue;
        }
        const x = await sh('chattr', [flag, f]);
        const fl = await flagsOf(f);
        out.push({
          file: name,
          result: x.ok
            ? fl.append === (flag === '+a')
              ? 'ok'
              : 'flag not as expected'
            : 'refused: ' + x.err.slice(0, 120),
        });
      }
      ctx.log.audit(r, flag === '+a' ? 'b10.append_only_locked' : 'b10.append_only_unlocked', {
        files: out.length,
        ok: out.filter(x => x.result === 'ok').length,
      });
      return { rows: out };
    };
    ctx.route('POST', '/api/v1/b10/sec/append-only/lock', { need: 'admin' }, apply('+a'));
    ctx.route('POST', '/api/v1/b10/sec/append-only/unlock', { need: 'admin' }, apply('-a'));
    ctx.b10 = Object.assign(ctx.b10 || {}, {
      appendOnlyProbe: async () => {
        const p = scratch();
        fs.writeFileSync(p, 'a\n');
        const c = await sh('chattr', ['+a', p]);
        let result;
        if (!c.ok) result = { supported: false, why: c.err.slice(0, 120) };
        else {
          let truncated = true;
          try {
            fs.truncateSync(p, 0);
          } catch {
            truncated = false;
          }
          let appended = true;
          try {
            fs.appendFileSync(p, 'b\n');
          } catch {
            appended = false;
          }
          await sh('chattr', ['-a', p]);
          result = { supported: true, truncateBlocked: !truncated, appendAllowed: appended };
        }
        try {
          fs.unlinkSync(p);
        } catch {}
        return result;
      },
    });
  },
});
