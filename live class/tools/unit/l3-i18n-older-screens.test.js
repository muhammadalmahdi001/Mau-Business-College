// L3: the older (batch L1) staff, administration and learner screens speak Kiswahili. Every sentence they pass to lt()
// must have a translation that keeps its {placeholders}; the only exceptions are developer-facing checker messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sw from '../../frontend/js/locales/learn-sw.js';

const root = path.resolve('frontend/js');
const dirs = ['views', 'views/admin', 'room', 'layout', 'shared'];
const files = dirs.flatMap(d =>
  fs
    .readdirSync(path.join(root, d))
    .filter(f => f.endsWith('.js') && f !== 'styleguide.js')
    .map(f => path.join(root, d, f)),
);
const unesc = s => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
const used = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\blt\(\s*'((?:[^'\\]|\\.)*)'/g))
    used.set(unesc(m[1]), path.relative(root, f));
}

test('the older screens use lt() widely (the codemod did run)', () => {
  assert.ok(used.size > 900, `only ${used.size} sentences`);
});

test('every sentence on the older screens has a Kiswahili translation', () => {
  const missing = [...used.keys()].filter(k => !(k in sw));
  assert.deepEqual(missing.slice(0, 20), []);
});

test('translations keep their placeholders and are not just the English text', () => {
  const bad = [];
  for (const k of used.keys()) {
    if (!(k in sw)) continue;
    const want = [...k.matchAll(/\{(\w+)\}/g)]
      .map(m => m[1])
      .sort()
      .join(',');
    const got = [...sw[k].matchAll(/\{(\w+)\}/g)]
      .map(m => m[1])
      .sort()
      .join(',');
    if (want !== got) bad.push(`${k} -> placeholders ${want} vs ${got}`);
    if (sw[k] === k && /[A-Za-z]{4,}/.test(k) && !/^[\w .{}·:/()-]+$/.test(k.replace(/[A-Za-z]+/g, 'x')))
      bad.push(`${k} is untranslated`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
});

test('no screen file calls lt() without importing it', () => {
  const bad = files.filter(f => {
    const src = fs.readFileSync(f, 'utf8');
    return /\blt\(/.test(src) && !/import \{[^}]*\blt\b[^}]*\} from/.test(src);
  });
  assert.deepEqual(
    bad.map(f => path.relative(root, f)),
    [],
  );
});

test('every lt import points at a file that exists', () => {
  for (const f of files) {
    const m = /import \{[^}]*\blt\b[^}]*\} from '([^']+)'/.exec(fs.readFileSync(f, 'utf8'));
    if (m)
      assert.ok(
        fs.existsSync(path.resolve(path.dirname(f), m[1])),
        `${path.relative(root, f)} imports ${m[1]}`,
      );
  }
});
