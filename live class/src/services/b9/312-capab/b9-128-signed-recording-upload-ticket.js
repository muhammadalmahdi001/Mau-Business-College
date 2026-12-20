// B9-128: a short-lived signed ticket lets an edge uploader send recording chunks without the main portal session, so large media need not pass through the portal web server (LC-561).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b9.js';
const b64 = b => Buffer.from(b).toString('base64url'),
  unb64 = s => Buffer.from(s, 'base64url').toString('utf8');
export const sign = (secret, o) => {
  const body = b64(JSON.stringify(o));
  return body + '.' + crypto.createHmac('sha256', secret).update(body).digest('base64url');
};
export const verify = (secret, t) => {
  const [body, mac] = String(t || '').split('.');
  if (!body || !mac) return { ok: false, why: 'malformed' };
  const want = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(mac),
    b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, why: 'bad_signature' };
  let o;
  try {
    o = JSON.parse(unb64(body));
  } catch {
    return { ok: false, why: 'malformed' };
  }
  if (o.exp < Date.now()) return { ok: false, why: 'expired' };
  return { ok: true, o };
};
export default multi({
  id: 'signed-recording-upload-ticket',
  code: 'B9-128',
  group: 'cap9',
  order: 2128,
  who: ['trainer', 'admin'],
  st: 'B',
  closes: {
    'LC-561': [
      'P',
      'Direct-to-edge upload with signed, expiring, size-limited tickets is implemented on this server; a separate object-storage or edge host that consumes the tickets is not provided',
    ],
  },
  name: 'Signed recording upload ticket: send chunks without passing through the portal session',
  summary:
    'The lead of a class, while a recording is running, can create a ticket good for 15 minutes for that one recording: it names the session, recording and person, the highest chunk number and the largest chunk size (default 20 MB), and is signed with HMAC-SHA256. A separate uploader can then PUT chunks to the ingest route carrying only the ticket (no login). The server checks signature, expiry, chunk number, size and that the recording is still open, then stores the chunk exactly like the normal route (same hash, same duplicate and conflict rules).',
  actions: [
    act(
      'create',
      'Create ticket',
      'POST',
      '/api/v1/b9/cap/rec-ticket',
      { type: 'kv', path: 'result' },
      {
        who: ['trainer', 'admin'],
        fields: [
          { name: 'sessionId', label: 'Session id', type: 'text' },
          { name: 'recordingId', label: 'Recording id', type: 'text' },
          { name: 'minutes', label: 'Valid minutes', type: 'number', default: 15, optional: true },
        ],
      },
    ),
    sget(
      'Check a ticket',
      '/api/v1/b9/cap/rec-ticket/check',
      { type: 'kv', path: 'result' },
      { who: ['trainer', 'admin'], fields: [{ name: 'ticket', label: 'Ticket', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    const R = () => ctx.db.t('recordings');
    const secret = () => ctx.cfg.secrets.linkSecret + ':rec-ticket';
    ctx.route('POST', '/api/v1/b9/cap/rec-ticket', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.body, {
        sessionId: 'str:3..64',
        recordingId: 'str:3..64',
        minutes: 'int:1..60?',
      });
      const rec = R().get(b.recordingId);
      if (!rec || rec.sessionId !== b.sessionId) throw new ctx.HttpError(404, 'recording_not_found');
      if (rec.startedBy !== r.user.id) throw new ctx.HttpError(403, 'only_initiator_may_issue');
      if (rec.state !== 'recording') throw new ctx.HttpError(409, 'recording_not_open');
      const o = {
        sid: rec.sessionId,
        rid: rec.id,
        uid: r.user.id,
        exp: Date.now() + (b.minutes || 15) * 60000,
        maxChunk: 100000,
        maxBytes: 20_000_000,
      };
      ctx.log.audit(r, 'b9.rec_ticket_issued', { recordingId: rec.id, expires: o.exp }, rec.id);
      return {
        result: { ticket: sign(secret(), o), expiresAt: o.exp, ingest: '/api/v1/b9/cap/rec-ingest/{n}' },
      };
    });
    ctx.route('GET', '/api/v1/b9/cap/rec-ticket/check', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const v = verify(secret(), r.query.ticket);
      return {
        result: v.ok
          ? { valid: true, recordingId: v.o.rid, expiresInSec: Math.round((v.o.exp - Date.now()) / 1000) }
          : { valid: false, why: v.why },
      };
    });
    ctx.route('PUT', '/api/v1/b9/cap/rec-ingest/:n', { public: true, raw: true, maxBytes: 20_000_000 }, r => {
      const v = verify(secret(), r.headers['x-upload-ticket']);
      if (!v.ok) throw new ctx.HttpError(401, 'ticket_' + v.why);
      const o = v.o,
        n = +r.params.n;
      if (!Number.isInteger(n) || n < 0 || n > o.maxChunk) throw new ctx.HttpError(400, 'bad_chunk_index');
      if (!r.raw?.length) throw new ctx.HttpError(400, 'empty_chunk');
      if (r.raw.length > o.maxBytes) throw new ctx.HttpError(413, 'chunk_too_large');
      const rec = R().get(o.rid);
      if (!rec || rec.sessionId !== o.sid) throw new ctx.HttpError(404, 'recording_not_found');
      if (!['recording', 'finalizing'].includes(rec.state)) throw new ctx.HttpError(409, 'recording_closed');
      const h = crypto.createHash('sha256').update(r.raw.toString('latin1')).digest('hex');
      const prior = rec.chunks.find(c => c.n === n);
      if (prior) {
        if (prior.sha256 === h) return { n, duplicate: true };
        throw new ctx.HttpError(409, 'chunk_conflict');
      }
      ctx.recChunks.write(rec.id, n, r.raw);
      rec.chunks.push({ n, size: r.raw.length, sha256: h, at: Date.now(), via: 'ticket' });
      rec.lastChunkAt = Date.now();
      ctx.save();
      return { n, size: r.raw.length };
    });
  },
});
