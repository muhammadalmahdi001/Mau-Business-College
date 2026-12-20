// B11-048: the portal integration test suite: a runnable set of checks for the HTTP portal contract, pointed at any portal (the local stand-in or the college's real one) (LC-532).
import { multi, sget, act } from '../../../lib/b11.js';
const REQUIRED_SYNC = ['users', 'cohorts', 'trainerAssignments', 'timetable'];
export async function runContract({ url, key, probe, timeoutMs = 8000 }) {
  const rows = [];
  const add = (name, ok, detail) => rows.push({ name, ok: !!ok, detail: detail ?? null });
  const call = async (p, o = {}) => {
    const t0 = Date.now();
    try {
      const res = await fetch(url.replace(/\/$/, '') + p, {
        ...o,
        headers: { 'content-type': 'application/json', ...(o.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      let j = null;
      try {
        j = await res.json();
      } catch {}
      return { status: res.status, j, ms: Date.now() - t0 };
    } catch (e) {
      return { status: 0, j: null, error: e.message, ms: Date.now() - t0 };
    }
  };
  const bad = await call('/sync', { headers: { 'x-portal-key': 'definitely-wrong-key' } });
  add('rejects a request with a wrong key', bad.status === 401 || bad.status === 403, 'status ' + bad.status);
  const s = await call('/sync', { headers: { 'x-portal-key': key } });
  add(
    'sync answers 200 with the right key',
    s.status === 200,
    'status ' + s.status + (s.error ? ' ' + s.error : ''),
  );
  const j = s.j || {};
  for (const k of REQUIRED_SYNC) add(`sync has “${k}”`, k in j, null);
  add(
    'sync users have externalId, name, role',
    Array.isArray(j.users) && j.users.length > 0 && j.users.every(u => u.externalId && u.name && u.role),
    null,
  );
  add(
    'sync users carry no password field',
    Array.isArray(j.users) && j.users.every(u => !('pw' in u) && !('password' in u)),
    null,
  );
  add(
    'every user role is one the system knows',
    (j.users || []).every(u => ['admin', 'trainer', 'student', 'auditor', 'support'].includes(u.role)),
    null,
  );
  add(
    'cohort members all exist in users',
    Object.values(j.cohorts || {}).every(c =>
      (c.members || []).every(m => (j.users || []).some(u => u.externalId === m)),
    ),
    null,
  );
  add(
    'timetable rows have ref and cohortId',
    (j.timetable || []).every(t => t.ref && t.cohortId),
    null,
  );
  add('sync answers within 3 seconds', s.ms < 3000, s.ms + ' ms');
  if (probe?.externalId) {
    const ok = await call('/auth', {
      method: 'POST',
      headers: { 'x-portal-key': key },
      body: JSON.stringify({ externalId: probe.externalId, password: probe.password }),
    });
    add(
      'good credentials are accepted',
      ok.status === 200 && ok.j?.externalId === probe.externalId,
      'status ' + ok.status,
    );
    const no = await call('/auth', {
      method: 'POST',
      headers: { 'x-portal-key': key },
      body: JSON.stringify({ externalId: probe.externalId, password: probe.password + 'x' }),
    });
    add('wrong password is refused', no.status === 401, 'status ' + no.status);
  }
  return { passed: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).length, rows };
}
export default multi({
  id: 'portal-contract-suite',
  code: 'B11-048',
  group: 'integ11',
  order: 4148,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-532': [
      'B',
      'A runnable integration suite for the portal contract (key check, sync shape, no passwords, role names, referential integrity, speed, sign-in) is built and passes against the stand-in portal; it is the same suite used on the real portal',
    ],
  },
  name: 'Portal integration test suite for the HTTP contract',
  summary:
    'Runs thirteen checks against a portal URL: a wrong key is refused, the sync document has people, cohorts, assignments and timetable, no passwords leak, roles are known, cohort members exist, answers are fast, and good and bad sign-ins behave. Point it at the stand-in portal for development or at the real one before go-live.',
  actions: [
    act(
      'run',
      'Run against the configured portal',
      'POST',
      '/api/v1/b11/portal/contract-suite',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Check' },
          { key: 'ok', label: 'Passed' },
          { key: 'detail', label: 'Detail' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b11/portal/contract-suite', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, {
        url: 'str:1..300?',
        key: 'str:0..200?',
        probeId: 'str:1..60?',
        probePassword: 'str:1..100?',
      });
      const url = b.url || process.env.LC_PORTAL_URL;
      if (!url) throw new ctx.HttpError(400, 'no_portal_url', { message: 'Set LC_PORTAL_URL or pass url.' });
      if (!/^https?:\/\//.test(url)) throw new ctx.HttpError(400, 'bad_url');
      const out = await runContract({
        url,
        key: b.key ?? process.env.LC_PORTAL_KEY ?? '',
        probe: b.probeId ? { externalId: b.probeId, password: b.probePassword || '' } : undefined,
      });
      ctx.log.audit(r, 'portal.contract_suite', { passed: out.passed, failed: out.failed });
      return { result: out };
    });
  },
});
