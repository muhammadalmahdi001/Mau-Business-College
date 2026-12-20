// B3-080: builds a chapter list for a recording as WebVTT: staff chapter marks if any, else the agenda laid out on the recording timeline using planned minutes (flagged as planned, not measured).
export default {
  id: 'chapter-markers',
  order: 144.4,
  group: 'engagement',
  codes: { 'B3-080': ['B', 'Chapter markers: WebVTT chapters from staff marks or the agenda timeline'] },
  ui: {
    scope: 'session',
    who: ['staff', 'student'],
    title: 'Recording chapters',
    summary:
      'Uses chapter marks added by staff during replay; if none, lays the agenda items end-to-end from the recording start using their planned minutes (labelled as planned). Output is a standard WebVTT chapters file.',
    actions: [
      {
        id: 'run',
        label: 'Chapters for a recording',
        method: 'GET',
        path: '/api/v1/sessions/:sid/recordings/:rid/chapters',
        fields: [{ name: 'rid', label: 'Recording', ref: 'recordings', in: 'path' }],
        render: {
          type: 'table',
          rows: 'chapters',
          cols: [
            { key: 'start', label: 'Start (s)' },
            { key: 'title', label: 'Chapter' },
            { key: 'basis', label: 'Basis' },
          ],
        },
        note: 'vtt',
      },
    ],
  },
  init(ctx) {
    const ts = s => {
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${x.toFixed(3).padStart(6, '0')}`;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/chapters', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (!ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok)
        throw new ctx.HttpError(403, 'replay_not_available');
      let ch = ctx.db
        .t('rec_marks')
        .where(m => m.recordingId === rec.id && m.kind === 'chapter')
        .sort((a, b) => a.t - b.t)
        .map(m => ({ start: m.t, title: m.text, basis: 'staff mark' }));
      if (!ch.length) {
        let t = 0;
        for (const it of ctx.db.t('sstate').get(r.session.id + ':agenda')?.v.items || []) {
          ch.push({ start: t, title: it.title, basis: 'planned agenda' });
          t += it.minutes * 60;
        }
      }
      const total = rec.durationMs ? rec.durationMs / 1000 : null;
      ch = ch.filter(c => total === null || c.start < total);
      const vtt =
        'WEBVTT\n\n' +
        ch
          .map(
            (c, i) =>
              `${ts(c.start)} --> ${ts(ch[i + 1] ? ch[i + 1].start : (total ?? c.start + 60))}\n${c.title}\n`,
          )
          .join('\n');
      return { chapters: ch, vtt: ch.length ? vtt : 'No chapters: add chapter marks or set an agenda.' };
    });
  },
};
