// B9-124: what the system depends on, where its data lives and how to leave — scanned from the code that ships (LC-563).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rpt } from '../../../lib/b9.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') walk(p, o);
    } else if (e.name.endsWith('.js')) o.push(p);
  }
  return o;
};
export default rpt({
  id: 'portability-report',
  code: 'B9-124',
  group: 'cap9',
  order: 2124,
  who: ['admin'],
  path: '/api/v1/b9/cap/portability',
  closes: {
    'LC-563': [
      'B',
      'Dependencies, outside endpoints, data formats and export routes are listed from the code itself, with an exit checklist',
    ],
  },
  name: 'Portability report: dependencies, outside connections and the way out',
  summary:
    'Reads the shipped code: third-party packages (none expected), every LC_ setting that points at an outside system, the data formats used (JSON store, JSON-lines ledger, plain files for recordings), and the export and backup routes that exist to take everything out. The exit checklist at the end says what to move, in what order, to leave for another host or vendor.',
  cols: [
    { key: 'area', label: 'Area' },
    { key: 'item', label: 'Item' },
    { key: 'detail', label: 'Detail' },
  ],
  run(ctx) {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    const env = new Map();
    for (const f of walk(path.join(ROOT, 'src')))
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/process\.env\.(LC_[A-Z0-9_]+)/g))
        env.set(m[1], (env.get(m[1]) || 0) + 1);
    const outside = [...env]
      .filter(([k]) => /(URL|WEBHOOK|SMTP|HOST|MIRROR|BUCKET|ENDPOINT|KEY)/.test(k))
      .map(([k]) => k)
      .sort();
    const exp = ctx.routeTable.filter(x =>
      x.method !== 'GET' ? /backup|evidence/.test(x.p) : /export|download/.test(x.p),
    ).length;
    const rows = [
      {
        area: 'Packages',
        item: 'third-party dependencies',
        detail: deps.length ? deps.join(', ') : 'none (Node built-ins only)',
      },
      {
        area: 'Runtime',
        item: 'Node.js',
        detail: `${process.version}; requires ≥ ${pkg.engines?.node || 'not stated'}`,
      },
      { area: 'Data', item: 'main store', detail: 'one JSON file (db.json): readable by any language' },
      {
        area: 'Data',
        item: 'audit ledger',
        detail: 'JSON-lines file with hash chain: verifiable with the documented algorithm',
      },
      { area: 'Data', item: 'recordings', detail: 'chunk files plus manifest and SHA-256 per recording' },
      { area: 'Outside connections', item: `${outside.length} LC_ setting(s)`, detail: outside.join(', ') },
      {
        area: 'Way out',
        item: 'export and backup routes',
        detail: `${exp} route(s) for backup, evidence bundles and exports`,
      },
      { area: 'Exit checklist', item: '1', detail: 'Take an encrypted backup and verify it' },
      { area: 'Exit checklist', item: '2', detail: 'Export evidence bundles for classes under legal hold' },
      {
        area: 'Exit checklist',
        item: '3',
        detail: 'Copy the recordings folder and confirm every SHA-256 against its manifest',
      },
      {
        area: 'Exit checklist',
        item: '4',
        detail: 'Copy the ledger file and its checkpoint and witness files; verify the chain on the new host',
      },
      {
        area: 'Exit checklist',
        item: '5',
        detail: 'Re-point the portal integration key and webhook, then revoke the old key',
      },
    ];
    return {
      rows,
      summary: `${deps.length} package(s); ${outside.length} outside-connection setting(s); ${exp} export route(s).`,
    };
  },
});
