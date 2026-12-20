// usage: LC_B3_ONLY=a,b node tools/bootcheck.js  → boots, prints counts and wiring problems
import { boot } from '../server.js';
import os from 'node:os';
import path from 'node:path';
const ctx = await boot({ port: 0, dataDir: path.join(os.tmpdir(), 'lc-bc-' + Date.now()) });
const reg = ctx.registry;
const arr = Array.isArray(reg) ? reg : Object.values(reg || {});
const b3 = (
  Array.isArray(ctx.registry) ? ctx.registry : Object.keys(ctx.registry).map(k => ({ code: k }))
).filter(x => /^B3-/.test(x.code));
console.log(
  'registry',
  arr.length,
  'b3 codes',
  b3.length,
  'services',
  (ctx.services || []).length,
  'wiringProblems',
  JSON.stringify(ctx.wiringProblems || []),
);
process.exit(0);
