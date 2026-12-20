// B3-123: compiles the live caption lines of a class into a WebVTT caption track and attaches it to the class's recording so replays have captions (original preserved, ledger-recorded).
export default {
  id: 'caption-vtt-compiler',
  order: 180.6,
  group: 'comms',
  codes: { 'B3-123': ['B', 'Caption VTT compiler: live caption lines → recording caption track'] },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Compile live captions',
    summary:
      "Turns the caption lines sent during the class into cues (each shown until the next line, max 6 s) and stores them as the recording's caption track for that language. Re-running replaces your earlier compiled track, not an uploaded one.",
    actions: [
      {
        id: 'run',
        label: 'Compile and attach',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/captions/compile',
        fields: [
          { name: 'recordingId', label: 'Recording id' },
          { name: 'lang', label: 'Language', type: 'select', options: ['en', 'sw'], default: 'en' },
        ],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const C = () => ctx.db.t('captions');
    ctx.route('POST', '/api/v1/sessions/:sid/b3/captions/compile', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { recordingId: 'str:1..64', lang: 'enum:en|sw' });
      const rec = ctx.db.t('recordings').get(b.recordingId);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      const lines = ctx.db
        .t('b3_caption_lines')
        .where(x => x.sessionId === r.session.id && x.lang === b.lang)
        .sort((a, c) => a.tRel - c.tRel);
      if (!lines.length) throw new ctx.HttpError(409, 'no_live_caption_lines');
      const cues = lines.map((l, i) => ({
        i,
        start: l.tRel,
        end: Math.min(l.tRel + 6, lines[i + 1] ? Math.max(lines[i + 1].tRel, l.tRel + 1) : l.tRel + 6),
        text: l.text,
      }));
      const cur = C().find(c => c.recordingId === rec.id && c.lang === b.lang);
      if (cur && cur.source !== 'live-compile') throw new ctx.HttpError(409, 'uploaded_track_exists');
      const row = {
        recordingId: rec.id,
        lang: b.lang,
        cues,
        status: 'uploaded',
        version: (cur?.version || 0) + 1,
        by: r.user.id,
        source: 'live-compile',
      };
      cur ? C().update(cur.id, row) : C().insert(row);
      ctx.kit.audit(
        'captions.compiled',
        { cues: cues.length, lang: b.lang },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation, targetId: rec.id },
      );
      return {
        cues: cues.length,
        version: row.version,
        note: 'Cue timing is relative to the class start; recordings that began later may need an offset.',
      };
    });
  },
};
