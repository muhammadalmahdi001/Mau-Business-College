// Batch-10 helper (NOT a feature): run ffmpeg/ffprobe with a time limit.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
export const run = (args, { cmd = 'ffmpeg', timeoutMs = 20 * 60000 } = {}) =>
  new Promise((ok, no) => {
    const c = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    c.stderr.on('data', d => {
      err = (err + d).slice(-3000);
    });
    const to = setTimeout(() => {
      c.kill('SIGKILL');
      no(new Error('ffmpeg_timeout'));
    }, timeoutMs);
    c.on('error', e => {
      clearTimeout(to);
      no(e);
    });
    c.on('exit', code => {
      clearTimeout(to);
      code === 0
        ? ok(err)
        : no(
            new Error(
              'ffmpeg_failed: ' + err.split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 300),
            ),
          );
    });
  });
export const durationSec = f =>
  new Promise(ok =>
    execFile(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f],
      (e, so) => ok(e ? null : Math.round(parseFloat(so) * 100) / 100),
    ),
  );
export const hasAudio = f =>
  new Promise(ok =>
    execFile(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f],
      (e, so) => ok(!e && /audio/.test(so)),
    ),
  );
export const FONTS = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
];
export const fontPath = () => process.env.LC_FONT_FILE || FONTS.find(f => fs.existsSync(f)) || null;
export const meanVolume = (f, from, len) =>
  new Promise(ok =>
    execFile(
      'ffmpeg',
      [
        '-hide_banner',
        '-ss',
        String(from),
        '-t',
        String(len),
        '-i',
        f,
        '-vn',
        '-af',
        'volumedetect',
        '-f',
        'null',
        '-',
      ],
      (e, so, se) => {
        const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(se);
        ok(m ? (m[1] === '-inf' ? -Infinity : +m[1]) : null);
      },
    ),
  );
