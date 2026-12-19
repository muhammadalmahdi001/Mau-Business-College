// B3-093: per-class exam mode: switches chat to staff-only, blocks reactions, hand-raise-to-chat side channels and student-initiated private messages while on, announces it, records start/end in the ledger and restores the previous chat mode afterwards.
export default {
  id: 'exam-mode',
  order: 160.2,
  group: 'integrity',
  codes: {
    'B3-093': [
      'B',
      'Exam mode: locks student side channels (chat, private messages, reactions) with ledger record and restore',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Exam mode',
    summary:
      'While on: students cannot post chat, private messages or reactions (staff still can). The previous chat mode is restored when you turn it off. It does not stop people using other apps; pair with the focus tracker for visibility.',
    actions: [
      {
        id: 'status',
        label: 'Status',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/exam-mode',
        fields: [],
        auto: true,
        render: { type: 'kv' },
        who: ['trainer', 'admin', 'student'],
      },
      {
        id: 'on',
        label: 'Turn exam mode ON',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/exam-mode/on',
        fields: [{ name: 'note', label: 'Note shown to students', optional: true }],
        confirm: 'Lock student chat and reactions now?',
        render: { type: 'kv' },
        who: ['trainer', 'admin'],
      },
      {
        id: 'off',
        label: 'Turn exam mode OFF',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/exam-mode/off',
        fields: [],
        render: { type: 'kv' },
        who: ['trainer', 'admin'],
      },
    ],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b3exam', () => ({ on: false }));
    const BLOCK = [
      /^\/api\/v1\/sessions\/[^/]+\/reactions$/,
      /^\/api\/v1\/sessions\/[^/]+\/chat(\/private)?$/,
    ];
    ctx.b3.examMode = sid => !!st(sid).on;
    ctx.hooks.around.push(async (r, route, next) => {
      if (
        r.method === 'POST' &&
        r.session &&
        st(r.session.id).on &&
        BLOCK.some(re => re.test(r.path)) &&
        r.user.role === 'student' &&
        !ctx.kit.isStaffRel(r.access?.relation)
      )
        throw new ctx.HttpError(403, 'exam_mode_active');
      return next();
    });
    const find = (m, p) => ctx.routeTable.find(x => x.method === m && x.p === p);
    ctx.route('GET', '/api/v1/sessions/:sid/b3/exam-mode', { need: 'access' }, r => {
      const s = st(r.session.id);
      return { on: !!s.on, since: s.since || null, note: s.note || null };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b3/exam-mode/on', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { note: 'str:0..200?' });
      const s = st(r.session.id);
      if (s.on) throw new ctx.HttpError(409, 'already_on');
      if (r.session.status !== 'live') throw new ctx.HttpError(409, 'class_not_live');
      s.prevChat = ctx.chat.mode(r.session.id, r.cls);
      s.on = true;
      s.since = Date.now();
      s.note = b.note || 'Exam conditions: chat and reactions are off.';
      s.by = r.user.id;
      find('PUT', '/api/v1/sessions/:sid/chat/config').handler({ ...r, body: { mode: 'staff_only' } });
      ctx.save?.();
      ctx.rt.publish(r.session.id, 'exam.mode', { on: true, note: s.note });
      ctx.kit.audit(
        'exam_mode.on',
        { prevChat: s.prevChat },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return { on: true, since: s.since, note: s.note };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b3/exam-mode/off', { need: 'teaching' }, r => {
      const s = st(r.session.id);
      if (!s.on) throw new ctx.HttpError(409, 'not_on');
      const dur = Date.now() - s.since;
      find('PUT', '/api/v1/sessions/:sid/chat/config').handler({ ...r, body: { mode: s.prevChat || 'all' } });
      s.on = false;
      ctx.save?.();
      ctx.rt.publish(r.session.id, 'exam.mode', { on: false });
      ctx.kit.audit(
        'exam_mode.off',
        { durationS: Math.round(dur / 1000), restoredChat: s.prevChat },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return { on: false, durationS: Math.round(dur / 1000), chatRestoredTo: s.prevChat || 'all' };
    });
  },
};
