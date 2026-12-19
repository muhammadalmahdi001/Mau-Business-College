// Release gate checks that need no running server (B12-018). Used by tools/release-gate.js and by the SDLC service. Each check returns { id, label, status: 'pass'|'warn'|'fail', detail }.
import fs from 'node:fs';
import path from 'node:path';
export const NODE_EOL = { 18: '2025-04-30', 20: '2026-04-30', 22: '2027-04-30', 24: '2028-04-30' };
const read = (root, f) => {
  try {
    return fs.readFileSync(path.join(root, f), 'utf8');
  } catch {
    return null;
  }
};
export function staticChecks(
  root,
  { now = Date.now(), nodeVersion = process.version, maxResultAgeDays = 7 } = {},
) {
  const out = [];
  const add = (id, label, status, detail) => out.push({ id, label, status, detail });
  const major = +String(nodeVersion).replace(/^v/, '').split('.')[0];
  const eol = NODE_EOL[major];
  add(
    'runtime_supported',
    'Node.js runtime is still supported',
    eol && Date.parse(eol) > now ? 'pass' : 'fail',
    eol ? `Node ${major} is supported until ${eol}` : `Node ${major} is not a known supported release`,
  );
  const pkg = JSON.parse(read(root, 'package.json') || '{}');
  const min = +/(\d+)/.exec(pkg.engines?.node || '0')[1];
  add(
    'engines_floor',
    'package.json does not allow end-of-life Node versions',
    min && NODE_EOL[min] && Date.parse(NODE_EOL[min]) > now ? 'pass' : 'fail',
    `engines.node = ${pkg.engines?.node || 'missing'}`,
  );
  const df = read(root, 'Dockerfile');
  const from = /^FROM\s+(\S+)/im.exec(df || '')?.[1] || null;
  const fm = from && /^node:(\d+)/.exec(from);
  add(
    'base_image',
    'Container base image is pinned to a supported Node major',
    !from
      ? 'fail'
      : /:latest/.test(from) || !fm
        ? 'fail'
        : Date.parse(NODE_EOL[+fm[1]] || '1970-01-01') > now
          ? from.includes('@sha256:')
            ? 'pass'
            : 'warn'
          : 'fail',
    from ? from + (from.includes('@sha256:') ? '' : ' (not pinned by digest)') : 'no Dockerfile',
  );
  const deps = { ...(pkg.dependencies || {}) },
    dev = { ...(pkg.devDependencies || {}) };
  const n = Object.keys(deps).length + Object.keys(dev).length;
  const lock = read(root, 'package-lock.json');
  add(
    'dependencies',
    'Third-party dependencies are none, or locked with integrity hashes',
    n === 0 ? 'pass' : lock && /"integrity"/.test(lock) ? 'pass' : 'fail',
    n === 0 ? 'no third-party packages' : `${n} package(s); lock file ${lock ? 'present' : 'missing'}`,
  );
  const penv = read(root, 'deploy/production.env');
  add(
    'production_profile',
    'Production profile sets LC_ENV=production and no demo switches',
    penv && /^LC_ENV=production/m.test(penv) && !/^LC_(DEMO|DEBUG|ALLOW_[A-Z_]*)=(1|true)/m.test(penv)
      ? 'pass'
      : 'fail',
    penv ? 'deploy/production.env checked' : 'deploy/production.env missing',
  );
  const ci = read(root, '.github/workflows/ci.yml');
  add(
    'ci_pipeline',
    'A CI pipeline runs the gate and the tests on every change',
    ci && /release-gate/.test(ci) && /smoke/.test(ci) ? 'pass' : 'fail',
    ci ? 'ci.yml present' : 'no ci.yml',
  );
  const resFiles = fs.existsSync(path.join(root, 'tools'))
    ? fs
        .readdirSync(path.join(root, 'tools'))
        .filter(f => /^results\d*\.json$/.test(f))
        .map(f => ({ f, t: fs.statSync(path.join(root, 'tools', f)).mtimeMs }))
        .sort((a, b) => b.t - a.t)
    : [];
  let st = 'fail',
    det = 'no test results file';
  if (resFiles[0]) {
    const j = JSON.parse(read(root, 'tools/' + resFiles[0].f) || '{}');
    const failed = Object.values(j).filter(v => v === false).length;
    const age = (now - resFiles[0].t) / 86400000;
    st = failed === 0 && age <= maxResultAgeDays ? 'pass' : failed ? 'fail' : 'warn';
    det = `${resFiles[0].f}: ${failed} failed, ${age.toFixed(1)} days old`;
  }
  add('tests_recent', 'The latest test results are clean and recent', st, det);
  return out;
}
export const verdict = checks =>
  checks.some(c => c.status === 'fail')
    ? 'fail'
    : checks.some(c => c.status === 'warn')
      ? 'pass_with_warnings'
      : 'pass';
