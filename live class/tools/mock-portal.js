// Mock college portal implementing the HTTP portal contract used by B3-151. Run: node tools/mock-portal.js [port]
// Contract: header X-Portal-Key required. POST /auth {externalId,password} → 200 {externalId,name,role} | 401.  GET /sync → {version,users,cohorts,trainerAssignments,timetable}
import http from 'node:http';
export const demo = () => {
  const users = [
    { externalId: 'ADM001', name: 'Grace Admin', role: 'admin', active: true, pw: 'demo123' },
    { externalId: 'TR001', name: 'Wanjiru Kamau', role: 'trainer', active: true, pw: 'demo123' },
    { externalId: 'TR002', name: 'Otieno Odhiambo', role: 'trainer', active: true, pw: 'demo123' },
    ...Array.from({ length: 8 }, (_, i) => ({
      externalId: 'MS' + String(i + 1).padStart(3, '0'),
      name: 'Mock Student ' + (i + 1),
      role: 'student',
      active: true,
      pw: 'demo123',
    })),
  ];
  return {
    version: 1,
    users,
    cohorts: {
      'M2026-A': {
        course: 'DICT',
        unit: 'U1',
        members: users.filter(u => u.role === 'student').map(u => u.externalId),
      },
    },
    trainerAssignments: [{ externalId: 'TR001', cohortId: 'M2026-A' }],
    timetable: [
      {
        ref: 'TT-1001',
        cohortId: 'M2026-A',
        title: 'Networking basics',
        startAt: Date.now() + 86400000,
        endAt: Date.now() + 86400000 + 3600000,
        leadExternalId: 'TR001',
      },
    ],
  };
};
export function startMockPortal({ port = 0, key = 'mock-key', data = demo() } = {}) {
  const state = { data, hits: 0, failSync: false, authCalls: 0 };
  const server = http.createServer((req, res) => {
    state.hits++;
    const send = (c, o) => {
      res.writeHead(c, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (req.headers['x-portal-key'] !== key) return send(401, { error: 'bad_key' });
    if (req.method === 'GET' && req.url === '/sync') {
      if (state.failSync) return send(503, { error: 'down' });
      const { users, ...rest } = state.data;
      return send(200, { ...rest, users: users.map(({ pw, ...u }) => u) });
    }
    if (req.method === 'POST' && req.url === '/auth') {
      let b = '';
      req.on('data', d => (b += d));
      return req.on('end', () => {
        state.authCalls++;
        let j = {};
        try {
          j = JSON.parse(b);
        } catch {}
        const u = state.data.users.find(
          x => x.externalId === j.externalId && x.pw === j.password && x.active,
        );
        u
          ? send(200, { externalId: u.externalId, name: u.name, role: u.role })
          : send(401, { error: 'invalid' });
      });
    }
    if (req.method === 'POST' && req.url === '/timetable-update') {
      let b = '';
      req.on('data', d => (b += d));
      return req.on('end', () => {
        if (state.failUpdate) return send(503, { error: 'down' });
        state.updates = state.updates || [];
        state.updates.push({
          headers: {
            ts: req.headers['x-timestamp'],
            sig: req.headers['x-signature'],
            id: req.headers['x-change-id'],
          },
          body: b,
        });
        send(200, { ok: true });
      });
    }
    send(404, { error: 'not_found' });
  });
  return new Promise(ok =>
    server.listen(port, '127.0.0.1', () =>
      ok({
        server,
        state,
        url: 'http://127.0.0.1:' + server.address().port,
        key,
        close: () => new Promise(r => server.close(r)),
      }),
    ),
  );
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await startMockPortal({ port: +(process.argv[2] || 4010) });
  console.log('mock portal on', m.url, 'key', m.key);
}
