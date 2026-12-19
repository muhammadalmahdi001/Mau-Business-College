// Frontend wiring check: finds every API call in frontend/js and proves a matching route exists in the running backend's route table.
// Usage: node tools/frontend-wiring.mjs   (boots the server in-process on a random port with a temporary data directory)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { boot } = await import(path.join(root, 'server.js'));
const ctx = await boot({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lc-wiring-')) });
const table = ctx.routeTable.map(r => ({ method: r.method, segs: r.p.split('/'), p: r.p }));
// A segment written as a variable in the frontend ("X") may be any segment of the route; a route parameter accepts anything.
const matches = (r, url) => {
  const u = url.split('/');
  return (
    u.length === r.segs.length &&
    u.every((seg, i) => seg === 'X' || r.segs[i].startsWith(':') || r.segs[i] === seg)
  );
};

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

const CALL =
  /\b(?:api|c\.api)\s*\.\s*(get|post|put|patch|del|blob|text|upload)\(\s*([`'])((?:\\.|(?!\2).)*)\2(?:\s*,\s*([^)]*))?/g;
const BARE = /\b(?:api|c\.api)\s*\.\s*(get|post|put|patch|del)\(\s*S\s*[,)]/g;
const seen = new Map();
const bad = [];
for (const file of walk(path.join(root, 'frontend/js'))) {
  const src = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = CALL.exec(src))) {
    let [, verb, , raw, rest] = m;
    const sdef = /const S = `([^`]*)`/.exec(src)?.[1] || '/api/v1/sessions/${sid}';
    let url = raw
      .replace(/\$\{qstr\(.*$/, '')
      .replace(/\$\{S\}/g, sdef.replace(/\$\{[^}]*\}/g, 'X'))
      .replace(/\$\{[^}]*\}/g, 'X');
    if (!url.startsWith('/api/')) continue;
    url = url.split('?')[0];
    let method = {
      get: 'GET',
      post: 'POST',
      put: 'PUT',
      patch: 'PATCH',
      del: 'DELETE',
      blob: 'GET',
      text: 'GET',
      upload: 'POST',
    }[verb];
    if (verb === 'blob' || verb === 'text') {
      const mm = /'(POST|GET)'/.exec(rest || '');
      if (mm) method = mm[1];
    }
    if (verb === 'upload') {
      const tail = src.slice(m.index, m.index + 260);
      const mm = /\},\s*'(PUT|POST)',?\s*\)/.exec(tail);
      if (mm) method = mm[1];
    }
    const key = method + ' ' + url;
    const hit = table.find(r => r.method === method && matches(r, url));
    if (!seen.has(key)) seen.set(key, { files: new Set(), hit: hit?.p });
    seen.get(key).files.add(path.relative(root, file));
    if (!hit) bad.push(`${key}   (${path.relative(root, file)})`);
  }
}
for (const file of walk(path.join(root, 'frontend/js'))) {
  const src = fs.readFileSync(file, 'utf8');
  const sdef = /const S = `([^`]*)`/.exec(src)?.[1];
  if (!sdef) continue;
  let m;
  while ((m = BARE.exec(src))) {
    const url = sdef.replace(/\$\{[^}]*\}/g, 'X').split('?')[0];
    const method = { get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', del: 'DELETE' }[m[1]];
    const key = method + ' ' + url;
    const hit = table.find(r => r.method === method && matches(r, url));
    if (!seen.has(key)) seen.set(key, { files: new Set(), hit: hit?.p });
    seen.get(key).files.add(path.relative(root, file));
    if (!hit) bad.push(`${key}   (${path.relative(root, file)})`);
  }
}
console.log(
  `frontend API calls checked: ${seen.size} distinct; matched: ${seen.size - new Set(bad.map(b => b.split('   ')[0])).size}`,
);
if (bad.length) {
  console.log('NO BACKEND ROUTE FOR:');
  [...new Set(bad)].forEach(b => console.log('  ' + b));
}
fs.writeFileSync(
  path.join(root, 'frontend/WIRING.json'),
  JSON.stringify(
    [...seen].map(([k, v]) => ({ call: k, route: v.hit || null, files: [...v.files] })),
    null,
    1,
  ),
);
await ctx.stop();
process.exit(bad.length ? 1 : 0);
