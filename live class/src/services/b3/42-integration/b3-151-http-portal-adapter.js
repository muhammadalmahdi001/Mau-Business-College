// B3-151: HTTP adapter to the real college portal: sign-in is checked live against the portal; people, cohorts, trainer assignments and the timetable are pulled into a local snapshot on a schedule (and on demand), because the rest of the system reads them synchronously. Active only when LC_PORTAL_URL is set.
import { autoUi } from '../../../core/kit.js';
const addAction = u => {
  u.actions.push({
    id: 'sync',
    label: 'Sync now',
    method: 'POST',
    path: '/api/v1/b3/portal/sync',
    fields: [],
    render: { type: 'kv' },
  });
  return u;
};
const DEF = { everyMin: 10, staleAlertMin: 30 };
export default {
  id: 'http-portal-adapter',
  order: 210,
  group: 'integration',
  codes: {
    'B3-151': [
      'P',
      'HTTP portal adapter: live authentication + scheduled snapshot sync of directory, cohorts, assignments, timetable',
      "verified only against tools/mock-portal.js: the real portal's actual API shape is unknown and may need a different mapping; pull-only (no write-back)",
    ],
  },
  closes: {
    'LC-511': ['P', 'Identity contract via HTTP adapter (mock-verified)'],
    'LC-513': ['P', 'Timetable contract via HTTP snapshot sync (pull-only, mock-verified)'],
    'LC-514': ['P', 'Enrolment contract via HTTP snapshot sync (mock-verified)'],
    'LC-515': ['P', 'Trainer-assignment contract via HTTP snapshot sync (mock-verified)'],
  },
  ui: addAction(
    autoUi('http-portal-adapter', {
      title: 'Portal connection',
      summary:
        'Set LC_PORTAL_URL and LC_PORTAL_KEY to switch from the demo portal to the real one. Passwords are never stored here: each sign-in is forwarded to the portal. If the portal is unreachable sign-in fails closed. Directory data is refreshed on a schedule and kept (marked stale) if the portal is briefly down.',
      def: DEF,
      labels: { everyMin: 'Sync every (min)', staleAlertMin: 'Alert if data older than (min)' },
      who: ['admin'],
      rows: 'state',
      cols: [
        { key: 'mode', label: 'Mode' },
        { key: 'users', label: 'People' },
        { key: 'cohorts', label: 'Cohorts' },
        { key: 'lastSyncAt', label: 'Last sync', fmt: 'time' },
        { key: 'lastError', label: 'Last error' },
      ],
    }),
  ),
  init(ctx) {
    const base = process.env.LC_PORTAL_URL;
    const key = process.env.LC_PORTAL_KEY || '';
    const snap = { users: [], cohorts: {}, assign: [], timetable: [], at: null, error: null, version: null };
    const sim = ctx.portal;
    const get = async (p, opt = {}) => {
      const res = await fetch(base.replace(/\/$/, '') + p, {
        ...opt,
        headers: { 'x-portal-key': key, 'content-type': 'application/json', ...(opt.headers || {}) },
        signal: AbortSignal.timeout(8000),
      });
      return res;
    };
    const syncNow = async () => {
      try {
        const res = await get('/sync');
        if (!res.ok) throw new Error('portal_' + res.status);
        const j = await res.json();
        const rep = ctx.b3.portalContract?.validate?.(j);
        if (rep && !rep.ok) throw new Error('contract_violation: ' + rep.problems[0]);
        Object.assign(snap, {
          users: j.users || [],
          cohorts: j.cohorts || {},
          assign: j.trainerAssignments || [],
          timetable: j.timetable || [],
          at: Date.now(),
          error: null,
          version: j.version ?? null,
        });
        return { ok: true, users: snap.users.length, cohorts: Object.keys(snap.cohorts).length };
      } catch (e) {
        snap.error = String(e.message).slice(0, 160);
        return { ok: false, error: snap.error };
      }
    };
    ctx.b3.portal = { snapshot: snap, syncNow, mode: base ? 'http' : 'simulated' };
    if (base) {
      const A = {
        kind: 'http',
        authenticate: async (ext, pw) => {
          try {
            const res = await get('/auth', {
              method: 'POST',
              body: JSON.stringify({ externalId: ext, password: pw }),
            });
            if (!res.ok) return null;
            const p = await res.json();
            return p?.externalId ? { externalId: p.externalId, name: p.name, role: p.role } : null;
          } catch (e) {
            ctx.bus.emit('integration.portal_down', { error: e.message });
            return null;
          }
        },
        profile: ext => {
          const u = snap.users.find(x => x.externalId === ext);
          return u && u.active !== false
            ? { externalId: u.externalId, name: u.name, role: u.role, active: true }
            : null;
        },
        cohortIds: () => Object.keys(snap.cohorts),
        isEnrolled: (ext, c) => !!snap.cohorts[c]?.members?.includes(ext),
        cohortsOf: ext =>
          Object.entries(snap.cohorts)
            .filter(([, c]) => c.members?.includes(ext))
            .map(([id, c]) => ({ cohortId: id, course: c.course, unit: c.unit })),
        cohortMembers: c => snap.cohorts[c]?.members || [],
        cohort: id => snap.cohorts[id] && { cohortId: id, ...snap.cohorts[id] },
        trainerAssigned: (ext, c) => snap.assign.some(a => a.externalId === ext && a.cohortId === c),
        timetableConfirms: ref => !!ref && snap.timetable.some(t => t.ref === ref),
        directory: () => snap.users.map(u => ({ externalId: u.externalId, name: u.name, role: u.role })),
      };
      ctx.portal = A;
      syncNow();
    } else ctx.portal = sim;
    ctx.kit.auto('http-portal-adapter', DEF, {
      ranges: { everyMin: '1..1440', staleAlertMin: '5..10080' },
      title: 'Portal sync',
      every: [
        60000,
        async c => {
          if (!base) return { skipped: 'simulated portal' };
          const age = snap.at ? (Date.now() - snap.at) / 60000 : Infinity;
          let r = { skipped: 'not due' };
          if (age >= c.everyMin) r = await syncNow();
          if ((snap.at ? (Date.now() - snap.at) / 60000 : Infinity) > c.staleAlertMin)
            ctx.kit.alert({
              kind: 'integration.portal_stale',
              key: 'portalstale:' + Math.floor(Date.now() / 3600000),
              severity: 'high',
              audience: ctx.kit.adminIds(),
              ttlMs: 3600000,
              text: `Portal data is stale (${snap.error || 'no successful sync'}).`,
            });
          return r;
        },
      ],
      extra: () => ({
        state: [
          {
            mode: base ? 'http (' + new URL(base).host + ')' : 'simulated demo portal',
            users: snap.users.length || (base ? 0 : sim.directory().length),
            cohorts: Object.keys(snap.cohorts).length,
            lastSyncAt: snap.at,
            lastError: snap.error,
          },
        ],
      }),
    });
    ctx.route('POST', '/api/v1/b3/portal/sync', { need: 'any', roles: ['admin'] }, async r => {
      if (!base) return { ok: false, error: 'LC_PORTAL_URL not set: simulated portal in use' };
      const out = await syncNow();
      ctx.kit.audit('portal.sync', out, { actorId: r.user.id, actorRole: 'admin' });
      return out;
    });
  },
};
