// B10-024: automatic captions: the recording's sound is extracted, sent in pieces to a speech-recognition service (OpenAI-compatible API, such as a self-hosted whisper server), and the result becomes a draft caption track that staff review (LC-417).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { multi, act } from '../../../lib/b10.js';
import { run, durationSec, hasAudio } from '../../../lib/b10-ffmpeg.js';
export const asrEnv = (e = process.env) => ({
  url: (e.LC_ASR_URL || '').replace(/\/$/, ''),
  key: e.LC_ASR_KEY || '',
  model: e.LC_ASR_MODEL || 'whisper-1',
  chunkSec: +e.LC_ASR_CHUNK_SEC || 600,
});
export const segmentsToCues = (segs, offsetSec) =>
  segs
    .map(s => ({
      start: Math.round((offsetSec + +s.start) * 1000) / 1000,
      end: Math.round((offsetSec + +s.end) * 1000) / 1000,
      text: String(s.text || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 500),
    }))
    .filter(c => c.text && c.end > c.start);
export const transcribeFile = async (env, file, lang) => {
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(file)], { type: 'audio/mpeg' }), 'audio.mp3');
  fd.append('model', env.model);
  fd.append('response_format', 'verbose_json');
  if (lang) fd.append('language', lang);
  const res = await fetch(env.url + '/v1/audio/transcriptions', {
    method: 'POST',
    headers: env.key ? { authorization: 'Bearer ' + env.key } : {},
    body: fd,
    signal: AbortSignal.timeout(600000),
  });
  if (!res.ok) throw new Error('asr_' + res.status + ': ' + (await res.text()).slice(0, 120));
  const j = await res.json();
  return j.segments || (j.text ? [{ start: 0, end: Math.max(1, j.duration || 1), text: j.text }] : []);
};
export default multi({
  id: 'asr-captions',
  code: 'B10-024',
  group: 'content10',
  order: 4024,
  scope: 'session',
  who: ['staff'],
  st: 'K',
  closes: {
    'LC-417': [
      'K',
      'Automatic speech recognition makes a draft caption track that staff review before it counts as reviewed; the recognition service itself is configured by the operator',
    ],
  },
  limit:
    'THE PIPELINE (AUDIO EXTRACTION, CHUNKING, TIME OFFSETS, DRAFT CAPTIONS) IS TESTED AGAINST A STAND-IN RECOGNITION SERVER; NO REAL SPEECH SERVICE HAS TRANSCRIBED A RECORDING. Operator: run any server that speaks the OpenAI audio-transcription API (for example the open-source faster-whisper-server or whisper.cpp server, or an OpenAI account), set LC_ASR_URL (for example http://asr:8000), LC_ASR_KEY if it needs a key and optionally LC_ASR_MODEL; press “Generate captions” on a finished recording and check the text against what was said.',
  name: 'Automatic captions: speech recognition into a reviewable draft caption track',
  summary:
    "On a finished recording with sound, staff press “Generate captions”. The server extracts the audio (16 kHz mono, compressed), cuts it into pieces of at most 10 minutes so each request stays small, sends each piece to the configured recognition service, shifts every returned time by the piece's start, joins the results into one caption track marked “machine draft” and stores it for the recording. The existing editing and review tools then apply: staff correct cues (originals kept) and mark the track reviewed. Without LC_ASR_URL the answer is 501.",
  actions: [
    act(
      'go',
      'Generate captions',
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/captions/generate',
      { type: 'kv' },
      {
        who: ['staff'],
        fields: [
          {
            name: 'lang',
            label: 'Spoken language (e.g. en, sw)',
            type: 'text',
            default: 'en',
            optional: true,
          },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b10/captions/generate',
      { need: 'staff' },
      async r => {
        const env = asrEnv();
        if (!env.url) throw new ctx.HttpError(501, 'asr_not_configured');
        const rec = ctx.db.t('recordings').get(r.params.rid);
        if (!rec || rec.sessionId !== r.session.id || rec.state !== 'complete' || !fs.existsSync(rec.file))
          throw new ctx.HttpError(404, 'recording_not_available');
        const b = ctx.validate(r.body, { lang: 'str:2..8?' });
        const lang = b.lang || 'en';
        if (!(await hasAudio(rec.file))) throw new ctx.HttpError(422, 'recording_has_no_sound');
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-asr-'));
        try {
          await run(
            [
              '-y',
              '-i',
              rec.file,
              '-vn',
              '-ac',
              '1',
              '-ar',
              '16000',
              '-c:a',
              'libmp3lame',
              '-b:a',
              '32k',
              '-f',
              'segment',
              '-segment_time',
              String(env.chunkSec),
              '-reset_timestamps',
              '1',
              path.join(work, 'part%03d.mp3'),
            ],
            { timeoutMs: 30 * 60000 },
          );
          const parts = fs
            .readdirSync(work)
            .filter(f => f.endsWith('.mp3'))
            .sort();
          if (!parts.length) throw new ctx.HttpError(422, 'no_audio_extracted');
          let offset = 0;
          const cues = [];
          for (const p of parts) {
            const f = path.join(work, p);
            const segs = await transcribeFile(env, f, lang).catch(e => {
              throw new ctx.HttpError(502, 'asr_failed', { message: e.message });
            });
            cues.push(...segmentsToCues(segs, offset));
            offset += (await durationSec(f)) ?? env.chunkSec;
          }
          if (!cues.length) throw new ctx.HttpError(422, 'no_speech_recognised');
          cues.forEach((c, i) => {
            c.i = i;
          });
          const C = ctx.db.t('captions');
          const cur = C.find(c => c.recordingId === rec.id && c.lang === lang);
          const row = {
            recordingId: rec.id,
            lang,
            cues,
            status: 'machine_draft',
            machine: true,
            version: (cur?.version || 0) + 1,
            by: r.user.id,
          };
          cur ? C.update(cur.id, row) : C.insert(row);
          ctx.log.audit(
            r,
            'b10.captions_generated',
            { lang, cues: cues.length, chunks: parts.length, model: env.model },
            rec.id,
          );
          return { cues: cues.length, chunks: parts.length, status: 'machine_draft', version: row.version };
        } finally {
          fs.rmSync(work, { recursive: true, force: true });
        }
      },
    );
  },
});
