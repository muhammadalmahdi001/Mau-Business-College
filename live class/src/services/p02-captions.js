export default {
  id: 'captions-transcripts',
  order: 53,
  codes: {
    'LC-416': ['B', 'Upload caption files (WebVTT) for a recording'],
    'LC-258': ['B', 'Time-coded transcript served for client-side sync with playback'],
    'LC-262': ['B', 'Transcript search'],
    'LC-418': ['B', 'Authorised personnel correct caption cues (original preserved, audited)'],
    'LC-419': ['B', 'Transcript access for authorised viewers'],
    'LC-417': [
      'P',
      'Caption review status (reviewed flag)',
      'No automatic speech recognition; captions must be uploaded',
    ],
    'LC-257': ['P', 'Captions shown in replay when available', 'Browser UI untested'],
    'LC-415': ['P', 'Caption display in player via text track', 'Browser UI untested'],
    'LC-478': ['P', 'Authorised transcripts and captions shown to students', 'Browser UI untested'],
  },
  init(ctx) {
    const C = () => ctx.db.t('captions');
    const sec = s => {
      const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})$/.exec(s.trim());
      return m ? +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : NaN;
    };
    const parse = txt => {
      const cues = [];
      for (const blk of txt.replace(/\r/g, '').split(/\n\n+/)) {
        const lines = blk.split('\n').filter(Boolean);
        const i = lines.findIndex(l => l.includes('-->'));
        if (i < 0) continue;
        const [a, b] = lines[i].split('-->');
        const start = sec(a),
          end = sec(b.trim().split(' ')[0]);
        const text = lines
          .slice(i + 1)
          .join(' ')
          .replace(/<[^>]+>/g, '')
          .trim();
        if (Number.isNaN(start) || Number.isNaN(end) || end <= start || !text) continue;
        cues.push({ i: cues.length, start, end, text: text.slice(0, 500) });
      }
      return cues;
    };
    const rec = r => {
      const x = ctx.db.t('recordings').get(r.params.rid);
      if (!x || x.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      return x;
    };
    const viewer = r => {
      if (!ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok)
        throw new ctx.HttpError(403, 'replay_not_available');
    };
    const vtt = c =>
      'WEBVTT\n\n' +
      c
        .map(k => {
          const f = s => new Date(s * 1000).toISOString().slice(11, 23);
          return `${f(k.start)} --> ${f(k.end)}\n${k.text}\n`;
        })
        .join('\n');
    ctx.route(
      'PUT',
      '/api/v1/sessions/:sid/recordings/:rid/captions',
      { need: 'staff', raw: true, maxBytes: 2_000_000 },
      r => {
        const x = rec(r);
        const txt = r.raw.toString('utf8');
        if (!txt.startsWith('WEBVTT')) throw new ctx.HttpError(415, 'webvtt_required');
        const cues = parse(txt);
        if (!cues.length) throw new ctx.HttpError(422, 'no_valid_cues');
        const lang = String(r.headers['x-lang'] || 'en').slice(0, 8);
        const cur = C().find(c => c.recordingId === x.id && c.lang === lang);
        const row = {
          recordingId: x.id,
          lang,
          cues,
          status: 'uploaded',
          version: (cur?.version || 0) + 1,
          by: r.user.id,
        };
        cur ? C().update(cur.id, row) : C().insert(row);
        ctx.log.audit(r, 'captions.uploaded', { lang, cues: cues.length }, x.id);
        return { cues: cues.length, version: row.version };
      },
    );
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/captions', { need: 'access' }, r => {
      const x = rec(r);
      viewer(r);
      const c = C().find(c => c.recordingId === x.id && c.lang === (r.query.lang || 'en'));
      if (!c) throw new ctx.HttpError(404, 'no_captions');
      return { __raw: { body: vtt(c.cues), headers: { 'content-type': 'text/vtt; charset=utf-8' } } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/transcript', { need: 'access' }, r => {
      const x = rec(r);
      viewer(r);
      const c = C().find(c => c.recordingId === x.id && c.lang === (r.query.lang || 'en'));
      if (!c) return { available: false, cues: [] };
      const q = (r.query.q || '').toLowerCase();
      return {
        available: true,
        status: c.status,
        version: c.version,
        cues: q ? c.cues.filter(k => k.text.toLowerCase().includes(q)) : c.cues,
      };
    });
    ctx.route('PATCH', '/api/v1/sessions/:sid/recordings/:rid/captions/cues/:i', { need: 'staff' }, r => {
      const x = rec(r);
      const c = C().find(c => c.recordingId === x.id && c.lang === (r.query.lang || 'en'));
      const k = c?.cues[+r.params.i];
      if (!k) throw new ctx.HttpError(404, 'cue_not_found');
      const b = ctx.validate(r.body, { text: 'str:1..500' });
      const before = k.text;
      k.original ??= before;
      k.text = b.text;
      k.correctedBy = r.user.id;
      c.version++;
      ctx.save();
      ctx.log.audit(r, 'captions.corrected', { cue: k.i, before, after: b.text }, x.id);
      return { cue: k };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/captions/review', { need: 'staff' }, r => {
      const x = rec(r);
      const c = C().find(c => c.recordingId === x.id && c.lang === (r.query.lang || 'en'));
      if (!c) throw new ctx.HttpError(404, 'no_captions');
      C().update(c.id, { status: 'reviewed', reviewedBy: r.user.id });
      ctx.log.audit(r, 'captions.reviewed', {}, x.id);
      return { ok: true };
    });
  },
};
