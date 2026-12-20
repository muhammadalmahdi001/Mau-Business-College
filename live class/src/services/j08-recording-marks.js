export default {
  id: 'recording-marks',
  order: 51,
  codes: {
    'LC-259': ['B', 'Trainer-approved chapter markers'],
    'LC-260': ['B', 'Personal bookmarks on important moments'],
    'LC-261': ['B', 'Replay annotations by trainers'],
    'LC-465': ['B', 'Trainer annotates recordings where permitted'],
  },
  init(ctx) {
    const T = () => ctx.db.t('rec_marks');
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/marks', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (!ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok)
        throw new ctx.HttpError(403, 'replay_not_available');
      const b = ctx.validate(r.body, {
        kind: 'enum:chapter|bookmark|annotation',
        t: 'num:0..86400',
        text: 'str:1..200',
      });
      if (b.kind !== 'bookmark' && !ctx.rbac.isStaff(r)) throw new ctx.HttpError(403, 'staff_only_mark');
      return { mark: T().insert({ recordingId: rec.id, userId: r.user.id, ...b }) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/marks', { need: 'access' }, r => ({
      marks: T()
        .where(m => m.recordingId === r.params.rid && (m.kind !== 'bookmark' || m.userId === r.user.id))
        .sort((a, b) => a.t - b.t),
    }));
  },
};
