import fs from 'node:fs';
export default {
  id: 'recording-playback',
  order: 50,
  codes: {
    'LC-251': ['B', 'In-portal replay API (signed stream)'],
    'LC-252': ['B', 'Replay restricted to authorised participants and staff'],
    'LC-253': ['B', 'Configurable replay availability (policy.replayDays)'],
    'LC-254': ['B', 'Time-limited replay access'],
    'LC-255': ['B', 'HTTP Range seeking'],
    'LC-266': ['B', 'Replay revoked when authorisation expires (rechecked on every stream request)'],
    'LC-265': ['B', 'Recording views and downloads recorded'],
    'LC-384': ['B', 'Authorisation validated on every protected recording request'],
    'LC-263': [
      'P',
      'Controlled download (policy.downloadAllowed or staff)',
      'Watermarking (LC-264) not built',
    ],
  },
  init(ctx) {
    ctx.replay = {
      allowed(session, cls, user, access) {
        if (!access.allowed) return { ok: false, reason: access.reason };
        if (access.relation === 'admin')
          return ctx.breakGlass?.hasGrant(user.id, session.id)
            ? { ok: true }
            : { ok: false, reason: 'admin_access_requires_approved_grant' };
        if (['lead', 'co', 'assessor'].includes(access.relation)) return { ok: true };
        if (session.status !== 'ended') return { ok: false, reason: 'class_not_ended' };
        const until = (session.actualEnd || session.plannedEnd) + (cls.policy.replayDays ?? 90) * 86400000;
        return Date.now() <= until ? { ok: true, until } : { ok: false, reason: 'replay_expired' };
      },
    };
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/link', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id || rec.state !== 'complete')
        throw new ctx.HttpError(404, 'recording_not_available');
      const a = ctx.replay.allowed(r.session, r.cls, r.user, r.access);
      if (!a.ok) throw new ctx.HttpError(403, a.reason);
      return { url: '/api/v1/links/rec/' + ctx.links.sign('rec', rec.id, r.user.id, 900), expiresInSec: 900 };
    });
    ctx.route('GET', '/api/v1/links/rec/:token', { public: true, stream: true }, r => {
      const { id, user } = ctx.links.verify(r.params.token, 'rec');
      const rec = ctx.db.t('recordings').get(id);
      if (
        !rec ||
        rec.state !== 'complete' ||
        !(rec.enc ? fs.existsSync(rec.enc.file) : fs.existsSync(rec.file))
      )
        throw new ctx.HttpError(404, 'recording_not_available');
      const s = ctx.db.t('sessions').get(rec.sessionId),
        cls = ctx.db.t('classes').get(s.classId);
      const a = ctx.replay.allowed(s, cls, user, ctx.authz.resolve(user, s, cls));
      if (!a.ok) {
        ctx.audit.append({
          type: 'authz.denied',
          sessionId: s.id,
          actorId: user.id,
          payload: { path: 'recording.stream', why: a.reason },
        });
        throw new ctx.HttpError(403, a.reason);
      }
      const size = rec.enc ? rec.enc.plainSize : fs.statSync(rec.file).size;
      const range = /bytes=(\d*)-(\d*)/.exec(r.headers.range || '');
      const dl = r.query.dl === '1';
      const staff = ctx.authz.resolve(user, s, cls).relation !== 'student';
      if (dl && !cls.policy.downloadAllowed && !staff) throw new ctx.HttpError(403, 'download_not_permitted');
      let start = 0,
        end = size - 1,
        status = 200;
      if (range) {
        start = range[1] ? +range[1] : 0;
        end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
        if (start > end || start >= size) {
          r.res.writeHead(416, { 'content-range': `bytes */${size}` });
          return r.res.end();
        }
        status = 206;
      }
      if (!range || start === 0) {
        ctx.db.t('rec_views').insert({ recordingId: rec.id, userId: user.id, download: dl, ts: Date.now() });
        ctx.audit.append({
          type: dl ? 'recording.downloaded' : 'recording.viewed',
          sessionId: s.id,
          actorId: user.id,
          actorRole: user.role,
          targetId: rec.id,
          payload: {},
        });
      }
      r.res.writeHead(status, {
        ...ctx.secHeaders,
        'content-type': /\.mp4$/.test(rec.file) ? 'video/mp4' : 'video/webm',
        'accept-ranges': 'bytes',
        'content-length': end - start + 1,
        ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
        ...(dl ? { 'content-disposition': `attachment; filename="class-${s.id}.webm"` } : {}),
        'cache-control': 'private, no-store',
      });
      (rec.enc ? ctx.b11.recEnc.stream(rec, start, end) : fs.createReadStream(rec.file, { start, end })).pipe(
        r.res,
      );
    });
  },
};
