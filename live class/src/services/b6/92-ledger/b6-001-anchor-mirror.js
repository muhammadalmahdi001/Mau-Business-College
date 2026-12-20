// B6-001: copies every signed checkpoint line to a second directory (LC_ANCHOR_MIRROR or the admin setting) and reports whether that directory is on a different device from the data directory.
import fs from 'node:fs';
import path from 'node:path';
import { autoSvc } from '../../../lib/b6.js';
const DEF = { mirrorDir: process.env.LC_ANCHOR_MIRROR || '' };
const state = ctx => {
  const c = ctx.kit.cfg('anchor-mirror', DEF).get();
  const dir = c.mirrorDir;
  const out = { configured: !!dir, dir: dir || null, separateDevice: null, mirrored: 0, behind: null };
  if (!dir) return out;
  try {
    fs.mkdirSync(dir, { recursive: true });
    out.separateDevice = fs.statSync(dir).dev !== fs.statSync(ctx.cfg.dataDir).dev;
    const f = path.join(dir, 'checkpoints.mirror.jsonl');
    const have = new Set(
      fs.existsSync(f)
        ? fs
            .readFileSync(f, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(l => JSON.parse(l).seq)
        : [],
    );
    out.mirrored = have.size;
    out.behind = ctx.checkpoints.read().filter(x => !have.has(x.seq)).length;
  } catch (e) {
    out.error = String(e.message);
  }
  return out;
};
export default autoSvc({
  id: 'anchor-mirror',
  code: 'B6-001',
  group: 'ledger6',
  order: 600,
  name: 'Checkpoint anchor mirror: signed checkpoints copied to a second location',
  st: 'P',
  limit:
    'The copy only protects the ledger when the mirror directory is on separately controlled storage (another device, a network share or object-lock mount). The response says whether the directory is on a different device; it cannot tell who controls it.',
  closes: { 'LC-299': ['P', 'Checkpoints mirrored to a second directory with a separate-device check'] },
  summary:
    'Every ten minutes, signed checkpoint lines that are not yet in the mirror directory are appended and fsynced. Status shows how many are mirrored, how many are behind, and whether the mirror is on a different device from the data directory.',
  def: DEF,
  labels: { mirrorDir: 'Mirror directory (absolute path)' },
  everyMs: 600000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'value', label: 'Value' },
  ],
  run(ctx) {
    const s = state(ctx);
    if (!s.configured || s.error) return { skipped: s.error || 'not_configured' };
    const f = path.join(s.dir, 'checkpoints.mirror.jsonl');
    const have = new Set(
      fs.existsSync(f)
        ? fs
            .readFileSync(f, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(l => JSON.parse(l).seq)
        : [],
    );
    const add = ctx.checkpoints.read().filter(x => !have.has(x.seq));
    if (!add.length) return { mirrored: 0 };
    const fd = fs.openSync(f, 'a', 0o600);
    for (const x of add) fs.writeSync(fd, JSON.stringify(x) + '\n');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    return { mirrored: add.length };
  },
  extra(ctx) {
    const s = state(ctx);
    return {
      rows: [
        { label: 'Configured', value: s.configured },
        { label: 'Directory', value: s.dir || '—' },
        { label: 'On a different device', value: s.separateDevice },
        { label: 'Checkpoints mirrored', value: s.mirrored },
        { label: 'Checkpoints behind', value: s.behind },
        { label: 'Error', value: s.error || '—' },
      ],
    };
  },
});
