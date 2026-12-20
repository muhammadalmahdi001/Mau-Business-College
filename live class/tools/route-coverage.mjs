// The other direction of tools/frontend-wiring.mjs: which backend routes does NO frontend code call?
// Run frontend-wiring first (it writes frontend/WIRING.json), then: node tools/route-coverage.mjs
// Writes registers/ROUTE_COVERAGE.json (every uncovered route, grouped) and prints the totals. Used to plan and track batch L5.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { boot } = await import(path.join(root, 'server.js'));
const ctx = await boot({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lc-cov-')) });
const wiring = JSON.parse(fs.readFileSync(path.join(root, 'frontend/WIRING.json'), 'utf8'));
// A frontend call such as GET /api/v1/b3/auto/X/status (X = a variable) is credited to EVERY route it can reach.
const segs = p => p.split('/');
const reach = (call, r) => {
  const [m, url] = call.split(' ');
  if (m !== r.method) return false;
  const u = segs(url),
    s = segs(r.path);
  return u.length === s.length && u.every((x, i) => x === 'X' || s[i].startsWith(':') || s[i] === x);
};
const covered = new Set();
for (const r of ctx.routeTable.map(r => ({ method: r.method, path: r.p })))
  if (wiring.some(w => reach(w.call, r))) covered.add(r.method + ' ' + r.path);
const rows = ctx.routeTable.map(r => ({
  method: r.method,
  path: r.p,
  need: r.opts?.need ?? null,
  covered: covered.has(r.method + ' ' + r.p),
}));
const unc = rows.filter(r => !r.covered);
const kind = r =>
  /^\/api\/v1\/(auth|public|links|integration|portal|health)/.test(r.path)
    ? 'machine'
    : /\/(drill|crash|load|soak|simulate|self-test)/.test(r.path)
      ? 'drill'
      : r.method === 'GET'
        ? 'read'
        : 'write';
const groups = {};
for (const r of unc) {
  const seg = r.path.replace('/api/v1/', '').split('/');
  const key = r.path.startsWith('/api/v1/sessions/:sid')
    ? 'sessions/:sid/' + (seg[2] || '')
    : seg.slice(0, 2).join('/');
  groups[key] ??= { routes: 0, reads: 0, writes: 0, machine: 0, drills: 0, needs: new Set() };
  const g = groups[key];
  g.routes++;
  g[{ read: 'reads', write: 'writes', machine: 'machine', drill: 'drills' }[kind(r)]]++;
  g.needs.add(r.need ?? 'none');
}
const out = Object.entries(groups)
  .map(([k, v]) => ({ group: k, ...v, needs: [...v.needs] }))
  .sort((a, b) => b.routes - a.routes);
fs.mkdirSync(path.join(root, 'registers'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'registers/ROUTE_COVERAGE.json'),
  JSON.stringify(
    {
      total: rows.length,
      covered: rows.length - unc.length,
      uncovered: unc.length,
      groups: out,
      routes: unc,
    },
    null,
    1,
  ),
);
console.log(
  `backend routes: ${rows.length}; called by a frontend screen: ${rows.length - unc.length}; not called: ${unc.length} (${out.length} groups)`,
);
await ctx.stop();
process.exit(0);
