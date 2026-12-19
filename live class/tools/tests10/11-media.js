// Known-answer tests for the ffmpeg-based media services (B10-016, B10-017) using a generated clip with a tone.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { run, durationSec, meanVolume } from '../../src/lib/b10-ffmpeg.js';
import { fingerprint } from '../../src/services/b10/411-media/b10-016-recording-watermark.js';
import { buildFilters, checkSegments } from '../../src/services/b10/411-media/b10-017-recording-redaction.js';
import { mkClass, ended } from '../lib/mk8.js';
import { past } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const P = (p, b, tok = adm.token) => call(tok, 'POST', p, b);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await f();
      if (v) return v;
      await sleep(300);
    }
    return null;
  };
  const cls = mkClass(ctx, { title: 'Media derivs', lead: 'TR001' });
  const s = ended(ctx, cls, past(2));
  ctx.db.t('classes').update(cls.id, { policy: { ...cls.policy, downloadAllowed: true, replayDays: 90 } });
  const dir = ctx.recDir('b10src');
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 'recording.webm');
  await run([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x240:rate=10:duration=6',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=6',
    '-c:v',
    'libvpx',
    '-b:v',
    '300k',
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    '-c:a',
    'libopus',
    src,
  ]);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex');
  fs.chmodSync(src, 0o444);
  const rec = ctx.db.t('recordings').insert({
    sessionId: s.id,
    state: 'complete',
    startedBy: ctx.kit.leadIdOf(s),
    chunks: [],
    startedAt: Date.now() - 9e6,
    file: src,
    sha256: sha,
    bytes: fs.statSync(src).size,
    durationMs: 6000,
    totalChunks: 0,
    missing: [],
  });
  const S = `/api/v1/sessions/${s.id}`;
  const stu = ctx.kit
    .rosterOf(s)
    .map(id => ctx.kit.user(id))
    .find(u => u.role === 'student');
  const stuTok = (await t.login(stu.externalId)).token;
  const leadTok = (await t.login(ctx.kit.user(ctx.kit.leadIdOf(s)).externalId)).token;
  // B10-016 watermark
  ok(
    fingerprint('k', 'r1', 'u1') === fingerprint('k', 'r1', 'u1') &&
      fingerprint('k', 'r1', 'u1') !== fingerprint('k', 'r1', 'u2') &&
      /^[0-9A-F]{12}$/.test(fingerprint('k', 'r1', 'u1')),
    'B10-016 fingerprint is stable per (recording, person), differs between people',
  );
  ctx.db
    .t('classes')
    .update(cls.id, { policy: { ...ctx.db.t('classes').get(cls.id).policy, downloadAllowed: false } });
  ok(
    (await P(`${S}/recordings/${rec.id}/b10/watermark`, {}, stuTok)).s === 403,
    'B10-016 a student is refused when the class does not allow downloads',
  );
  ctx.db
    .t('classes')
    .update(cls.id, { policy: { ...ctx.db.t('classes').get(cls.id).policy, downloadAllowed: true } });
  let r = await P(`${S}/recordings/${rec.id}/b10/watermark`, {}, stuTok);
  ok(r.s === 202 && /^[0-9A-F]{12}$/.test(r.j.fingerprint), 'B10-016 request accepted with a fingerprint');
  const did = r.j.id;
  const done = await until(async () => {
    const x = (await call(stuTok, 'GET', `${S}/b10/derivatives/${did}`)).j;
    return x.status !== 'running' ? x : null;
  });
  ok(
    done?.status === 'done' && Math.abs(done.durationSec - 6) < 0.6 && done.sha256 && done.sha256 !== sha,
    'B10-016 job finished: same length, different file: ' + JSON.stringify(done),
  );
  ok(
    (await call(tr.token, 'GET', `${S}/b10/derivatives/${did}`)).s === 200 &&
      (await call((await t.login('ST040')).token || '', 'GET', `${S}/b10/derivatives/${did}`)).s !== 200,
    'B10-016 only the owner and staff can see the derivative',
  );
  const f1 = path.join(dir, 'a.png'),
    f2 = path.join(dir, 'b.png');
  await run(['-y', '-ss', '2', '-i', src, '-frames:v', '1', f1]);
  const dfile = ctx.db.t('b10_derivs').get(did).file;
  await run(['-y', '-ss', '2', '-i', dfile, '-frames:v', '1', f2]);
  const px = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
  ok(px(f1) !== px(f2), 'B10-016 a frame of the copy differs from the original (text burned in)');
  r = await P(`${S}/b10/derivatives/${did}/link`, {}, stuTok);
  ok(r.s === 200 && /^\/api\/v1\/links\/recd\//.test(r.j.url), 'B10-016 a personal link is issued');
  const dl = await fetch(t.base + r.j.url);
  const buf = Buffer.from(await dl.arrayBuffer());
  ok(
    dl.status === 200 &&
      buf.length === ctx.db.t('b10_derivs').get(did).bytes &&
      /attachment/.test(dl.headers.get('content-disposition')) &&
      ctx.db.t('b10_derivs').get(did).fingerprint,
    'B10-016 download streams the watermarked file',
  );
  ok((await fetch(t.base + r.j.url.slice(0, -3) + 'abc')).status >= 400, 'B10-016 a forged link is refused');
  const lk = await P('/api/v1/b10/media/watermark/lookup', {
    code: done && ctx.db.t('b10_derivs').get(did).fingerprint.toLowerCase(),
  });
  ok(
    lk.j.result.found &&
      lk.j.result.userId === stu.id &&
      (await P('/api/v1/b10/media/watermark/lookup', { code: 'AAAAAAAAAAAA' })).j.result.found === false &&
      (await P('/api/v1/b10/media/watermark/lookup', { code: 'AAAAAAAAAAAA' }, stuTok)).s === 403,
    'B10-016 an auditor can trace a fingerprint to the person; students cannot; unknown code finds nothing',
  );
  // B10-017 redaction
  ok(
    checkSegments([{ mode: 'blur', fromSec: 1, toSec: 2 }], 6000) === null &&
      checkSegments([{ mode: 'zap', fromSec: 1, toSec: 2 }]) &&
      checkSegments([{ mode: 'cut', fromSec: 3, toSec: 3 }]) &&
      checkSegments([]),
    'B10-017 segment validation',
  );
  const fl = buildFilters(
    [
      { mode: 'mute', fromSec: 1, toSec: 2 },
      { mode: 'blur', fromSec: 3, toSec: 4 },
    ],
    true,
  );
  ok(
    fl.af.includes("volume=enable='between(t\\,1\\,2)':volume=0") &&
      fl.vf.includes('boxblur') &&
      buildFilters([{ mode: 'cut', fromSec: 1, toSec: 2 }], true).vf.includes('select='),
    'B10-017 filter strings built',
  );
  ok(
    (
      await P(
        `${S}/recordings/${rec.id}/b10/redact`,
        { reason: 'ok reason', segments: [{ mode: 'mute', fromSec: 1, toSec: 2 }] },
        stuTok,
      )
    ).s === 403 &&
      (await P(`${S}/recordings/${rec.id}/b10/redact`, { reason: 'x', segments: [] }, leadTok)).s === 400,
    'B10-017 student refused; bad request refused',
  );
  const before = ctx.db.t('recordings').count();
  r = await P(
    `${S}/recordings/${rec.id}/b10/redact`,
    {
      reason: 'Student disclosed health details',
      segments: [
        { mode: 'mute', fromSec: 1, toSec: 3 },
        { mode: 'cut', fromSec: 4, toSec: 5 },
      ],
    },
    leadTok,
  );
  ok(r.s === 202, 'B10-017 redaction accepted');
  const rd = await until(async () => {
    const x = ctx.db.t('b10_derivs').get(r.j.id);
    return x.status !== 'running' ? x : null;
  });
  ok(
    rd?.status === 'done' && Math.abs(rd.durationSec - 5) < 0.7,
    'B10-017 one second cut: 6 s → ~5 s: ' + rd?.durationSec + ' ' + (rd?.error || ''),
  );
  const quiet = await meanVolume(rd.file, 1.1, 1.5),
    loud = await meanVolume(rd.file, 0.1, 0.7);
  ok(
    quiet !== null && quiet < -60 && loud > -30,
    `B10-017 muted span is silent (${quiet} dB) while the rest is not (${loud} dB)`,
  );
  const newRec = await until(() => ctx.db.t('recordings').find(x => x.derivedFrom === rec.id && x.redacted));
  ok(
    newRec &&
      newRec.sha256 === rd.sha256 &&
      ctx.db.t('recordings').count() === before + 1 &&
      ctx.db.t('recordings').get(rec.id).sha256 === sha &&
      fs.readFileSync(src).length === ctx.db.t('recordings').get(rec.id).bytes,
    'B10-017 new redacted recording registered, original unchanged',
  );
  ok(
    fs
      .readFileSync(ctx.audit.file, 'utf8')
      .split('\n')
      .some(
        l => l.includes('recording.derivative.created') && l.includes(sha) && l.includes('Student disclosed'),
      ),
    'B10-017 ledger holds the source hash, spans and reason',
  );
}
