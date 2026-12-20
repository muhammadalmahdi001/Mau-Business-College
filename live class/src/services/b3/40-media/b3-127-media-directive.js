// B3-127: one-click class media presets for the trainer (Lecture, Discussion, Save data, Exam) that set the existing camera and microphone policies together and tell everyone in the class what changed.
export default {
  id: 'media-directive',
  order: 190.3,
  group: 'media',
  codes: {
    'B3-127': [
      'B',
      'Media directive: Lecture / Discussion / Save-data presets set mic+camera policy together and notify the class',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Media presets',
    summary:
      'Lecture: mics hand-only, cameras free. Discussion: mics open, cameras free. Save data: mics hand-only, cameras off (helps weak connections). Exam: mics hand-only, cameras off, and chat off is handled by Exam mode. Presets only change policy; individual permissions you set are kept.',
    live: 'live/b3-127-directive.js',
    actions: [
      {
        id: 'apply',
        label: 'Apply preset',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/media-directive',
        fields: [
          {
            name: 'preset',
            label: 'Preset',
            type: 'select',
            options: ['lecture', 'discussion', 'save-data', 'exam'],
          },
        ],
        who: ['trainer', 'admin'],
        confirm: "Change everyone's microphone/camera policy now?",
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const P = {
      lecture: {
        micPolicy: 'hand_only',
        camPolicy: 'free',
        text: 'Lecture mode: please use "raise hand" to speak.',
      },
      discussion: { micPolicy: 'open', camPolicy: 'free', text: 'Discussion mode: microphones are open.' },
      'save-data': {
        micPolicy: 'hand_only',
        camPolicy: 'off',
        text: 'Cameras are off to save data. Audio only.',
      },
      exam: {
        micPolicy: 'hand_only',
        camPolicy: 'off',
        text: 'Exam mode: microphones and cameras are restricted.',
      },
    };
    ctx.route('POST', '/api/v1/sessions/:sid/b3/media-directive', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { preset: 'enum:lecture|discussion|save-data|exam' });
      if (r.session.status !== 'live') throw new ctx.HttpError(409, 'class_not_live');
      const p = P[b.preset];
      const rt = ctx.routeTable.find(x => x.method === 'PUT' && x.p === '/api/v1/sessions/:sid/media/policy');
      rt.handler({ ...r, body: { micPolicy: p.micPolicy, camPolicy: p.camPolicy } });
      ctx.rt.publish(r.session.id, 'media.directive', { preset: b.preset, text: p.text });
      ctx.kit.audit(
        'media.directive',
        { preset: b.preset },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return { preset: b.preset, micPolicy: p.micPolicy, camPolicy: p.camPolicy };
    });
  },
};
