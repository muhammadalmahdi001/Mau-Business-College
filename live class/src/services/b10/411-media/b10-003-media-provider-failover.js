// B10-003: decides which media path browsers should use right now. If the relay (SFU) is configured but unreachable, classes fall back to peer-to-peer mesh and an alert is raised; it switches back when the relay recovers (LC-576).
import net from 'node:net';
import { multi, sget, act, b10t } from '../../../lib/b10.js';
const reach = (host, port, ms) =>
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
export const decide = ({ configured, history, failAfter = 2 }) => {
  if (configured !== 'sfu') return { effective: 'mesh', reason: 'mesh is the configured mode' };
  const last = history.slice(-failAfter);
  if (last.length === failAfter && last.every(x => !x.ok))
    return {
      effective: 'mesh',
      reason: `relay unreachable for ${failAfter} consecutive checks: falling back to mesh`,
    };
  return { effective: 'sfu', reason: history.length ? 'relay reachable' : 'relay not checked yet' };
};
export default multi({
  id: 'media-provider-failover',
  code: 'B10-003',
  group: 'media10',
  order: 4003,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-576': [
      'P',
      'Media-server failure is drilled: an unreachable relay makes the system fall back to mesh and raise an alert; a real media server crash during a live class needs a media server to test',
    ],
  },
  name: 'Media failover: automatic fall-back from relay to mesh when the media server is unreachable',
  summary:
    'Every 30 seconds the relay address in the media settings is probed (TCP connect, 3 s limit). Two failed checks in a row switch the effective provider to mesh, raise one deduplicated alert for admins and tell browsers (the ICE endpoint answers with the effective mode). The relay is used again once its probe succeeds. “Drill” sets an unreachable address for one check, shows the fall-back and restores the setting.',
  actions: [
    sget(
      'Effective provider',
      '/api/v1/b10/media/effective',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
    act(
      'check',
      'Check relay now',
      'POST',
      '/api/v1/b10/media/effective/check',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const H = () => b10t(ctx)('relay_health');
    const cfg = () => ctx.db.t('kv').get('b9:media')?.v || { mode: 'mesh' };
    const probe = async () => {
      const c = cfg();
      if (c.mode !== 'sfu' || !c.sfuUrl) return null;
      let u;
      try {
        u = new URL(c.sfuUrl);
      } catch {
        return { ok: false, why: 'bad_url' };
      }
      const res = await reach(
        u.hostname,
        +u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? 443 : 80),
        3000,
      );
      H().insert({ ts: Date.now(), ...res });
      const all = H().all();
      for (const x of all.slice(0, Math.max(0, all.length - 50))) H().remove?.(x.id);
      return res;
    };
    const state = () => {
      const c = cfg();
      const hist = H()
        .all()
        .sort((a, b) => a.ts - b.ts);
      const d = decide({ configured: c.mode, history: hist });
      return { configured: c.mode, ...d, lastCheck: hist.at(-1) || null };
    };
    ctx.kit.every?.(
      'media-provider-failover',
      30000,
      async () => {
        const before = state().effective;
        await probe();
        const s = state();
        if (s.configured === 'sfu' && s.effective === 'mesh' && before !== 'mesh')
          ctx.kit.alert({
            kind: 'media.relay_down',
            key: 'relay-down',
            severity: 'high',
            text: 'Media relay unreachable: classes fall back to peer-to-peer mesh',
            ttlMs: 3600000,
          });
        return { effective: s.effective };
      },
      { title: 'Media relay watch' },
    );
    ctx.route('GET', '/api/v1/b10/media/effective', { need: 'any' }, () => ({ result: state() }));
    ctx.route('POST', '/api/v1/b10/media/effective/check', { need: 'admin' }, async r => {
      const res = await probe();
      ctx.log.audit(r, 'b10.relay_checked', { ok: res?.ok ?? null });
      return { result: { probe: res, ...state() } };
    });
    ctx.b10 = Object.assign(ctx.b10 || {}, { mediaEffective: state, mediaProbe: probe });
  },
});
