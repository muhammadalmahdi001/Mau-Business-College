// B9-127: a hash of the shipped code, a recorded release history, and what changed since the last recorded release (LC-016).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { multi, sget, act, b9t } from '../../../lib/b9.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const walk = (d, o = []) => {
  if (!fs.existsSync(d)) return o;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'data', '.git'].includes(e.name)) walk(p, o);
    } else o.push(p);
  }
  return o;
};
export const snapshot = () => {
  const map = {};
  for (const base of ['src', 'frontend'])
    for (const f of walk(path.join(ROOT, base)))
      map[path.relative(ROOT, f)] = crypto
        .createHash('sha256')
        .update(fs.readFileSync(f))
        .digest('hex')
        .slice(0, 16);
  for (const f of ['server.js', 'package.json'])
    if (fs.existsSync(path.join(ROOT, f)))
      map[f] = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(ROOT, f)))
        .digest('hex')
        .slice(0, 16);
  const tree = crypto
    .createHash('sha256')
    .update(
      Object.entries(map)
        .sort()
        .map(([k, v]) => k + ':' + v)
        .join('\n'),
    )
    .digest('hex');
  return { map, tree };
};
export default multi({
  id: 'release-manifest',
  code: 'B9-127',
  group: 'cap9',
  order: 2127,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-016': [
      'P',
      'Release history with code hash and change list is recorded; deployment itself and automatic rollback are still done by the operator',
    ],
  },
  name: 'Release manifest: what code is running and what changed since the last release',
  summary:
    'Hashes every file of the server and browser app into one tree hash. The admin can record a release (version from package.json, tree hash, notes); the five most recent file lists are kept. The status shows whether the code on disk matches the last recorded release (“clean”) or differs (“changed”, with the added, removed and modified files), and whether a previous release and a recent backup exist, which is what a rollback needs.',
  actions: [
    sget(
      'Status',
      '/api/v1/b9/cap/release',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'record',
      'Record this release',
      'POST',
      '/api/v1/b9/cap/release',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [{ name: 'notes', label: 'Release notes', type: 'text' }],
        confirm: 'Record the code now on disk as a release?',
      },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('releases');
    const version = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    ctx.route('GET', '/api/v1/b9/cap/release', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const s = snapshot(),
        all = T()
          .all()
          .sort((a, b) => b.at - a.at),
        last = all[0];
      let diff = { added: [], removed: [], modified: [] };
      if (last?.files) {
        for (const [k, v] of Object.entries(s.map)) {
          if (!(k in last.files)) diff.added.push(k);
          else if (last.files[k] !== v) diff.modified.push(k);
        }
        for (const k of Object.keys(last.files)) if (!(k in s.map)) diff.removed.push(k);
      }
      const bdir = path.join(ctx.cfg.dataDir, 'backups');
      let newest = null;
      try {
        newest = Math.max(...fs.readdirSync(bdir).map(f => fs.statSync(path.join(bdir, f)).mtimeMs));
      } catch {}
      return {
        result: {
          version: version(),
          treeHash: s.tree,
          files: Object.keys(s.map).length,
          lastRelease: last
            ? { version: last.version, at: last.at, notes: last.notes, by: ctx.kit.userName(last.by) }
            : null,
          state: !last ? 'no release recorded' : last.tree === s.tree ? 'clean' : 'changed',
          changed: {
            added: diff.added.length,
            removed: diff.removed.length,
            modified: diff.modified.length,
            sample: [...diff.modified, ...diff.added, ...diff.removed].slice(0, 8),
          },
          rollbackReady: {
            previousReleaseRecorded: all.length >= 2,
            backupWithin7Days: newest !== null && Date.now() - newest < 7 * 86400000,
          },
        },
      };
    });
    ctx.route('POST', '/api/v1/b9/cap/release', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { notes: 'str:5..500' });
      const s = snapshot();
      const row = T().insert({
        version: version(),
        tree: s.tree,
        files: s.map,
        notes: b.notes,
        at: Date.now(),
        by: r.user.id,
      });
      const all = T()
        .all()
        .sort((a, b) => b.at - a.at);
      for (const old of all.slice(5)) T().update(old.id, { files: null });
      ctx.log.audit(
        r,
        'b9.release_recorded',
        { version: row.version, tree: s.tree, files: Object.keys(s.map).length, notes: b.notes },
        row.id,
      );
      return { result: { id: row.id, version: row.version, treeHash: s.tree } };
    });
  },
});
