// B6-003: reads the filesystem append-only flag of the ledger (lsattr) and, on an admin request, sets it (chattr +a).
import { execFile } from 'node:child_process';
import { svc, act, kv } from '../../../lib/b6.js';
const run = (cmd, args) =>
  new Promise(ok =>
    execFile(cmd, args, { timeout: 5000 }, (e, so, se) =>
      ok({ err: e ? String(se || e.message).trim() : null, out: String(so || '').trim() }),
    ),
  );
export default svc({
  id: 'append-only-attribute',
  code: 'B6-003',
  group: 'ledger6',
  order: 602,
  who: ['admin'],
  st: 'K',
  name: 'Append-only attribute on the ledger file (lsattr / chattr +a)',
  closes: {
    'LC-308': ['P', 'Append-only flag can be read and set; needs a privileged host test'],
    'LC-302': ['P', 'Append-only flag can be read and set; needs a privileged host test'],
  },
  limit:
    'TEST ON THE HOST: chattr +a needs root (CAP_LINUX_IMMUTABLE) and a filesystem that supports it (ext4, xfs). Run once as root, then confirm that appends still work and that truncating or rewriting the file fails. Log rotation must clear the flag first.',
  summary:
    'Shows whether the ledger file has the append-only flag. “Set flag” runs chattr +a on it; once set, even the app account cannot rewrite or delete committed events. The attempt and its result are audited.',
  actions: [
    act('status', 'Show flag', 'GET', '/api/v1/b6/ledger/append-only', kv(), { auto: true }),
    act('set', 'Set append-only flag', 'POST', '/api/v1/b6/ledger/append-only', kv(), {
      confirm: 'Set the append-only flag on the ledger file? Needs root on the host.',
    }),
  ],
  init(ctx) {
    const probe = async () => {
      const r = await run('lsattr', ['-d', ctx.audit.file]);
      const flags = r.err ? null : r.out.split(/\s+/)[0];
      return {
        file: ctx.audit.file,
        supported: !r.err,
        flags,
        appendOnly: flags ? flags.includes('a') : false,
        error: r.err,
      };
    };
    ctx.route('GET', '/api/v1/b6/ledger/append-only', { need: 'admin' }, () => probe());
    ctx.route('POST', '/api/v1/b6/ledger/append-only', { need: 'admin' }, async r => {
      const x = await run('chattr', ['+a', ctx.audit.file]);
      const after = await probe();
      ctx.log.audit(r, 'b6.append_only.set', { ok: !x.err, error: x.err, appendOnly: after.appendOnly });
      if (x.err) throw new ctx.HttpError(409, 'chattr_failed', { detail: x.err });
      return after;
    });
  },
});
