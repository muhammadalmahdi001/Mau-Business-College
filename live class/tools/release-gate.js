// Release gate (B12-018, LC-392): the server-free part. Exit code 0 = may release, 1 = blocked. Run by CI on every change.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticChecks, verdict } from '../src/lib/release-gate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = staticChecks(root);
for (const c of checks)
  console.log(
    `${c.status === 'pass' ? 'PASS' : c.status === 'warn' ? 'WARN' : 'FAIL'}  ${c.label} — ${c.detail}`,
  );
const v = verdict(checks);
console.log('\nverdict:', v);
process.exit(v === 'fail' ? 1 : 0);
