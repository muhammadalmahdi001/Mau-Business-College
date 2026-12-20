// B10-020: server-side recording through the media server's egress: starts by itself when a class with "required" recording goes live, stops when it ends, and the finished file is fetched from object storage into the normal recording pipeline (LC-235, LC-241, LC-130).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, b10t } from '../../../lib/b10.js';
import { twirp, sfuEnv, verifyWebhook } from '../../../lib/b10-livekit.js';
import { sigv4 } from '../../../lib/b10-net.js';
import { objectUrl } from '../414-secure/b10-008-worm-offsite-copy.js';
import { durationSec } from '../../../lib/b10-ffmpeg.js';
export const s3Of = (env = process.env) => ({
  endpoint: (env.LC_SFU_EGRESS_S3_ENDPOINT || '').replace(/\/$/, ''),
  bucket: env.LC_SFU_EGRESS_S3_BUCKET || '',
  region: env.LC_SFU_EGRESS_S3_REGION || 'us-east-1',
  accessKey: env.LC_SFU_EGRESS_S3_ACCESS_KEY || '',
  secretKey: env.LC_SFU_EGRESS_S3_SECRET_KEY || '',
  pathStyle: env.LC_SFU_EGRESS_S3_PATHSTYLE !== '0',
});
export const egressBody = (room, key, c) => ({
  room_name: room,
  layout: 'grid',
  file_outputs: [
    {
      file_type: 'MP4',
      filepath: key,
      s3: {
        access_key: c.accessKey,
        secret: c.secretKey,
        region: c.region,
        bucket: c.bucket,
        endpoint: c.endpoint,
        force_path_style: c.pathStyle,
      },
    },
  ],
});
export const getObject = async (c, key) => {
  const url = objectUrl(c, key);
  const s = sigv4({ method: 'GET', url, region: c.region, accessKey: c.accessKey, secretKey: c.secretKey });
  const res = await fetch(url, { headers: s.headers, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error('s3_get_' + res.status);
  return Buffer.from(await res.arrayBuffer());
};
export default multi({
  id: 'sfu-egress-recorder',
  code: 'B10-020',
  group: 'media10',
  order: 4020,
  who: ['admin'],
  st: 'K',
  closes: {
    'LC-235': [
      'K',
      "Recording can be made on the server by the media server's egress (picture and mixed sound) instead of in the trainer's browser",
    ],
    'LC-241': [
      'K',
      'A class whose policy says recording is required is recorded automatically by the server when it goes live; no trainer action is needed',
    ],
    'LC-130': [
      'K',
      'With server-side recording the server holds the only recording path, so a modified client cannot decline or alter it',
    ],
  },
  limit:
    'REQUEST BODIES, WEBHOOK SIGNATURES AND THE FILE FETCH ARE PROVED AGAINST LOCAL STAND-INS; NO REAL EGRESS SERVICE HAS RUN. Operator: run LiveKit with the egress service and an S3-compatible bucket, set LC_SFU_URL, LC_SFU_KEY, LC_SFU_SECRET and LC_SFU_EGRESS_S3_ENDPOINT, _BUCKET, _REGION, _ACCESS_KEY, _SECRET_KEY; in the media server configuration set the webhook URL to https://<your domain>/api/v1/b10/media/sfu-webhook with the same key; start a class whose recording policy is “required”, end it, and the recording must appear in the replay list within a minute.',
  name: 'Server-side recording: media-server egress started by policy, finished file fetched into the recording pipeline',
  summary:
    'On the “class is live” event, if the class policy is “required” and the media server is active, the service asks the media server to record the whole room (grid layout, mixed audio) to the configured bucket and creates a recording entry marked as server-side. On “class ended” it stops the egress. The media server reports completion to a signed webhook; the service verifies the signature and body hash, downloads the file, computes its SHA-256, stores it read-only and finalises the recording, after which replay, retention, download watermarking and redaction work on it exactly like any other recording. A failure to start raises an alert.',
  actions: [
    sget(
      'Server recordings',
      '/api/v1/b10/media/egress',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'session', label: 'Class' },
          { key: 'state', label: 'State' },
          { key: 'egressId', label: 'Egress' },
          { key: 'note', label: 'Note' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const E = () => b10t(ctx)('egress');
    const sfu = () => sfuEnv(ctx.db.t('kv').get('b9:media')?.v || {});
    const active = () => {
      const e = sfu();
      return !!(
        e.url &&
        e.key &&
        e.secret &&
        ctx.db.t('kv').get('b9:media')?.v?.mode === 'sfu' &&
        s3Of().endpoint
      );
    };
    const start = async session => {
      const cls = ctx.db.t('classes').get(session.classId);
      if (
        cls.policy.recording !== 'required' ||
        ctx.sysconf.recordingEnabled === false ||
        !active() ||
        E().find(x => x.sessionId === session.id && ['starting', 'recording'].includes(x.state))
      )
        return;
      const c = s3Of();
      const row = E().insert({
        sessionId: session.id,
        state: 'starting',
        key: `measur/${session.id}-${Date.now()}.mp4`,
      });
      try {
        const out = await twirp(
          sfu(),
          'Egress',
          'StartRoomCompositeEgress',
          egressBody('lc-' + session.id, row.key, c),
          { roomRecord: true },
        );
        const rec = ctx.db.t('recordings').insert({
          sessionId: session.id,
          startedBy: 'system',
          authorization: 'system:class_policy=required:server_egress',
          state: 'recording',
          startedAt: Date.now(),
          chunks: [],
          lastChunkAt: Date.now(),
          serverEgress: true,
        });
        E().update(row.id, {
          state: 'recording',
          egressId: out.egress_id || out.egressId,
          recordingId: rec.id,
        });
        ctx.audit.append({
          type: 'recording.started',
          sessionId: session.id,
          actorId: 'system',
          actorRole: 'system',
          targetId: rec.id,
          payload: { authorization: 'server_egress', policy: 'required' },
        });
      } catch (e) {
        E().update(row.id, { state: 'failed', error: e.message.slice(0, 200) });
        ctx.kit.alert({
          kind: 'recording.egress_failed',
          key: 'egress:' + session.id,
          sessionId: session.id,
          severity: 'high',
          text: 'Required recording could not start on the media server: ' + e.message.slice(0, 100),
          ttlMs: 3600000,
        });
      }
    };
    const stop = async session => {
      for (const x of E().where(y => y.sessionId === session.id && y.state === 'recording')) {
        try {
          await twirp(sfu(), 'Egress', 'StopEgress', { egress_id: x.egressId }, { roomRecord: true });
          E().update(x.id, { state: 'stopping' });
        } catch (e) {
          E().update(x.id, { error: e.message.slice(0, 200) });
        }
      }
    };
    ctx.bus.on('session.state', ({ session, to }) => {
      if (to === 'live') start(session);
      else if (to === 'ended' || to === 'cancelled') stop(session);
    });
    const finish = async info => {
      const x = E().find(y => y.egressId === (info.egressId || info.egress_id));
      if (!x) return { ignored: 'unknown egress' };
      const rec = ctx.db.t('recordings').get(x.recordingId);
      const fr = (info.fileResults || info.file_results || [])[0];
      if (!fr || String(info.status).includes('FAILED')) {
        E().update(x.id, { state: 'failed', error: String(info.error || info.status) });
        ctx.db.t('recordings').update(rec.id, { state: 'failed', failure: 'egress_failed' });
        ctx.kit.alert({
          kind: 'recording.egress_failed',
          key: 'egress:' + x.sessionId,
          sessionId: x.sessionId,
          severity: 'high',
          text: 'Server-side recording failed',
          ttlMs: 3600000,
        });
        return { failed: true };
      }
      const buf = await getObject(s3Of(), (fr.filename || x.key).replace(/^\//, ''));
      const dir = ctx.recDir(rec.id);
      fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, 'recording.mp4');
      fs.writeFileSync(out, buf);
      fs.chmodSync(out, 0o444);
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      const dur = await durationSec(out);
      ctx.db.t('recordings').update(rec.id, {
        state: 'complete',
        file: out,
        sha256: sha,
        bytes: buf.length,
        durationMs: Math.round((dur ?? (+fr.duration || 0) / 1e9) * 1000),
        totalChunks: 0,
        missing: [],
        finalizedAt: Date.now(),
      });
      E().update(x.id, { state: 'complete', sha256: sha });
      ctx.audit.append({
        type: 'recording.finalized',
        sessionId: x.sessionId,
        actorId: 'system',
        actorRole: 'system',
        targetId: rec.id,
        payload: { state: 'complete', bytes: buf.length, sha256: sha, via: 'server_egress' },
      });
      ctx.bus.emit('recording.state', { recording: ctx.db.t('recordings').get(rec.id), state: 'complete' });
      return { complete: true, sha256: sha };
    };
    ctx.route(
      'POST',
      '/api/v1/b10/media/sfu-webhook',
      { public: true, raw: true, maxBytes: 200000 },
      async r => {
        const secret = sfu().secret;
        if (!secret || !verifyWebhook(secret, r.headers.authorization, r.raw))
          throw new ctx.HttpError(401, 'bad_webhook_signature');
        let ev;
        try {
          ev = JSON.parse(r.raw.toString('utf8'));
        } catch {
          throw new ctx.HttpError(400, 'invalid json');
        }
        if (ev.event === 'egress_ended' && ev.egressInfo) return finish(ev.egressInfo);
        return { ignored: ev.event || 'unknown' };
      },
    );
    ctx.route('GET', '/api/v1/b10/media/egress', { need: 'admin' }, () => ({
      rows: E()
        .all()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50)
        .map(x => ({
          session: ctx.kit.cls(ctx.db.t('sessions').get(x.sessionId) || {})?.title || x.sessionId,
          state: x.state,
          egressId: x.egressId || '-',
          note: x.error || (x.sha256 ? 'sha256 ' + x.sha256.slice(0, 12) : ''),
        })),
    }));
    ctx.b10 = Object.assign(ctx.b10 || {}, { egressStart: start, egressFinish: finish });
  },
});
