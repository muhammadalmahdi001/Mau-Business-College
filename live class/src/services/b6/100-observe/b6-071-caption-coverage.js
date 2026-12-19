// B6-071: for each recorded class, how much of its recorded time has caption cues, and which classes have none or too little.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'caption-coverage',
  code: 'B6-071',
  group: 'observe6',
  order: 717,
  who: ['admin', 'trainer'],
  st: 'P',
  name: 'Caption coverage: share of each recording that has caption cues',
  closes: {
    'LC-417': [
      'P',
      'Caption coverage measured per recording; there is no automatic speech recognition to create captions',
    ],
  },
  limit:
    'Measures the captions that exist (uploaded tracks or live captions). It cannot create them: there is no speech-recognition engine in this build.',
  summary:
    'Covered time = the union of cue intervals within the recording length. Under 80% is flagged so staff can upload a track or enable live captions next time.',
  actions: [
    get(
      'Coverage',
      '/api/v1/b6/observe/caption-coverage',
      tbl('rows', 'recording|Recording', 'class|Class', 'lang|Language', 'coverage|Coverage %', 'flag|Flag'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b6/observe/caption-coverage',
      { need: 'any', roles: ['admin', 'trainer'] },
      r => {
        const rows = [];
        for (const rec of ctx.db.t('recordings').where(x => x.state === 'complete')) {
          const s = ctx.db.t('sessions').get(rec.sessionId);
          if (r.user.role === 'trainer' && !ctx.kit.isStaffRel(ctx.kit.relationOf(r.user, rec.sessionId)))
            continue;
          const dur = (rec.durationMs || (rec.endedAt || 0) - (rec.startedAt || 0)) / 1000;
          const caps = ctx.db.t('captions').where(c => c.recordingId === rec.id && !c.disposed);
          if (!caps.length) {
            rows.push({ recording: rec.id, class: s?.title, lang: '—', coverage: 0, flag: 'No captions' });
            continue;
          }
          for (const c of caps) {
            const iv = (c.cues || [])
              .map(q => [Number(q.start ?? q.s ?? 0), Number(q.end ?? q.e ?? 0)])
              .filter(q => q[1] > q[0])
              .sort((a, b) => a[0] - b[0]);
            let cov = 0,
              cur = null;
            for (const q of iv) {
              if (!cur || q[0] > cur[1]) {
                if (cur) cov += cur[1] - cur[0];
                cur = [...q];
              } else cur[1] = Math.max(cur[1], q[1]);
            }
            if (cur) cov += cur[1] - cur[0];
            const pct = dur > 0 ? Math.min(100, Math.round((100 * cov) / dur)) : 0;
            rows.push({
              recording: rec.id,
              class: s?.title,
              lang: c.lang,
              coverage: pct,
              flag: pct < 80 ? 'Below 80%' : '',
            });
          }
        }
        return { rows };
      },
    );
  },
});
