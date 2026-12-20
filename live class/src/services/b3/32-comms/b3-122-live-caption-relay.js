// B3-122: relays live caption lines to everyone in a class in real time. A captioner (staff) types lines, or turns on the browser's speech recogniser which sends recognised phrases; lines are stored with class-relative timestamps for later compilation.
export default {
  id: 'live-caption-relay',
  order: 180.5,
  group: 'comms',
  codes: {
    'B3-122': [
      'P',
      'Live caption relay: staff-supplied or browser-recognised lines pushed to all participants',
      "no server-side speech recognition: automatic mode uses the browser's own recogniser (Chrome sends audio to a vendor service; accuracy varies, accents and code-switching suffer)",
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Live captions',
    summary:
      "Captions appear for everyone as a banner. Staff can type lines or switch on the browser speech recogniser (uses your microphone through the browser; in Chrome the audio goes to Google's service). Quality is not guaranteed, so a human captioner is better for accessibility needs.",
    live: 'live/b3-122-captions.js',
    actions: [
      {
        id: 'say',
        label: 'Send a caption line',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/captions/line',
        fields: [
          { name: 'text', label: 'Text' },
          {
            name: 'lang',
            label: 'Language',
            type: 'select',
            options: ['en', 'sw'],
            default: 'en',
            optional: true,
          },
        ],
        who: ['trainer', 'admin'],
        render: { type: 'kv' },
      },
      {
        id: 'recent',
        label: 'Recent lines',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/captions/recent',
        fields: [],
        auto: true,
        who: ['trainer', 'admin', 'student'],
        render: {
          type: 'table',
          rows: 'lines',
          cols: [
            { key: 'tRel', label: 'Time (s)' },
            { key: 'lang', label: 'Lang' },
            { key: 'text', label: 'Text' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_caption_lines');
    ctx.route('POST', '/api/v1/sessions/:sid/b3/captions/line', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { text: 'str:1..300', lang: 'enum:en|sw?' });
      if (r.session.status !== 'live') throw new ctx.HttpError(409, 'class_not_live');
      const t0 = r.session.actualStart || Date.now();
      const row = T().insert({
        sessionId: r.session.id,
        text: b.text.replace(/\s+/g, ' ').trim(),
        lang: b.lang || 'en',
        ts: Date.now(),
        tRel: Math.max(0, Math.round((Date.now() - t0) / 100) / 10),
        by: r.user.id,
      });
      ctx.rt.publish(r.session.id, 'caption.line', {
        id: row.id,
        text: row.text,
        lang: row.lang,
        tRel: row.tRel,
      });
      return { id: row.id, tRel: row.tRel };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b3/captions/recent', { need: 'access' }, r => ({
      lines: T()
        .where(x => x.sessionId === r.session.id)
        .sort((a, c) => c.ts - a.ts)
        .slice(0, 30)
        .map(({ id, text, lang, tRel }) => ({ id, text, lang, tRel })),
    }));
  },
};
