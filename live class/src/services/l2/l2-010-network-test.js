// L2-010: what a learner's browser needs to measure its own connection to the college server: a tiny ping,
// a download payload and an upload sink of bounded size, the STUN servers the room uses, and a short history of
// their own results. Results are private to the learner. The payloads are capped and each person is limited to
// 60 test requests a minute, so the test cannot be used to load the server.
import { learnerService } from '../../lib/l2.js';

const MAX_DOWN_KB = 512;
const MAX_UP_KB = 256;
const PER_MINUTE = 60;
const KEEP = 20;
const VERDICTS = ['good', 'fair', 'poor', 'bad'];

export function makeLimiter(perMinute = PER_MINUTE, now = () => Date.now()) {
  const hits = new Map();
  return key => {
    const t = now();
    const recent = (hits.get(key) || []).filter(x => t - x < 60000);
    if (recent.length >= perMinute) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    return true;
  };
}

const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : null);

export function cleanReport(b) {
  const out = {
    rttMs: num(b.rttMs, 0, 60000),
    jitterMs: num(b.jitterMs, 0, 60000),
    downKbps: num(b.downKbps, 0, 10_000_000),
    upKbps: num(b.upKbps, 0, 10_000_000),
    verdict: VERDICTS.includes(b.verdict) ? b.verdict : null,
    effectiveType: ['slow-2g', '2g', '3g', '4g'].includes(b.effectiveType) ? b.effectiveType : null,
    candidates: { host: !!b.candidates?.host, srflx: !!b.candidates?.srflx, relay: !!b.candidates?.relay },
  };
  return out;
}

export default learnerService({
  id: 'l2-network-test',
  code: 'L2-010',
  order: 7010,
  text: "Network test support: ping, bounded download and upload payloads, STUN list, and the learner's own result history",
  routes(ctx, T) {
    const allow = makeLimiter();
    const guard = r => {
      if (!allow(r.user.id)) throw new ctx.HttpError(429, 'too_many_tests');
    };

    ctx.route('GET', '/api/v1/learner/net/ping', { need: 'any' }, r => {
      guard(r);
      return { t: Date.now() };
    });

    ctx.route('GET', '/api/v1/learner/net/download', { need: 'any' }, r => {
      guard(r);
      const kb = Math.min(MAX_DOWN_KB, Math.max(1, Math.round(+r.query.kb || 64)));
      return { kb, pad: 'x'.repeat(kb * 1024 - 20) };
    });

    ctx.route('POST', '/api/v1/learner/net/upload', { need: 'any' }, r => {
      guard(r);
      const pad = typeof r.body?.pad === 'string' ? r.body.pad : '';
      if (pad.length > MAX_UP_KB * 1024)
        throw new ctx.HttpError(413, 'payload_too_large', { maxKb: MAX_UP_KB });
      return { received: pad.length, t: Date.now() };
    });

    ctx.route('GET', '/api/v1/learner/net/ice', { need: 'any' }, () => ({
      iceServers: (process.env.LC_STUN || 'stun:stun.l.google.com:19302').split(',').map(urls => ({ urls })),
      relayConfigured: !!process.env.LC_TURN_URL,
    }));

    ctx.route('POST', '/api/v1/learner/net/report', { need: 'any' }, r => {
      const clean = cleanReport(r.body || {});
      if (clean.rttMs === null)
        throw new ctx.HttpError(400, 'validation failed', { errors: ['rttMs is required'] });
      T('net_reports').insert({ userId: r.user.id, at: Date.now(), ...clean });
      const mine = T('net_reports')
        .where(x => x.userId === r.user.id)
        .sort((a, b) => b.at - a.at);
      for (const old of mine.slice(KEEP)) T('net_reports').remove(old.id);
      return { saved: true, kept: Math.min(KEEP, mine.length) };
    });

    ctx.route('GET', '/api/v1/learner/net/history', { need: 'any' }, r => ({
      results: T('net_reports')
        .where(x => x.userId === r.user.id)
        .sort((a, b) => b.at - a.at)
        .map(({ at, rttMs, jitterMs, downKbps, upKbps, verdict, effectiveType, candidates }) => ({
          at,
          rttMs,
          jitterMs,
          downKbps,
          upKbps,
          verdict,
          effectiveType,
          candidates,
        })),
    }));
  },
});
