import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from '../core/util.js';
export default {
  id: 'recording-upload',
  order: 48,
  codes: {
    'LC-248': ['B', 'Secure chunked upload with authorisation per chunk'],
    'LC-246': ['B', 'Manifest with ordered, hashed segments'],
    'LC-244': [
      'B',
      'Interruptions and failures recorded (stalled recording sweeper + client failure report)',
    ],
  },
  init(ctx) {
    const R = () => ctx.db.t('recordings');
    const dir = id => path.join(ctx.cfg.dataDir, 'recordings', id);
    ctx.recDir = dir;
    // every live chunk goes through ctx.recChunks so a service (B12-004) can seal chunks at rest without the routes knowing
    ctx.recChunks = {
      sealed: false,
      write: (recId, n, buf) => {
        fs.mkdirSync(dir(recId), { recursive: true });
        fs.writeFileSync(path.join(dir(recId), n + '.part'), buf);
      },
      read: (recId, n) => fs.readFileSync(path.join(dir(recId), n + '.part')),
    };
    ctx.route(
      'PUT',
      '/api/v1/sessions/:sid/recordings/:rid/chunks/:n',
      { need: 'staff', raw: true, maxBytes: 20_000_000 },
      r => {
        const rec = R().get(r.params.rid);
        if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
        if (rec.startedBy !== r.user.id) throw new ctx.HttpError(403, 'only_initiator_uploads');
        if (!['recording', 'finalizing'].includes(rec.state))
          throw new ctx.HttpError(409, 'recording_closed');
        const n = +r.params.n;
        if (!Number.isInteger(n) || n < 0 || n > 100000) throw new ctx.HttpError(400, 'bad_chunk_index');
        if (!r.raw?.length) throw new ctx.HttpError(400, 'empty_chunk');
        const h = sha256(r.raw.toString('latin1'));
        const prior = rec.chunks.find(c => c.n === n);
        if (prior) {
          if (prior.sha256 === h) return { n, duplicate: true };
          throw new ctx.HttpError(409, 'chunk_conflict');
        }
        ctx.recChunks.write(rec.id, n, r.raw);
        rec.chunks.push({ n, size: r.raw.length, sha256: h, at: Date.now() });
        rec.lastChunkAt = Date.now();
        ctx.save();
        return { n, size: r.raw.length };
      },
    );
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/failure', { need: 'staff' }, r => {
      const rec = R().get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (rec.state === 'complete') throw new ctx.HttpError(409, 'recording_already_complete');
      const b = ctx.validate(r.body, { reason: 'str:3..200' });
      R().update(rec.id, { state: 'failed', failure: b.reason });
      ctx.log.audit(r, 'recording.failed', { reason: b.reason }, rec.id);
      ctx.rt.publish(r.session.id, 'recording.state', { recording: false, failed: true });
      ctx.bus.emit('recording.state', { recording: R().get(rec.id), state: 'failed' });
      return { ok: true };
    });
    const t = setInterval(() => {
      for (const rec of R().where(x => x.state === 'recording' && Date.now() - x.lastChunkAt > 120000)) {
        R().update(rec.id, { state: 'interrupted', failure: 'no_chunks_for_120s' });
        ctx.audit.append({
          type: 'recording.interrupted',
          sessionId: rec.sessionId,
          targetId: rec.id,
          payload: { chunks: rec.chunks.length },
        });
        ctx.rt.publish(rec.sessionId, 'recording.state', { recording: false, failed: true });
        ctx.bus.emit('recording.state', { recording: rec, state: 'failed' });
      }
    }, 15000);
    t.unref();
    ctx.timers.push(t);
  },
};
