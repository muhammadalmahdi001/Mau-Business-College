// B10-016: per-viewer watermarked copy of a recording for download (traceable fingerprint burned into the picture) (LC-263, LC-264).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act, b10t } from '../../../lib/b10.js';
import { run, durationSec, fontPath } from '../../../lib/b10-ffmpeg.js';
export const fingerprint = (secret, recId, userId) =>
  crypto
    .createHmac('sha256', secret)
    .update(recId + '|' + userId)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
export const wmFilter = (font, f1, f2) =>
  `drawtext=fontfile=${font}:textfile=${f1}:fontcolor=white@0.55:box=1:boxcolor=black@0.35:boxborderw=6:fontsize=h/30:x=16:y=h-th-16,drawtext=fontfile=${font}:textfile=${f2}:fontcolor=white@0.45:fontsize=h/38:x=w-tw-16:y=16`;
export const startDerivative = (ctx, { kind, rec, user, session, args, label, extra = {} }) => {
  const D = b10t(ctx)('derivs');
  const row = D.insert({
    kind,
    recordingId: rec.id,
    sessionId: session.id,
    userId: user.id,
    status: 'running',
    startedAt: Date.now(),
    label,
    ...extra,
  });
  const dir = path.join(ctx.recDir(rec.id), 'derived');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, row.id + '.webm');
  (async () => {
    try {
      await run(args(out));
      const bytes = fs.statSync(out).size;
      const sha = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
      const dur = await durationSec(out);
      fs.chmodSync(out, 0o444);
      D.update(row.id, {
        status: 'done',
        file: out,
        bytes,
        sha256: sha,
        durationSec: dur,
        finishedAt: Date.now(),
      });
      ctx.audit.append({
        type: 'recording.derivative.created',
        sessionId: session.id,
        actorId: user.id,
        actorRole: user.role,
        targetId: rec.id,
        payload: {
          derivative: row.id,
          kind,
          sha256: sha,
          sourceSha256: rec.sha256 || null,
          ...(extra.audit || {}),
        },
      });
    } catch (e) {
      D.update(row.id, { status: 'failed', error: String(e.message).slice(0, 300), finishedAt: Date.now() });
    }
  })();
  return row;
};
export const derivRoutes = ctx => {
  const D = b10t(ctx)('derivs');
  const pub = x => ({
    id: x.id,
    kind: x.kind,
    recordingId: x.recordingId,
    status: x.status,
    error: x.error || null,
    bytes: x.bytes || null,
    durationSec: x.durationSec || null,
    sha256: x.sha256 || null,
    label: x.label,
  });
  ctx.route('GET', '/api/v1/sessions/:sid/b10/derivatives/:did', { need: 'access' }, r => {
    const x = D.get(r.params.did);
    if (!x || x.sessionId !== r.session.id || (x.userId !== r.user.id && !ctx.rbac.isStaff(r)))
      throw new ctx.HttpError(404, 'not_found');
    return pub(x);
  });
  ctx.route('POST', '/api/v1/sessions/:sid/b10/derivatives/:did/link', { need: 'access' }, r => {
    const x = D.get(r.params.did);
    if (
      !x ||
      x.sessionId !== r.session.id ||
      x.status !== 'done' ||
      (x.userId !== r.user.id && !ctx.rbac.isStaff(r))
    )
      throw new ctx.HttpError(404, 'not_available');
    const a = ctx.replay.allowed(r.session, r.cls, r.user, r.access);
    if (!a.ok) throw new ctx.HttpError(403, a.reason);
    return { url: '/api/v1/links/recd/' + ctx.links.sign('recd', x.id, r.user.id, 900), expiresInSec: 900 };
  });
  ctx.route('GET', '/api/v1/links/recd/:token', { public: true, stream: true }, r => {
    const { id, user } = ctx.links.verify(r.params.token, 'recd');
    const x = D.get(id);
    if (!x || x.status !== 'done' || !fs.existsSync(x.file)) throw new ctx.HttpError(404, 'not_available');
    const s = ctx.db.t('sessions').get(x.sessionId);
    const a = ctx.replay.allowed(
      s,
      ctx.db.t('classes').get(s.classId),
      user,
      ctx.authz.resolve(user, s, ctx.db.t('classes').get(s.classId)),
    );
    if (!a.ok) throw new ctx.HttpError(403, a.reason);
    ctx.audit.append({
      type: 'recording.derivative.downloaded',
      sessionId: s.id,
      actorId: user.id,
      actorRole: user.role,
      targetId: x.recordingId,
      payload: { derivative: x.id, kind: x.kind },
    });
    r.res.writeHead(200, {
      ...ctx.secHeaders,
      'content-type': 'video/webm',
      'content-length': fs.statSync(x.file).size,
      'content-disposition': `attachment; filename="class-${s.id}-${x.kind}.webm"`,
      'cache-control': 'private, no-store',
    });
    fs.createReadStream(x.file).pipe(r.res);
  });
};
export default multi({
  id: 'recording-watermark',
  code: 'B10-016',
  group: 'media10',
  order: 4016,
  scope: 'session',
  who: ['member'],
  st: 'B',
  closes: {
    'LC-264': [
      'B',
      "Downloaded recordings are re-encoded with the viewer's name and a traceable fingerprint burned into the picture; a leaked copy can be traced back through the ledger",
    ],
    'LC-263': [
      'B',
      'Controlled download: allowed by class policy or for staff, always as a personal watermarked copy, every download ledgered',
    ],
  },
  name: 'Recording watermark: personal, traceable copy for every download',
  summary:
    "Asking for a download creates a background job that re-encodes the recording with two overlays burned into the picture: the viewer's name, id and the date, and a 12-character fingerprint made from a keyed hash of the recording and the viewer. The original is never altered. When the job is done a personal 15-minute link is issued; each download is ledgered. An auditor can paste a fingerprint read from a leaked copy and the service names the person it was issued to.",
  actions: [
    act(
      'make',
      'Prepare my watermarked copy',
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/watermark',
      { type: 'kv' },
      { who: ['member'] },
    ),
    act(
      'lookup',
      'Trace a fingerprint',
      'POST',
      '/api/v1/b10/media/watermark/lookup',
      { type: 'kv', path: 'result' },
      {
        who: ['admin', 'auditor'],
        fields: [{ name: 'code', label: 'Fingerprint read from the copy', type: 'text' }],
      },
    ),
  ],
  routes(ctx) {
    derivRoutes(ctx);
    const D = b10t(ctx)('derivs');
    const secret = () => ctx.cfg.secrets.linkSecret;
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/watermark',
      { need: 'access', status: 202 },
      r => {
        const rec = ctx.db.t('recordings').get(r.params.rid);
        if (!rec || rec.sessionId !== r.session.id || rec.state !== 'complete' || !fs.existsSync(rec.file))
          throw new ctx.HttpError(404, 'recording_not_available');
        const a = ctx.replay.allowed(r.session, r.cls, r.user, r.access);
        if (!a.ok) throw new ctx.HttpError(403, a.reason);
        if (!ctx.rbac.isStaff(r) && !r.cls.policy.downloadAllowed)
          throw new ctx.HttpError(403, 'download_not_permitted');
        const font = fontPath();
        if (!font)
          throw new ctx.HttpError(501, 'no_font_installed', {
            hint: 'install a TrueType font or set LC_FONT_FILE',
          });
        const prev = D.find(
          x =>
            x.kind === 'watermark' &&
            x.recordingId === rec.id &&
            x.userId === r.user.id &&
            x.status !== 'failed',
        );
        if (prev) return { id: prev.id, status: prev.status, fingerprint: prev.fingerprint };
        const fp = fingerprint(secret(), rec.id, r.user.id);
        fs.mkdirSync(ctx.recDir(rec.id), { recursive: true });
        const t1 = path.join(ctx.recDir(rec.id), `wm-${r.user.id}-1.txt`),
          t2 = path.join(ctx.recDir(rec.id), `wm-${r.user.id}-2.txt`);
        const clean = s =>
          String(s)
            .replace(/[^\p{L}\p{N} .@_-]/gu, '')
            .slice(0, 60);
        fs.writeFileSync(
          t1,
          `${clean(r.user.name)} · ${clean(r.user.externalId || r.user.id)} · ${new Date().toISOString().slice(0, 10)}`,
        );
        fs.writeFileSync(t2, `ID ${fp}`);
        const row = startDerivative(ctx, {
          kind: 'watermark',
          rec,
          user: r.user,
          session: r.session,
          label: 'Watermarked copy',
          extra: { fingerprint: fp, audit: { fingerprint: fp } },
          args: out => [
            '-y',
            '-i',
            rec.file,
            '-vf',
            wmFilter(font, t1, t2),
            '-c:v',
            'libvpx',
            '-b:v',
            '1500k',
            '-deadline',
            'realtime',
            '-cpu-used',
            '8',
            '-c:a',
            'copy',
            out,
          ],
        });
        D.update(row.id, { fingerprint: fp });
        ctx.log.audit(r, 'b10.watermark_requested', { recording: rec.id, fingerprint: fp }, r.session.id);
        return { id: row.id, status: 'running', fingerprint: fp };
      },
    );
    ctx.route(
      'POST',
      '/api/v1/b10/media/watermark/lookup',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const b = ctx.validate(r.body, { code: 'str:12..12' });
        const code = b.code.toUpperCase();
        const hit = D.where(x => x.kind === 'watermark' && x.fingerprint === code)[0];
        ctx.log.audit(r, 'b10.watermark_lookup', { code, found: !!hit });
        if (!hit) return { result: { found: false } };
        const u = ctx.db.t('users').get(hit.userId);
        return {
          result: {
            found: true,
            issuedTo: u?.name || hit.userId,
            userId: hit.userId,
            recordingId: hit.recordingId,
            issuedAt: new Date(hit.startedAt).toISOString(),
            downloads: ctx.audit.count?.() ?? undefined,
          },
        };
      },
    );
  },
});
