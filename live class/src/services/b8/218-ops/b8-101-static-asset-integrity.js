// B8-101: the SHA-256 of every file the browser is served, compared with a baseline an admin accepted.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b8.js';
export const hashTree = root => {
  const out = {};
  const walk = d => {
    let es;
    try {
      es = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (Object.keys(out).length < 5000)
        try {
          out[path.relative(root, p)] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
        } catch {}
    }
  };
  walk(root);
  return out;
};
export const diffTree = (base, cur) => {
  const rows = [];
  for (const [f, h] of Object.entries(cur)) {
    if (!(f in base)) rows.push({ file: f, change: 'added' });
    else if (base[f] !== h) rows.push({ file: f, change: 'changed' });
  }
  for (const f of Object.keys(base)) if (!(f in cur)) rows.push({ file: f, change: 'removed' });
  return rows.sort((a, b) => (a.file < b.file ? -1 : 1));
};
export default multi({
  id: 'static-asset-integrity',
  code: 'B8-101',
  group: 'ops8',
  order: 1703,
  who: ['admin'],
  name: 'Static asset integrity: has any served browser file been altered?',
  summary:
    'Hashes every file under the frontend folder (up to 5000) and compares with the list an admin last accepted. Added, changed and removed files are listed. A changed script that nobody deployed is how a page gets turned into a credential thief, so any unexpected change is worth a look. “Accept current files” stores the new baseline after a deployment and is ledgered with the number of files. An hourly check raises an alert while a difference exists.',
  actions: [
    sget(
      'Differences',
      '/api/v1/b8/ops/asset-integrity',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'change', label: 'Change' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'accept',
      'Accept current files',
      'POST',
      '/api/v1/b8/ops/asset-integrity/accept',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [], confirm: 'Accept the current frontend files as the baseline?' },
    ),
  ],
  routes(ctx) {
    const KV = () => ctx.db.t('kv');
    const base = () => KV().get('b8:assethash')?.v;
    const rows = () => diffTree(base() || {}, hashTree(ctx.cfg.frontendDir));
    ctx.kit.every(
      'static-asset-integrity',
      3600000,
      async () => {
        if (!base()) return { baseline: false };
        const n = rows().length;
        if (n)
          ctx.kit.alert({
            kind: 'ops.asset_changed',
            key: 'b8asset:' + n,
            severity: 'high',
            text: `${n} frontend file(s) differ from the accepted baseline.`,
            ttlMs: 6 * 3600000,
          });
        return { differences: n };
      },
      { title: 'Static asset integrity' },
    );
    ctx.route('GET', '/api/v1/b8/ops/asset-integrity', { need: 'admin' }, () => {
      if (!base()) return { rows: [], summary: 'No baseline yet: accept the current files first.' };
      const r = rows();
      return {
        rows: r,
        summary: `${r.length} difference(s) from the accepted baseline of ${Object.keys(base()).length} file(s).`,
      };
    });
    ctx.route('POST', '/api/v1/b8/ops/asset-integrity/accept', { need: 'admin' }, r => {
      const cur = hashTree(ctx.cfg.frontendDir);
      if (KV().get('b8:assethash')) KV().update('b8:assethash', { v: cur });
      else KV().insert({ id: 'b8:assethash', v: cur });
      ctx.log.audit(r, 'b8.assets_accepted', { files: Object.keys(cur).length });
      return { result: { files: Object.keys(cur).length } };
    });
  },
});
