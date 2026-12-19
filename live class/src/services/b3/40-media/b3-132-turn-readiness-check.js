// B3-132: checks whether a TURN relay is configured and reachable from the server, and how many media failures classes had, so you know if students behind strict networks will connect.
import net from 'node:net';
export default {
  id: 'turn-readiness-check',
  order: 190.8,
  group: 'media',
  codes: {
    'B3-132': [
      'P',
      'TURN readiness: configured? server-side TCP reachability, failure rate evidence',
      'a TCP connect from the server does not prove relay credentials work or that UDP is open for clients',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'TURN readiness',
    summary:
      'STUN alone fails for students behind symmetric NAT or strict campus firewalls. This reports whether a TURN server is configured (LC_TURN_URL), whether its host:port accepts a TCP connection from here, and the recent share of failed media connections.',
    actions: [
      {
        id: 'run',
        label: 'Check now',
        method: 'GET',
        path: '/api/v1/b3/media/turn-readiness',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const probe = (host, port) =>
      new Promise(res => {
        const s = net.connect({ host, port, timeout: 3000 });
        s.on('connect', () => {
          s.destroy();
          res('reachable');
        });
        s.on('timeout', () => {
          s.destroy();
          res('timeout');
        });
        s.on('error', e => res('error: ' + e.code));
      });
    ctx.route('GET', '/api/v1/b3/media/turn-readiness', { need: 'any', roles: ['admin'] }, async () => {
      const url = process.env.LC_TURN_URL || '';
      const ev = ctx.db.t('media_events').where(e => e.ts > Date.now() - 14 * 86400000);
      const failed = ev.filter(e => e.state === 'failed').length;
      const m = /^turns?:([^:?]+)(?::(\d+))?/i.exec(url);
      let reach = 'not configured';
      if (m) reach = await probe(m[1], +(m[2] || (url.startsWith('turns') ? 5349 : 3478)));
      return {
        turnConfigured: !!m,
        turnUrl: m ? url.replace(/\/\/.*@/, '//') : null,
        credentialsSet: !!(process.env.LC_TURN_USER && process.env.LC_TURN_PASS),
        tcpReach: reach,
        stunOnly: !m,
        mediaEventsLast14d: ev.length,
        failedLast14d: failed,
        failedSharePct: ev.length ? ctx.kit.stats.round((100 * failed) / ev.length, 1) : null,
        verdict: !m
          ? failed
            ? 'Failures recorded and no TURN: configure one.'
            : 'No TURN: students on strict networks may be unable to connect.'
          : reach === 'reachable'
            ? 'TURN host answers on TCP; confirm UDP and credentials from a real client.'
            : 'TURN configured but not reachable from the server.',
      };
    });
  },
};
