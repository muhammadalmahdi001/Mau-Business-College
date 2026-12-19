// B7-092: a trainer picks time ranges of a recording; the server cuts and joins them with ffmpeg (no re-encoding) into a short clip students can be given.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { svc, act, get, tbl, kv, F, b7t } from '../../../lib/b7.js';
const run = (cmd, args, ms = 120000) =>
  new Promise(res => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', d => {
      err = (err + d).slice(-400);
    });
    const t = setTimeout(() => {
      p.kill('SIGKILL');
      res({ code: -1, err: 'timeout' });
    }, ms);
    p.on('error', e => {
      clearTimeout(t);
      res({ code: -2, err: String(e.message) });
    });
    p.on('exit', code => {
      clearTimeout(t);
      res({ code, err });
    });
  });
export const planClip = (file, segs, outDir, id) =>
  segs.map((s, i) => ({
    cmd: 'ffmpeg',
    args: [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(s.from),
      '-to',
      String(s.to),
      '-i',
      file,
      '-c',
      'copy',
      path.join(outDir, `${id}-${i}.webm`),
    ],
  }));
export default svc({
  id: 'ffmpeg-clip-maker',
  code: 'B7-092',
  group: 'record7',
  order: 963,
  scope: 'session',
  who: ['teaching'],
  name: 'Clip maker: time ranges of a recording cut and joined with ffmpeg into a short clip',
  summary:
    'Give up to 10 ranges in seconds (for example 120-300). The server runs ffmpeg once per range with stream copy (no quality loss, fast; cuts land on keyframes, so a range may be a little longer than asked) and joins them with the concat demuxer into one clip stored under the data directory. Arguments are passed as a list, never through a shell. Needs ffmpeg on the server; without it the reply says so and nothing is written. Clips are listed and downloadable by staff.',
  actions: [
    act('make', 'Make a clip', 'POST', '/api/v1/sessions/:sid/b7/clips', kv('clip'), {
      who: ['teaching'],
      fields: [
        { name: 'rid', label: 'Recording', ref: 'recordings', optional: false },
        { name: 'ranges', label: 'Ranges (from-to seconds, one per line)', type: 'lines', optional: false },
        F.text('title', 'Clip title'),
      ],
    }),
    get(
      'Clips',
      '/api/v1/sessions/:sid/b7/clips',
      tbl('clips', 'title|Title', 'seconds|Seconds', 'bytes|Bytes', 'createdAt|Made|time', 'id|Id'),
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('clips');
    const dir = path.join(ctx.cfg.dataDir, 'clips');
    ctx.route('POST', '/api/v1/sessions/:sid/b7/clips', { need: 'teaching', status: 201 }, async r => {
      const b = ctx.validate(r.body, { rid: 'str:1..60', ranges: 'arr:1..10', title: 'str:0..120?' });
      const rec = ctx.db.t('recordings').get(b.rid);
      if (!rec || rec.sessionId !== r.session.id || !rec.file || !fs.existsSync(rec.file))
        throw new ctx.HttpError(404, 'finalised_recording_not_found');
      const segs = b.ranges.map(x => {
        const m = /^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*$/.exec(String(x));
        if (!m || +m[2] <= +m[1] || +m[2] - +m[1] > 3600)
          throw new ctx.HttpError(400, 'bad_range', { range: x });
        return { from: +m[1], to: +m[2] };
      });
      fs.mkdirSync(dir, { recursive: true });
      const id = 'clip_' + Date.now().toString(36);
      const plan = planClip(rec.file, segs, dir, id);
      const files = [];
      for (const p of plan) {
        const x = await run(p.cmd, p.args);
        if (x.code !== 0) {
          files.forEach(f => fs.rmSync(f, { force: true }));
          throw new ctx.HttpError(
            x.code === -2 ? 501 : 502,
            x.code === -2 ? 'ffmpeg_not_installed' : 'ffmpeg_failed',
            { detail: x.err.slice(-200) },
          );
        }
        files.push(p.args[p.args.length - 1]);
      }
      const out = path.join(dir, id + '.webm');
      if (files.length === 1) fs.renameSync(files[0], out);
      else {
        const list = path.join(dir, id + '.txt');
        fs.writeFileSync(list, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
        const x = await run('ffmpeg', [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          list,
          '-c',
          'copy',
          out,
        ]);
        files.forEach(f => fs.rmSync(f, { force: true }));
        fs.rmSync(list, { force: true });
        if (x.code !== 0) throw new ctx.HttpError(502, 'ffmpeg_concat_failed', { detail: x.err.slice(-200) });
      }
      const row = T.insert({
        id,
        sessionId: r.session.id,
        recordingId: rec.id,
        title: b.title || 'Clip',
        file: out,
        seconds: segs.reduce((s, x) => s + (x.to - x.from), 0),
        bytes: fs.statSync(out).size,
        by: r.user.id,
      });
      ctx.log.audit(r, 'b7.clip.made', { seconds: row.seconds, ranges: segs.length }, id);
      return { clip: { id, title: row.title, seconds: row.seconds, bytes: row.bytes } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/clips', { need: 'teaching' }, r => ({
      clips: T.where(c => c.sessionId === r.session.id).map(c => ({
        id: c.id,
        title: c.title,
        seconds: c.seconds,
        bytes: c.bytes,
        createdAt: c.createdAt,
      })),
    }));
    ctx.route('GET', '/api/v1/sessions/:sid/b7/clips/:cid/file', { need: 'teaching' }, r => {
      const c = T.get(r.params.cid);
      if (!c || c.sessionId !== r.session.id || !fs.existsSync(c.file))
        throw new ctx.HttpError(404, 'clip_not_found');
      return {
        __raw: {
          status: 200,
          body: fs.readFileSync(c.file),
          headers: {
            'content-type': 'video/webm',
            'content-disposition': `attachment; filename="${c.id}.webm"`,
          },
        },
      };
    });
  },
});
