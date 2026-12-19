// Prints the sentences passed to lt() that have no Kiswahili entry yet (same scan as l2-i18n.test.js).
import fs from 'node:fs';
import path from 'node:path';
const src = fs.readFileSync('tools/unit/l2-i18n.test.js', 'utf8');
const sw = (await import('../frontend/js/locales/learn-sw.js')).default;
const root = path.resolve('frontend/js');
const walk = (d, o = []) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p, o);
    else if (p.endsWith('.js') && !p.includes('/locales/')) o.push(p);
  }
  return o;
};
const extra = [...src.matchAll(/'((?:room|layout)\/[\w\-]+\.js)'/g)].map(m => path.join(root, m[1]));
const files = [...walk(path.join(root, 'views/learn')), ...walk(path.join(root, 'learn')), ...extra];
let text =
  files.map(f => fs.readFileSync(f, 'utf8')).join('\n') +
  fs.readFileSync('src/services/l2/l2-008-achievements.js', 'utf8') +
  fs.readFileSync('src/services/l3/l3-004-support-net-tests.js', 'utf8');
const called = new Set();
for (const m of text.matchAll(/\blt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g))
  called.add((m[1] ?? m[2]).replace(/\\'/g, "'").replace(/\\"/g, '"'));
console.log(
  JSON.stringify(
    [...called].filter(k => !(k in sw)),
    null,
    1,
  ),
);
