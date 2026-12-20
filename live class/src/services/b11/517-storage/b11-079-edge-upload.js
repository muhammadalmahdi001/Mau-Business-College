// B11-079: recording chunks can go to a separate edge host (deploy/edge-upload.js) with the platform's signed tickets, and the platform drains them into the recording afterwards (LC-561).
import { multi, sget, act } from '../../../lib/b11.js';
import { sign } from '../../b9/312-capab/b9-128-signed-recording-upload-ticket.js';
export default multi({
  id: 'edge-upload',
  code: 'B11-079',
  group: 'storage11',
  order: 4179,
  who: ['admin'],
  st: 'B',
  limit:
    'Verified with the edge receiver running on this machine; run it on a separate host to take the upload traffic off the class server.',
  closes: {
    'LC-561': [
      'B',
      'A separate edge receiver (deploy/edge-upload.js) consumes the signed upload tickets and stores chunks; the platform pulls them from the edge, hands them to the normal recording ingest and removes them from the edge',
    ],
  },
  name: 'Edge upload receiver and drain',
  summary:
    'A small separate server accepts recording chunks directly from browsers, checking the same signed, expiring, size-limited tickets, and stores them safely. The class server then pulls the chunks over a private token, feeds each through the normal recording intake (same hashing and duplicate rules), and deletes them from the edge. The ticket secret for the edge is shown once on the admin screen.',
  actions: [
    sget(
      'Edge status',
      '/api/v1/b11/edge/status',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'drain',
      'Drain edge chunks now',
      'POST',
      '/api/v1/b11/edge/drain',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
    act(
      'secret',
      'Show the edge ticket secret',
      'POST',
      '/api/v1/b11/edge/secret',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Show the secret to configure the edge host?' },
    ),
  ],
  routes(ctx) {
    const url = () => (process.env.LC_EDGE_URL || '').replace(/\/$/, ''),
      tok = () => process.env.LC_EDGE_PULL_TOKEN || '';
    const secret = () => ctx.cfg.secrets.linkSecret + ':rec-ticket';
    const st = { drained: 0, failed: 0, last: null, lastError: null };
    const drain = async () => {
      if (!url()) return { skipped: 'LC_EDGE_URL not set' };
      let n = 0;
      for (const rec of ctx.db.t('recordings').where(x => ['recording', 'finalizing'].includes(x.state))) {
        const man = await fetch(`${url()}/manifest/${rec.id}`, {
          headers: { authorization: 'Bearer ' + tok() },
          signal: AbortSignal.timeout(10000),
        })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null);
        if (!man?.chunks?.length) continue;
        const ticket = sign(secret(), {
          sid: rec.sessionId,
          rid: rec.id,
          uid: rec.startedBy,
          exp: Date.now() + 120000,
          maxChunk: 100000,
          maxBytes: 20_000_000,
        });
        for (const c of man.chunks) {
          try {
            const buf = Buffer.from(
              await (
                await fetch(`${url()}/chunk/${rec.id}/${c.n}`, {
                  headers: { authorization: 'Bearer ' + tok() },
                  signal: AbortSignal.timeout(20000),
                })
              ).arrayBuffer(),
            );
            const res = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/b9/cap/rec-ingest/${c.n}`, {
              method: 'PUT',
              headers: { 'x-upload-ticket': ticket, 'content-type': 'application/octet-stream' },
              body: buf,
              signal: AbortSignal.timeout(20000),
            });
            if (!res.ok && res.status !== 409) throw new Error('ingest_' + res.status);
            n++;
            st.drained++;
          } catch (e) {
            st.failed++;
            st.lastError = e.message;
          }
        }
        if (!st.lastError || st.failed === 0)
          await fetch(`${url()}/recording/${rec.id}`, {
            method: 'DELETE',
            headers: { authorization: 'Bearer ' + tok() },
          }).catch(() => {});
      }
      st.last = Date.now();
      return { drained: n };
    };
    ctx.kit.every('b11-edge-drain', 15000, drain, { title: 'Edge upload drain' });
    ctx.b11 = ctx.b11 || {};
    ctx.b11.edgeDrain = drain;
    ctx.route('GET', '/api/v1/b11/edge/status', { need: 'admin' }, () => ({
      result: { configured: !!url(), ...st },
    }));
    ctx.route('POST', '/api/v1/b11/edge/drain', { need: 'admin' }, async () => ({ result: await drain() }));
    ctx.route('POST', '/api/v1/b11/edge/secret', { need: 'admin' }, r => {
      ctx.log.audit(r, 'edge.secret_shown', {});
      return {
        result: {
          EDGE_TICKET_SECRET: secret(),
          note: 'Put this in the edge host’s environment; also set EDGE_PULL_TOKEN there and LC_EDGE_PULL_TOKEN here.',
        },
      };
    });
  },
});
