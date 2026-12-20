import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'services');
// Services live in src/services (batch 1-2, many codes per file) and src/services/b3/** (batch 3: ONE feature code per file).
const only = (process.env.LC_B3_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b3 sub-folders (00-core is always loaded)
const only4 = (process.env.LC_B4_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b4 sub-folders
const only5 = (process.env.LC_B5_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b5 sub-folders
const only7 = (process.env.LC_B7_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b7 sub-folders
const only8 = (process.env.LC_B8_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b8 sub-folders
const only10 = (process.env.LC_B10_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b10 sub-folders
const only11 = (process.env.LC_B11_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b11 sub-folders
const only12 = (process.env.LC_B12_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b12 sub-folders
const only9 = (process.env.LC_B9_ONLY || '').split(',').filter(Boolean); // dev aid: load only these b9 sub-folders
function walk(d) {
  const out = [];
  for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (only.length && path.basename(d) === 'b3' && e.name !== '00-core' && !only.includes(e.name))
        continue;
      if (only4.length && path.basename(d) === 'b4' && !only4.includes(e.name)) continue;
      if (only5.length && path.basename(d) === 'b5' && !only5.includes(e.name)) continue;
      if (only7.length && path.basename(d) === 'b7' && !only7.includes(e.name)) continue;
      if (only8.length && path.basename(d) === 'b8' && !only8.includes(e.name)) continue;
      if (only9.length && path.basename(d) === 'b9' && !only9.includes(e.name)) continue;
      if (only10.length && path.basename(d) === 'b10' && !only10.includes(e.name)) continue;
      if (only11.length && path.basename(d) === 'b11' && !only11.includes(e.name)) continue;
      if (only12.length && path.basename(d) === 'b12' && !only12.includes(e.name)) continue;
      out.push(...walk(p));
    } else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
export async function loadServices() {
  const mods = [];
  for (const f of walk(dir)) {
    const m = (await import(pathToFileURL(f).href)).default;
    if (!m?.id || !m.codes) throw new Error('bad service ' + f);
    m.file = path.relative(dir, f).split(path.sep).join('/');
    mods.push(m);
    if (/^b(1[012]|[3456789])\//.test(m.file) && Object.keys(m.codes).length !== 1)
      throw new Error(`batch-3..10 service ${m.file} must own exactly one feature code`);
  }
  const claimed = {},
    ids = {};
  for (const m of mods) {
    if (ids[m.id]) throw new Error(`service id ${m.id} used by ${ids[m.id]} and ${m.file}`);
    ids[m.id] = m.file;
    for (const c of Object.keys(m.codes)) {
      if (claimed[c]) throw new Error(`${c} claimed by ${claimed[c]} and ${m.id}`);
      claimed[c] = m.id;
    }
  }
  return mods.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}
