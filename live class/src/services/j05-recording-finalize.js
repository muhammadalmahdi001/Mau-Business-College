import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export default {
  id: 'recording-finalize',
  order: 49,
  codes: {
    'LC-245': ['B', 'Complete vs incomplete recordings distinguished (missing segments listed)'],
    'LC-249': ['B', 'SHA-256 checksum of finalised recording'],
    'LC-275': ['B', 'Missing/incomplete recordings never reported as successfully recorded'],
    'LC-273': ['B', 'Recording processing status'],
    'LC-454': ['B', 'Trainer sees recording-processing status'],
    'LC-435': ['B', 'Recording status and duration report'],
    'LC-271': [
      'P',
      'Finalised file written read-only and never overwritten by API',
      'OS-level immutability/object lock not configured',
    ],
  },
  init(ctx) {
    const R = () => ctx.db.t('recordings');
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/finalize', { need: 'staff' }, r => {
      const rec = R().get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (rec.state === 'complete' || rec.state === 'incomplete')
        return { state: rec.state, sha256: rec.sha256 };
      const b = ctx.validate(r.body, { totalChunks: 'int:1..100000', durationMs: 'int:0..86400000' });
      const have = new Set(rec.chunks.map(c => c.n));
      const missing = [];
      for (let i = 0; i < b.totalChunks; i++) if (!have.has(i)) missing.push(i);
      const d = ctx.recDir(rec.id);
      const hash = crypto.createHash('sha256');
      const out = path.join(d, 'recording.webm');
      fs.mkdirSync(d, { recursive: true });
      const fd = fs.openSync(out + '.tmp', 'w');
      let bytes = 0;
      for (let i = 0; i < b.totalChunks; i++)
        if (have.has(i)) {
          const buf = ctx.recChunks.read(rec.id, i);
          fs.writeSync(fd, buf);
          hash.update(buf);
          bytes += buf.length;
        }
      fs.closeSync(fd);
      fs.renameSync(out + '.tmp', out);
      fs.chmodSync(out, 0o444);
      const state = missing.length ? 'incomplete' : 'complete';
      R().update(rec.id, {
        state,
        missing,
        sha256: hash.digest('hex'),
        bytes,
        durationMs: b.durationMs,
        totalChunks: b.totalChunks,
        finalizedAt: Date.now(),
        file: out,
      });
      ctx.log.audit(
        r,
        'recording.finalized',
        { state, missing: missing.length, bytes, sha256: R().get(rec.id).sha256 },
        rec.id,
      );
      ctx.bus.emit('recording.state', { recording: R().get(rec.id), state });
      return { state, missing, sha256: R().get(rec.id).sha256, bytes };
    });
    const pub = x => ({
      id: x.id,
      sessionId: x.sessionId,
      state: x.state,
      startedAt: x.startedAt,
      durationMs: x.durationMs || null,
      bytes: x.bytes || null,
      missing: x.missing || [],
      failure: x.failure || null,
      sha256: x.sha256 || null,
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recordings', { need: 'access' }, r => {
      const staff = ctx.rbac.isStaff(r);
      return {
        recordings: R()
          .where(x => x.sessionId === r.session.id && (staff || x.state === 'complete'))
          .map(x => ({
            ...pub(x),
            playable: x.state === 'complete' && ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok,
          })),
      };
    });
    ctx.route('GET', '/api/v1/reports/recordings', { need: 'any', roles: ['admin', 'trainer'] }, r => ({
      generatedAt: Date.now(),
      recordings: R()
        .all()
        .filter(
          x =>
            r.user.role === 'admin' ||
            ctx.db.t('classes').get(ctx.db.t('sessions').get(x.sessionId).classId).leadId === r.user.id,
        )
        .map(pub),
    }));
  },
};
