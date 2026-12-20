// The board's visible labels go through lt(); this checks how much of them has Kiswahili, so a new label cannot slip in untranslated unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sw from '../../frontend/js/locales/learn-sw.js';

const dir = path.resolve(
  path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)),
  '../../frontend/js/room/board',
);
const pats = [
  /tbtn\(\s*'[a-z0-9]+'\s*,\s*'((?:[^'\\]|\\.)*)'/g,
  /textBtn\(\s*'((?:[^'\\]|\\.)*)'/g,
  /\bfield\(\s*'((?:[^'\\]|\\.)*)'/g,
  /\bnote\(\s*'((?:[^'\\]|\\.)*)'/g,
  /panel\(ctl, \{[^}]*title: '((?:[^'\\]|\\.)*)'/g,
];
test('at least nine in ten of the board labels have a Kiswahili translation', () => {
  const all = new Set();
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const p of pats)
      for (const m of s.matchAll(p))
        if (!m[1].includes('${') && m[1].length > 2) all.add(m[1].replace(/\\'/g, "'"));
  }
  const missing = [...all].filter(k => !(k in sw));
  const covered = 1 - missing.length / all.size;
  assert.ok(all.size > 100, `found ${all.size} labels`);
  assert.ok(
    covered >= 0.9,
    `only ${(covered * 100).toFixed(0)}% translated; missing: ${missing.slice(0, 15).join(' | ')}`,
  );
});
