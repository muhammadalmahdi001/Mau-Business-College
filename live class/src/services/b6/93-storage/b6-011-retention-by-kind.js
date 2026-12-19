// B6-011: separate retention windows for recordings, transcripts, chat, uploaded files and telemetry; shows what each window would dispose today (dry run, legal holds respected).
import { svc, get, tbl, F } from '../../../lib/b6.js';
export const WINDOWS = { recordings: 365, transcripts: 365, chat: 180, files: 730, telemetry: 90 };
export default svc({
  id: 'retention-by-kind',
  code: 'B6-011',
  group: 'storage6',
  order: 610,
  who: ['admin'],
  name: 'Retention by record kind: separate windows for video, transcripts, chat, files and telemetry',
  closes: { 'LC-276': ['B', 'Independent windows per record kind with a per-kind dry run'] },
  summary:
    'Each kind has its own number of days, stored in settings. The report counts what is past its window today and what is protected by a legal hold; changes go through B6-059 (two-person approval); the sweepers B6-012, B6-013 and B6-014 act on the same windows.',
  actions: [
    get(
      'Dry run',
      '/api/v1/b6/retention/kinds',
      tbl(
        'rows',
        'kind|Kind',
        'days|Window (days)',
        'total|Held in total',
        'due|Past window',
        'held|Protected by hold',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('retention-kinds', WINDOWS);
    const held = sid => !!ctx.db.t('legal_holds').find(h => h.sessionId === sid && !h.releasedAt);
    const T = n => ctx.db.t(n);
    const end = sid => {
      const s = T('sessions').get(sid);
      return s ? s.actualEnd || s.plannedEnd : null;
    };
    ctx.retentionKinds = { windows: cfg.get, held, endOf: end };
    const count = (rows, days, sidOf, tsOf) => {
      let due = 0,
        hd = 0;
      for (const x of rows) {
        const sid = sidOf(x);
        const t = tsOf(x);
        if (!t || Date.now() - t < days * 864e5) continue;
        if (sid && held(sid)) hd++;
        else due++;
      }
      return { total: rows.length, due, held: hd };
    };
    ctx.route('GET', '/api/v1/b6/retention/kinds', { need: 'admin' }, () => {
      const w = cfg.get();
      const rows = [
        {
          kind: 'recordings',
          days: w.recordings,
          ...count(
            T('recordings').where(x => ['complete', 'incomplete'].includes(x.state)),
            w.recordings,
            x => x.sessionId,
            x => end(x.sessionId),
          ),
        },
        {
          kind: 'transcripts',
          days: w.transcripts,
          ...count(
            T('captions').all(),
            w.transcripts,
            x => T('recordings').get(x.recordingId)?.sessionId,
            x => end(T('recordings').get(x.recordingId)?.sessionId),
          ),
        },
        {
          kind: 'chat',
          days: w.chat,
          ...count(
            T('chat').where(x => x.text && !x.purged),
            w.chat,
            x => x.sessionId,
            x => end(x.sessionId),
          ),
        },
        {
          kind: 'files',
          days: w.files,
          ...count(
            T('materials')
              .all()
              .flatMap(m => m.versions.map(v => ({ m, v }))),
            w.files,
            x => x.m.sessionId,
            x => x.v.at,
          ),
        },
        {
          kind: 'telemetry',
          days: w.telemetry,
          ...count(
            [...T('quality').all(), ...T('media_events').all()],
            w.telemetry,
            x => x.sessionId,
            x => x.ts,
          ),
        },
      ];
      return { rows, windows: w };
    });
  },
});
