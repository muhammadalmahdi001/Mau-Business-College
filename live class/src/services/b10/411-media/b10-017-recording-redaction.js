// B10-017: redact parts of a recording (blur the picture, silence the sound, or cut a span) into a new recording while the original is kept as evidence (LC-267).
import fs from 'node:fs';
import path from 'node:path';
import { multi, act, b10t } from '../../../lib/b10.js';
import { hasAudio } from '../../../lib/b10-ffmpeg.js';
import { startDerivative } from './b10-016-recording-watermark.js';
export const buildFilters = (segs, hasA) => {
  const between = s => `between(t\\,${s.fromSec}\\,${s.toSec})`;
  const blur = segs.filter(s => s.mode === 'blur'),
    mute = segs.filter(s => s.mode === 'mute'),
    cut = segs.filter(s => s.mode === 'cut');
  const vf = [],
    af = [];
  for (const s of blur) vf.push(`boxblur=luma_radius=min(w\\,h)/6:luma_power=3:enable='${between(s)}'`);
  for (const s of mute) af.push(`volume=enable='${between(s)}':volume=0`);
  if (cut.length) {
    const keep = cut.map(s => `not(${between(s)})`).join('*');
    vf.push(`select='${keep}',setpts=N/FRAME_RATE/TB`);
    if (hasA) af.push(`aselect='${keep}',asetpts=N/SR/TB`);
  }
  return { vf: vf.join(','), af: hasA ? af.join(',') : '' };
};
export const checkSegments = (segs, durMs) => {
  if (!Array.isArray(segs) || !segs.length || segs.length > 50)
    return 'between 1 and 50 segments are required';
  for (const s of segs) {
    if (!['blur', 'mute', 'cut'].includes(s.mode)) return 'mode must be blur, mute or cut';
    if (!(Number(s.fromSec) >= 0) || !(Number(s.toSec) > Number(s.fromSec)))
      return 'each segment needs 0 <= fromSec < toSec';
    if (durMs && Number(s.fromSec) * 1000 > durMs) return 'segment starts after the recording ends';
  }
  return null;
};
export default multi({
  id: 'recording-redaction',
  code: 'B10-017',
  group: 'media10',
  order: 4017,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  closes: {
    'LC-267': [
      'B',
      'Video can be redacted (blur, mute or cut chosen time spans) into a new recording; the original stays untouched as evidence and every redaction is ledgered with both hashes',
    ],
  },
  name: 'Recording redaction: blur, mute or cut chosen time spans into a derivative recording',
  summary:
    'Staff list time spans (from-second, to-second and a mode) with a written reason. A background job produces a new recording: “blur” blurs the whole picture for the span, “mute” silences the sound, “cut” removes the span from picture and sound. The new recording appears in the class recording list as a redacted derivative; the original file and hash are untouched and both hashes, the spans and the reason go to the ledger. Needs ffmpeg on the server.',
  actions: [
    act(
      'redact',
      'Create redacted copy',
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/redact',
      { type: 'kv' },
      {
        who: ['staff'],
        confirm: 'Create a redacted copy of this recording? The original is kept.',
        fields: [
          { name: 'reason', label: 'Reason', type: 'text' },
          {
            name: 'segments',
            label: 'Spans as JSON, e.g. [{"fromSec":10,"toSec":20,"mode":"blur"}]',
            type: 'text',
          },
        ],
      },
    ),
  ],
  routes(ctx) {
    const D = b10t(ctx)('derivs');
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/redact',
      { need: 'staff', status: 202 },
      async r => {
        const rec = ctx.db.t('recordings').get(r.params.rid);
        if (!rec || rec.sessionId !== r.session.id || rec.state !== 'complete' || !fs.existsSync(rec.file))
          throw new ctx.HttpError(404, 'recording_not_available');
        const b = ctx.validate(r.body, { reason: 'str:5..300', segments: 'arr:50' });
        const bad = checkSegments(b.segments, rec.durationMs);
        if (bad) throw new ctx.HttpError(400, bad);
        const segs = b.segments.map(s => ({ mode: s.mode, fromSec: +s.fromSec, toSec: +s.toSec }));
        const a = await hasAudio(rec.file);
        const { vf, af } = buildFilters(segs, a);
        const row = startDerivative(ctx, {
          kind: 'redaction',
          rec,
          user: r.user,
          session: r.session,
          label: 'Redacted copy',
          extra: {
            segments: segs,
            reason: b.reason,
            audit: { segments: segs, reason: b.reason, sourceSha256: rec.sha256 },
          },
          args: out => [
            '-y',
            '-i',
            rec.file,
            ...(vf ? ['-vf', vf] : []),
            ...(af ? ['-af', af] : []),
            '-c:v',
            'libvpx',
            '-b:v',
            '1500k',
            '-deadline',
            'realtime',
            '-cpu-used',
            '8',
            ...(a ? ['-c:a', 'libopus'] : []),
            out,
          ],
        });
        const watch = setInterval(() => {
          const x = D.get(row.id);
          if (x.status === 'running') return;
          clearInterval(watch);
          if (x.status === 'done')
            ctx.db.t('recordings').insert({
              sessionId: r.session.id,
              state: 'complete',
              startedBy: r.user.id,
              chunks: [],
              startedAt: rec.startedAt,
              finalizedAt: Date.now(),
              file: x.file,
              sha256: x.sha256,
              bytes: x.bytes,
              durationMs: Math.round((x.durationSec || 0) * 1000),
              derivedFrom: rec.id,
              redacted: true,
              redactionReason: b.reason,
              totalChunks: 0,
              missing: [],
            });
        }, 300);
        watch.unref();
        ctx.log.audit(
          r,
          'b10.redaction_requested',
          { recording: rec.id, segments: segs.length, reason: b.reason },
          r.session.id,
        );
        return { id: row.id, status: 'running', segments: segs.length };
      },
    );
  },
});
