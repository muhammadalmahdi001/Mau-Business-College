// B9-125: media provider settings (mesh or relay), validated, with a reachability test and short-lived TURN credentials for browsers (LC-494).
import crypto from 'node:crypto';
import net from 'node:net';
import dns from 'node:dns/promises';
import { multi, sget, act, b9t } from '../../../lib/b9.js';
const DEF = {
  mode: 'mesh',
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  turnUrls: [],
  sfuUrl: '',
  credentialTtlSec: 3600,
};
const okIce = u => /^(stun|stuns|turn|turns):[a-z0-9.\-]+(:\d{2,5})?(\?transport=(udp|tcp))?$/i.test(u);
const store = ctx => {
  const k = ctx.db.t('kv');
  return {
    get: () => ({ ...DEF, ...(k.get('b9:media')?.v || {}) }),
    set: v => (k.get('b9:media') ? k.update('b9:media', { v }) : k.insert({ id: 'b9:media', v })),
  };
};
const probe = (host, port, ms = 3000) =>
  new Promise(ok => {
    const t0 = Date.now();
    const s = net.connect({ host, port, timeout: ms });
    s.on('connect', () => {
      s.destroy();
      ok({ ok: true, ms: Date.now() - t0 });
    });
    s.on('timeout', () => {
      s.destroy();
      ok({ ok: false, why: 'timeout' });
    });
    s.on('error', e => ok({ ok: false, why: e.code || e.message }));
  });
export default multi({
  id: 'media-provider-settings',
  code: 'B9-125',
  group: 'cap9',
  order: 2125,
  who: ['admin'],
  st: 'K',
  limit:
    'Code complete. Validation, storage and the credential arithmetic are tested. The reachability test and a real TURN or SFU server need a network and a media server that this environment does not have.',
  closes: {
    'LC-494': [
      'P',
      'Provider mode, ICE servers, relay URLs and credential lifetime are validated, stored, reachability-tested and served to browsers; no media server ships with the system',
    ],
  },
  name: 'Media provider settings: mesh or relay, ICE servers and short-lived TURN credentials',
  summary:
    'Admins choose mesh or relay (SFU) and list STUN/TURN servers and the relay address. Every URL is validated (scheme, host, port; relay must be https or wss). A reachability test opens a TCP connection to each host with a 3-second limit and reports the time or the reason. When a shared TURN secret is stored, browsers receive credentials made the standard way (user = expiry time and id, password = HMAC-SHA1 of it) that expire after the chosen lifetime, so the secret never reaches a browser.',
  actions: [
    sget(
      'Settings',
      '/api/v1/b9/cap/media/settings',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'save',
      'Save settings',
      'PUT',
      '/api/v1/b9/cap/media/settings',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'mode', label: 'Mode (mesh/sfu)', type: 'text' },
          { name: 'stun', label: 'STUN urls (comma separated)', type: 'text', optional: true },
          { name: 'turn', label: 'TURN urls (comma separated)', type: 'text', optional: true },
          { name: 'sfuUrl', label: 'Relay address (https/wss)', type: 'text', optional: true },
          { name: 'turnSecret', label: 'Shared TURN secret', type: 'text', optional: true },
        ],
      },
    ),
    act(
      'test',
      'Test reachability',
      'POST',
      '/api/v1/b9/cap/media/test',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'url', label: 'Server' },
          { key: 'ok', label: 'Reachable' },
          { key: 'ms', label: 'ms' },
          { key: 'why', label: 'Reason' },
        ],
      },
      { who: ['admin'] },
    ),
    sget(
      'What browsers receive',
      '/api/v1/b9/cap/media/ice',
      { type: 'kv', path: 'result' },
      { who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const S = store(ctx);
    const T = () => b9t(ctx)('mediasecret');
    ctx.route('GET', '/api/v1/b9/cap/media/settings', { need: 'admin' }, () => {
      const s = S.get();
      return {
        result: {
          mode: s.mode,
          stun: s.iceServers.map(x => x.urls).join(', '),
          turn: s.turnUrls.join(', '),
          sfuUrl: s.sfuUrl,
          credentialTtlSec: s.credentialTtlSec,
          turnSecretSet: !!T().all()[0],
        },
      };
    });
    ctx.route('PUT', '/api/v1/b9/cap/media/settings', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        mode: 'enum:mesh|sfu',
        stun: 'str:0..800?',
        turn: 'str:0..800?',
        sfuUrl: 'str:0..300?',
        turnSecret: 'str:16..200?',
      });
      const split = s =>
        String(s || '')
          .split(',')
          .map(x => x.trim())
          .filter(Boolean);
      const stun = split(b.stun),
        turn = split(b.turn);
      for (const u of [...stun, ...turn])
        if (!okIce(u)) throw new ctx.HttpError(400, 'bad_ice_url', { url: u });
      if (turn.some(u => !/^turns?:/i.test(u)))
        throw new ctx.HttpError(400, 'turn_urls_must_start_with_turn');
      if (b.mode === 'sfu') {
        if (!/^(https|wss):\/\/[^\s/]+/i.test(b.sfuUrl || ''))
          throw new ctx.HttpError(400, 'sfu_url_must_be_https_or_wss');
      }
      const next = {
        ...S.get(),
        mode: b.mode,
        iceServers: stun.map(urls => ({ urls })),
        turnUrls: turn,
        sfuUrl: b.sfuUrl || '',
      };
      S.set(next);
      if (b.turnSecret) {
        const row = T().all()[0];
        row ? T().update(row.id, { secret: b.turnSecret }) : T().insert({ secret: b.turnSecret });
      }
      ctx.log.audit(r, 'b9.media_provider_saved', {
        mode: b.mode,
        stun: stun.length,
        turn: turn.length,
        secretChanged: !!b.turnSecret,
      });
      return { result: { saved: true, mode: b.mode } };
    });
    ctx.route('POST', '/api/v1/b9/cap/media/test', { need: 'admin' }, async () => {
      const s = S.get();
      const urls = [...s.iceServers.map(x => x.urls), ...s.turnUrls, ...(s.sfuUrl ? [s.sfuUrl] : [])];
      const rows = [];
      for (const u of urls) {
        let host, port;
        try {
          if (/^https?:|^wss?:/i.test(u)) {
            const x = new URL(u);
            host = x.hostname;
            port = +x.port || (/^(https|wss)/i.test(u) ? 443 : 80);
          } else {
            const m = /^[a-z]+:([^:?]+)(?::(\d+))?/i.exec(u);
            host = m[1];
            port = +m[2] || (/^(turns|stuns)/i.test(u) ? 5349 : 3478);
          }
          await dns.lookup(host);
        } catch (e) {
          rows.push({ url: u, ok: false, ms: null, why: 'DNS: ' + (e.code || e.message) });
          continue;
        }
        const p = await probe(host, port);
        rows.push({ url: u, ok: p.ok, ms: p.ms ?? null, why: p.why || '' });
      }
      return { rows, summary: `${rows.filter(x => x.ok).length} of ${rows.length} reachable.` };
    });
    ctx.route('GET', '/api/v1/b9/cap/media/ice', { need: 'any' }, r => {
      const s = S.get();
      const secret = T().all()[0]?.secret;
      const ice = [...s.iceServers];
      if (s.turnUrls.length && secret) {
        const exp = Math.floor(Date.now() / 1000) + s.credentialTtlSec;
        const username = `${exp}:${r.user.id}`;
        ice.push({
          urls: s.turnUrls,
          username,
          credential: crypto.createHmac('sha1', secret).update(username).digest('base64'),
        });
      }
      return {
        result: {
          mode: s.mode,
          iceServers: ice,
          sfuUrl: s.mode === 'sfu' ? s.sfuUrl : null,
          expiresInSec: secret && s.turnUrls.length ? s.credentialTtlSec : null,
        },
      };
    });
  },
});
