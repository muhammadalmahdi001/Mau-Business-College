// B3-095: stamps recording replays with a per-viewer visible watermark (name + short code) so a leaked screen capture can be traced; admins can look up which viewer a code belongs to.
import crypto from 'node:crypto';
export default {
  id: 'replay-watermark',
  order: 160.4,
  group: 'integrity',
  codes: {
    'B3-095': [
      'P',
      'Replay watermark: per-viewer visible overlay code and trace-back lookup',
      'visible overlay only, applied in the browser: it deters and traces screen captures but is not forensic video watermarking and can be cropped by someone who edits the capture',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Replay watermark trace',
    summary:
      'Every viewer of a replay sees an overlay with their name and a short code derived from their account and the recording. Paste a code from a leaked capture to find who it was issued to. Lookups are written to the audit ledger.',
    liveGlobal: 'live/b3-095-watermark.js',
    actions: [
      {
        id: 'trace',
        label: 'Trace a code',
        method: 'GET',
        path: '/api/v1/b3/watermark/trace',
        fields: [{ name: 'code', label: 'Code from the capture (e.g. WM-AB12CD34)' }],
        render: {
          type: 'table',
          rows: 'matches',
          cols: [
            { key: 'name', label: 'Viewer' },
            { key: 'externalId', label: 'ID' },
            { key: 'recordingId', label: 'Recording' },
            { key: 'sessionId', label: 'Class' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const sec = ctx.cfg.secrets.linkSecret;
    const code = (uid, rid) =>
      'WM-' +
      crypto
        .createHmac('sha256', sec)
        .update('wm|' + uid + '|' + rid)
        .digest('hex')
        .slice(0, 8)
        .toUpperCase();
    ctx.b3.watermark = { code };
    ctx.route('GET', '/api/v1/b3/watermark/mine', { need: 'any' }, r => {
      const b = ctx.validate(r.query, { recordingId: 'str:1..64' });
      const rec = ctx.db.t('recordings').get(b.recordingId);
      if (!rec) throw new ctx.HttpError(404, 'recording_not_found');
      const s = ctx.db.t('sessions').get(rec.sessionId);
      const ok = ctx.kit.relationOf(r.user, s.id);
      if (!ok) throw new ctx.HttpError(403, 'no_access');
      return {
        code: code(r.user.id, rec.id),
        text: `${r.user.name} · ${code(r.user.id, rec.id)}`,
        issuedAt: Date.now(),
      };
    });
    ctx.route('GET', '/api/v1/b3/watermark/trace', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { code: 'str:6..20' });
      const want = b.code.trim().toUpperCase();
      const matches = [];
      for (const rec of ctx.db.t('recordings').all())
        for (const u of ctx.db.t('users').all())
          if (code(u.id, rec.id) === want)
            matches.push({
              name: u.name,
              externalId: u.externalId,
              recordingId: rec.id,
              sessionId: rec.sessionId,
            });
      ctx.kit.audit(
        'watermark.traced',
        { code: want, found: matches.length },
        { actorId: r.user.id, actorRole: 'admin' },
      );
      return { matches };
    });
  },
};
